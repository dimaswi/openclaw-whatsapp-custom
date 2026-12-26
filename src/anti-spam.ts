import type { AntiSpamConfig } from "./types.js";

export interface OutboundGuardResult {
  allowed: boolean;
  reason?:
    | "contact_interval"
    | "contact_hourly_limit"
    | "global_minute_limit"
    | "global_hour_limit"
    | "duplicate_reply"
    | "flood_muted";
  retryAfterMs?: number;
}

export interface InboundFloodResult {
  allowed: boolean;
  mutedUntil?: number;
  newlyMuted?: boolean;
}

interface PendingDebounce {
  texts: string[];
  messageIds: string[];
  timer: ReturnType<typeof setTimeout>;
}

interface QueuedSendTask {
  jid: string;
  text: string;
  execute: () => Promise<void>;
  resolve: (sent: boolean) => void;
  reject: (err: unknown) => void;
}

export class AntiSpamEngine {
  private readonly config: AntiSpamConfig;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;

  /** Inbound timestamps per JID (sliding 1-minute window) */
  private readonly inboundTimestamps = new Map<string, number[]>();
  /** JID -> timestamp until which inbound messages are muted due to flooding */
  private readonly floodMutedUntil = new Map<string, number>();

  /** Outbound timestamps per JID (sliding 1-hour window) */
  private readonly contactOutbound = new Map<string, number[]>();
  /** Global outbound timestamps (sliding 1-hour window) */
  private readonly globalOutbound: number[] = [];
  /** Last sent text + timestamp per JID for duplicate guard */
  private readonly lastReplyByContact = new Map<
    string,
    { text: string; sentAt: number }
  >();

  /** Active debounce buffers per JID */
  private readonly debounceBuffers = new Map<string, PendingDebounce>();

  /** Sequential FIFO outbound queue to avoid concurrent bursts */
  private readonly sendQueue: QueuedSendTask[] = [];
  private isProcessingQueue = false;

  constructor(
    config: AntiSpamConfig,
    options?: {
      nowFn?: () => number;
      randomFn?: () => number;
    },
  ) {
    this.config = config;
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.randomFn = options?.randomFn ?? (() => Math.random());
  }

  /**
   * Checks whether an inbound message from `jid` exceeds the flood threshold.
   * If a sender floods > maxInboundPerMinute messages, they are temporarily muted
   * so the bot won't get baited into spam-replying.
   */
  checkInboundFlood(jid: string): InboundFloodResult {
    const now = this.nowFn();
    const mutedUntil = this.floodMutedUntil.get(jid);
    if (mutedUntil && now < mutedUntil) {
      return { allowed: false, mutedUntil, newlyMuted: false };
    }
    if (mutedUntil && now >= mutedUntil) {
      this.floodMutedUntil.delete(jid);
    }

    const oneMinuteAgo = now - 60_000;
    const recent = (this.inboundTimestamps.get(jid) ?? []).filter(
      (ts) => ts > oneMinuteAgo,
    );
    recent.push(now);
    this.inboundTimestamps.set(jid, recent);

    if (recent.length > this.config.maxInboundPerMinute) {
      const until = now + this.config.floodMuteMinutes * 60_000;
      this.floodMutedUntil.set(jid, until);
      this.clearDebounce(jid);
      return { allowed: false, mutedUntil: until, newlyMuted: true };
    }

    return { allowed: true };
  }

  /**
   * Batches rapid consecutive inbound messages from the same customer.
   * Once no new message arrives for `debounceMs`, invokes `onFlush` with
   * the combined text and all collected message IDs.
   */
  enqueueInbound(
    jid: string,
    text: string,
    messageId: string,
    onFlush: (combinedText: string, messageIds: string[]) => void | Promise<void>,
  ): void {
    const existing = this.debounceBuffers.get(jid);
    if (existing) {
      clearTimeout(existing.timer);
      existing.texts.push(text);
      if (messageId) existing.messageIds.push(messageId);
      existing.timer = setTimeout(() => {
        this.flushDebounce(jid, onFlush);
      }, this.config.debounceMs);
      return;
    }

    const buffer: PendingDebounce = {
      texts: [text],
      messageIds: messageId ? [messageId] : [],
      timer: setTimeout(() => {
        this.flushDebounce(jid, onFlush);
      }, this.config.debounceMs),
    };
    this.debounceBuffers.set(jid, buffer);
  }

  /**
   * Cancels any pending debounced messages for `jid` (e.g. when staff replies
   * before the debounce window finishes).
   */
  clearDebounce(jid: string): void {
    const existing = this.debounceBuffers.get(jid);
    if (existing) {
      clearTimeout(existing.timer);
      this.debounceBuffers.delete(jid);
    }
  }

  /**
   * Checks outbound quotas & flood-mute state BEFORE invoking AI reply generation,
   * avoiding wasted inference when outbound sending is already rate-limited.
   */
  canGenerateReply(jid: string): OutboundGuardResult {
    const now = this.nowFn();
    const mutedUntil = this.floodMutedUntil.get(jid);
    if (mutedUntil && now < mutedUntil) {
      return {
        allowed: false,
        reason: "flood_muted",
        retryAfterMs: mutedUntil - now,
      };
    }
    return this.canSendOutbound(jid, `__precheck_${now}`);
  }

  /**
   * Evaluates all anti-ban outbound rate limits and duplicate guards without
   * recording a send yet.
   */
  canSendOutbound(jid: string, text: string): OutboundGuardResult {
    const now = this.nowFn();
    const oneHourAgo = now - 3_600_000;
    const oneMinuteAgo = now - 60_000;

    // 1. Duplicate guard
    const lastReply = this.lastReplyByContact.get(jid);
    if (
      lastReply &&
      lastReply.text === text.trim() &&
      now - lastReply.sentAt < this.config.duplicateWindowMs
    ) {
      return {
        allowed: false,
        reason: "duplicate_reply",
        retryAfterMs: this.config.duplicateWindowMs - (now - lastReply.sentAt),
      };
    }

    // 2. Per-contact minimum interval & hourly cap
    const contactHistory = (this.contactOutbound.get(jid) ?? []).filter(
      (ts) => ts > oneHourAgo,
    );
    this.contactOutbound.set(jid, contactHistory);

    const lastContactTs = contactHistory[contactHistory.length - 1];
    if (
      lastContactTs !== undefined &&
      now - lastContactTs < this.config.minIntervalPerContactMs
    ) {
      return {
        allowed: false,
        reason: "contact_interval",
        retryAfterMs:
          this.config.minIntervalPerContactMs - (now - lastContactTs),
      };
    }

    if (contactHistory.length >= this.config.maxRepliesPerContactPerHour) {
      return {
        allowed: false,
        reason: "contact_hourly_limit",
        retryAfterMs: contactHistory[0] + 3_600_000 - now,
      };
    }

    // 3. Global rate limits (per minute & per hour)
    this.pruneGlobalOutbound(oneHourAgo);

    if (this.globalOutbound.length >= this.config.maxGlobalMessagesPerHour) {
      return {
        allowed: false,
        reason: "global_hour_limit",
        retryAfterMs: this.globalOutbound[0] + 3_600_000 - now,
      };
    }

    const globalLastMinute = this.globalOutbound.filter(
      (ts) => ts > oneMinuteAgo,
    );
    if (globalLastMinute.length >= this.config.maxGlobalMessagesPerMinute) {
      return {
        allowed: false,
        reason: "global_minute_limit",
        retryAfterMs: globalLastMinute[0] + 60_000 - now,
      };
    }

    return { allowed: true };
  }

  /**
   * Records a successful outbound message in rate-limit trackers.
   */
  recordOutbound(jid: string, text: string): void {
    const now = this.nowFn();
    const oneHourAgo = now - 3_600_000;

    const contactHistory = (this.contactOutbound.get(jid) ?? []).filter(
      (ts) => ts > oneHourAgo,
    );
    contactHistory.push(now);
    this.contactOutbound.set(jid, contactHistory);

    this.pruneGlobalOutbound(oneHourAgo);
    this.globalOutbound.push(now);

    this.lastReplyByContact.set(jid, { text: text.trim(), sentAt: now });
  }

  /**
   * Computes a human-like randomized delay in milliseconds.
   */
  computeReplyDelayMs(text: string): number {
    const min = Math.max(0, this.config.minReplyDelayMs);
    const max = Math.max(min, this.config.maxReplyDelayMs);
    const base = min + Math.floor(this.randomFn() * (max - min + 1));
    // Slight proportional addition for longer replies (capped at +2000ms)
    const lengthBonus = Math.min(2_000, Math.floor(text.length * 12));
    return base + lengthBonus;
  }

  computeReadDelayMs(): number {
    const min = Math.max(0, this.config.minReadDelayMs);
    const max = Math.max(min, this.config.maxReadDelayMs);
    return min + Math.floor(this.randomFn() * (max - min + 1));
  }

  /**
   * Enqueues an outbound send through the serialized FIFO queue so multiple
   * replies never fire concurrently in a suspicious burst.
   */
  enqueueOutbound(
    jid: string,
    text: string,
    execute: () => Promise<void>,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      this.sendQueue.push({ jid, text, execute, resolve, reject });
      void this.processQueue();
    });
  }

  getStats(): {
    queueLength: number;
    globalSentLastHour: number;
    mutedContacts: number;
    activeDebounceCount: number;
  } {
    const now = this.nowFn();
    this.pruneGlobalOutbound(now - 3_600_000);
    let mutedContacts = 0;
    for (const [jid, until] of this.floodMutedUntil.entries()) {
      if (now < until) mutedContacts += 1;
      else this.floodMutedUntil.delete(jid);
    }
    return {
      queueLength: this.sendQueue.length,
      globalSentLastHour: this.globalOutbound.length,
      mutedContacts,
      activeDebounceCount: this.debounceBuffers.size,
    };
  }

  /**
   * Clears all pending timers (useful on graceful shutdown or tests).
   */
  dispose(): void {
    for (const buffer of this.debounceBuffers.values()) {
      clearTimeout(buffer.timer);
    }
    this.debounceBuffers.clear();
  }

  private flushDebounce(
    jid: string,
    onFlush: (combinedText: string, messageIds: string[]) => void | Promise<void>,
  ): void {
    const buffer = this.debounceBuffers.get(jid);
    if (!buffer) return;
    this.debounceBuffers.delete(jid);
    const combinedText = buffer.texts.join("\n").trim();
    if (!combinedText) return;
    void Promise.resolve(onFlush(combinedText, buffer.messageIds));
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    try {
      while (this.sendQueue.length > 0) {
        const task = this.sendQueue.shift();
        if (!task) continue;

        const check = this.canSendOutbound(task.jid, task.text);
        if (!check.allowed) {
          task.resolve(false);
          continue;
        }

        try {
          await task.execute();
          this.recordOutbound(task.jid, task.text);
          task.resolve(true);
        } catch (err) {
          task.reject(err);
        }
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  private pruneGlobalOutbound(cutoff: number): void {
    while (this.globalOutbound.length > 0 && this.globalOutbound[0] <= cutoff) {
      this.globalOutbound.shift();
    }
  }
}

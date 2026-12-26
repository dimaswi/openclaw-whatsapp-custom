import fs from "node:fs";
import path from "node:path";
import { normalizePhone } from "./config.js";
import type { HandoverConfig, PausedChatEntry } from "./types.js";

export type StaffActionResult =
  | { action: "ignored_bot_message" }
  | { action: "paused_by_reply"; entry: PausedChatEntry }
  | { action: "command_off"; entry: PausedChatEntry }
  | { action: "command_on"; wasPaused: boolean }
  | { action: "command_status"; entry: PausedChatEntry | null };

export interface CustomerMessageEvaluation {
  paused: boolean;
  resumedByCustomer: boolean;
}

interface PersistedHandoverState {
  version: 1;
  pausedChats: PausedChatEntry[];
}

export class HandoverManager {
  private readonly config: HandoverConfig;
  private readonly stateFile: string | null;
  private readonly nowFn: () => number;
  private readonly staffPhoneSet: Set<string>;

  /** Map of messageId -> timestamp when bot sent it */
  private readonly botSentIds = new Map<string, number>();

  /** Map of JID -> paused entry */
  private readonly pausedChats = new Map<string, PausedChatEntry>();

  constructor(
    config: HandoverConfig,
    options?: {
      stateFile?: string | null;
      nowFn?: () => number;
    },
  ) {
    this.config = config;
    this.stateFile = options?.stateFile ?? null;
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.staffPhoneSet = new Set(
      (config.staffPhones ?? []).map((p) => normalizePhone(p)).filter(Boolean),
    );
    this.loadFromDisk();
  }

  /**
   * Returns true if the given phone/JID belongs to a registered human staff member.
   */
  isStaffPhone(phoneOrJid: string): boolean {
    if (this.staffPhoneSet.size === 0) return false;
    return this.staffPhoneSet.has(normalizePhone(phoneOrJid));
  }

  /**
   * Call this immediately after the bot sends a WhatsApp message so that
   * when Baileys echoes the `fromMe: true` upsert event, we recognize it
   * as our own bot message rather than a manual staff reply.
   */
  registerBotMessage(messageId: string | undefined | null): void {
    if (!messageId) return;
    const now = this.nowFn();
    this.botSentIds.set(messageId, now);
    this.pruneBotIds(now);
  }

  isBotMessage(messageId: string | undefined | null): boolean {
    if (!messageId) return false;
    const now = this.nowFn();
    this.pruneBotIds(now);
    return this.botSentIds.has(messageId);
  }

  /**
   * Handles any outgoing (`fromMe === true`) message observed on WhatsApp.
   * - If the message ID belongs to the bot, ignores it.
   * - If the staff typed a control command (`/bot on`, `/bot off`, `/bot status`), executes it.
   * - Otherwise, treats it as a manual staff reply and pauses auto-reply for this JID.
   */
  handleFromMeMessage(
    jid: string,
    messageId: string | undefined | null,
    text: string,
  ): StaffActionResult {
    if (this.isBotMessage(messageId)) {
      return { action: "ignored_bot_message" };
    }

    return this.processStaffMessage(jid, text, "staff_reply");
  }

  /**
   * Handles a message sent by a registered staff member (from `staffPhones`)
   * inside a group chat. Supports `/bot on|off|status` or pauses auto-reply.
   */
  handleStaffGroupMessage(
    groupJid: string,
    staffPhone: string,
    text: string,
  ): StaffActionResult {
    return this.processStaffMessage(
      groupJid,
      text,
      "staff_group_reply",
      normalizePhone(staffPhone),
    );
  }

  /**
   * Called when a customer/patient sends a new message.
   * - If the chat was paused due to a previous staff handover (not a permanent `/bot off`)
   *   and `resumeOnCustomerMessage` is enabled and enough silence time has elapsed
   *   (`minStaffSilenceMinutes`), automatically re-enables the bot!
   * - When staff replies again later, the bot pauses again.
   */
  evaluateCustomerMessage(jid: string): CustomerMessageEvaluation {
    if (!this.config.enabled) {
      return { paused: false, resumedByCustomer: false };
    }

    const entry = this.getPauseInfo(jid);
    if (!entry) {
      return { paused: false, resumedByCustomer: false };
    }

    // Any permanent pause (whether from `/bot off` or administrative API) must
    // NEVER be overridden by a remote customer message.
    if (entry.permanent || entry.resumeAt === null) {
      return { paused: true, resumedByCustomer: false };
    }

    if (this.config.resumeOnCustomerMessage) {
      const elapsedMs = this.nowFn() - entry.pausedAt;
      const minSilenceMs = Math.max(0, this.config.minStaffSilenceMinutes) * 60_000;
      if (elapsedMs >= minSilenceMs) {
        this.resumeChat(jid);
        return { paused: false, resumedByCustomer: true };
      }
    }

    return { paused: true, resumedByCustomer: false };
  }

  /**
   * Pauses auto-reply for a specific JID.
   * If `permanent` is false, automatically resumes after `durationMinutes` (defaults to config).
   */
  pauseChat(
    jid: string,
    options?: {
      reason?: PausedChatEntry["reason"];
      permanent?: boolean;
      durationMinutes?: number;
      lastStaffMessage?: string;
      staffPhone?: string;
    },
  ): PausedChatEntry {
    const now = this.nowFn();
    const minutes = options?.durationMinutes ?? this.config.pauseDurationMinutes;
    const isPermanent = Boolean(options?.permanent || minutes <= 0);
    const resumeAt = isPermanent ? null : now + minutes * 60_000;

    const entry: PausedChatEntry = {
      jid,
      pausedAt: now,
      resumeAt,
      permanent: isPermanent,
      reason: options?.reason ?? "staff_reply",
      lastStaffMessage: options?.lastStaffMessage,
      staffPhone: options?.staffPhone,
    };

    this.pausedChats.set(jid, entry);
    this.saveToDisk();
    return entry;
  }

  /**
   * Immediately resumes auto-reply for a specific JID.
   */
  resumeChat(jid: string): boolean {
    const existed = this.pausedChats.delete(jid);
    if (existed) {
      this.saveToDisk();
    }
    return existed;
  }

  /**
   * Returns true if auto-reply is currently paused for this JID.
   * Automatically clears expired pauses.
   */
  isPaused(jid: string): boolean {
    if (!this.config.enabled) return false;
    return this.getPauseInfo(jid) !== null;
  }

  getPauseInfo(jid: string): PausedChatEntry | null {
    const entry = this.pausedChats.get(jid);
    if (!entry) return null;

    if (entry.resumeAt !== null && this.nowFn() >= entry.resumeAt) {
      this.pausedChats.delete(jid);
      this.saveToDisk();
      return null;
    }

    return entry;
  }

  listPaused(): PausedChatEntry[] {
    const now = this.nowFn();
    let changed = false;
    const active: PausedChatEntry[] = [];

    for (const [jid, entry] of this.pausedChats.entries()) {
      if (entry.resumeAt !== null && now >= entry.resumeAt) {
        this.pausedChats.delete(jid);
        changed = true;
      } else {
        active.push(entry);
      }
    }

    if (changed) {
      this.saveToDisk();
    }

    return active;
  }

  private processStaffMessage(
    jid: string,
    text: string,
    defaultReason: "staff_reply" | "staff_group_reply",
    staffPhone?: string,
  ): StaffActionResult {
    const trimmed = text.trim();
    const prefix = this.config.commandPrefix.trim().toLowerCase();

    if (prefix && trimmed.toLowerCase().startsWith(prefix)) {
      const arg = trimmed.slice(prefix.length).trim().toLowerCase();

      if (arg === "on" || arg === "resume" || arg === "aktif") {
        const wasPaused = this.resumeChat(jid);
        return { action: "command_on", wasPaused };
      }

      if (arg === "off" || arg === "stop" || arg === "pause") {
        const entry = this.pauseChat(jid, {
          reason: "staff_command",
          permanent: true,
          lastStaffMessage: trimmed,
          staffPhone,
        });
        return { action: "command_off", entry };
      }

      if (arg === "status") {
        return { action: "command_status", entry: this.getPauseInfo(jid) };
      }
    }

    const entry = this.pauseChat(jid, {
      reason: defaultReason,
      permanent: false,
      lastStaffMessage: trimmed.slice(0, 120),
      staffPhone,
    });
    return { action: "paused_by_reply", entry };
  }

  private pruneBotIds(now: number): void {
    const ttl = this.config.botMessageTtlMs;
    for (const [id, sentAt] of this.botSentIds.entries()) {
      if (now - sentAt > ttl) {
        this.botSentIds.delete(id);
      }
    }
  }

  private loadFromDisk(): void {
    if (!this.stateFile) return;
    try {
      if (!fs.existsSync(this.stateFile)) return;
      const raw = fs.readFileSync(this.stateFile, "utf-8");
      const parsed = JSON.parse(raw) as PersistedHandoverState;
      if (!parsed || !Array.isArray(parsed.pausedChats)) return;

      const now = this.nowFn();
      for (const entry of parsed.pausedChats) {
        const isPermanent = Boolean(entry.permanent || entry.resumeAt === null);
        if (isPermanent || (entry.resumeAt !== null && entry.resumeAt > now)) {
          this.pausedChats.set(entry.jid, {
            ...entry,
            permanent: isPermanent,
            resumeAt: isPermanent ? null : entry.resumeAt,
          });
        }
      }
    } catch {
      // Ignore corrupt or unreadable state file; start clean.
    }
  }

  private saveToDisk(): void {
    if (!this.stateFile) return;
    try {
      const dir = path.dirname(this.stateFile);
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedHandoverState = {
        version: 1,
        pausedChats: Array.from(this.pausedChats.values()),
      };
      const tmpPath = `${this.stateFile}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf-8");
      fs.renameSync(tmpPath, this.stateFile);
    } catch {
      // Best-effort persistence; never crash message pipeline.
    }
  }
}

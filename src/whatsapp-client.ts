import fs from "node:fs";
import { Boom } from "@hapi/boom";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
  type WAMessage,
  type proto,
} from "@whiskeysockets/baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";
import { AntiSpamEngine } from "./anti-spam.js";
import { AutoReplyEngine } from "./auto-reply.js";
import { BlastQueueManager } from "./blast-queue.js";
import { ChatStore } from "./chat-store.js";
import { normalizePhone, toWhatsAppJid } from "./config.js";
import { HandoverManager } from "./handover.js";
import { OpenClawGatewayBridge } from "./openclaw-bridge.js";
import type {
  ActivityLogEntry,
  ConnectionState,
  GeneratedReply,
  GroupConfig,
  InboundMessageContext,
  OpenClawLogger,
  ReplyGenerator,
  TokenUsage,
  WhatsAppGuardAccountConfig,
} from "./types.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Unwraps nested WhatsApp message containers (disappearing/ephemeral messages,
 * viewOnce, deviceSentMessage, documentWithCaption, editedMessage) so text and
 * contextInfo are always extracted reliably.
 */
export function unwrapMessageContent(
  message: proto.IMessage | null | undefined,
): proto.IMessage | null {
  let current = message ?? null;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (current.ephemeralMessage?.message) {
      current = current.ephemeralMessage.message;
    } else if (current.viewOnceMessage?.message) {
      current = current.viewOnceMessage.message;
    } else if (current.viewOnceMessageV2?.message) {
      current = current.viewOnceMessageV2.message;
    } else if (current.viewOnceMessageV2Extension?.message) {
      current = current.viewOnceMessageV2Extension.message;
    } else if (current.documentWithCaptionMessage?.message) {
      current = current.documentWithCaptionMessage.message;
    } else if (current.deviceSentMessage?.message) {
      current = current.deviceSentMessage.message;
    } else if (current.editedMessage?.message?.protocolMessage?.editedMessage) {
      current = current.editedMessage.message.protocolMessage.editedMessage;
    } else {
      break;
    }
  }
  return current;
}

export function extractMessageText(msg: WAMessage): string {
  const m = unwrapMessageContent(msg.message);
  if (!m) return "";

  if (m.conversation) return m.conversation;
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text;
  if (m.imageMessage?.caption) return m.imageMessage.caption;
  if (m.videoMessage?.caption) return m.videoMessage.caption;
  if (m.documentMessage?.caption) return m.documentMessage.caption;
  if (m.buttonsResponseMessage?.selectedDisplayText) {
    return m.buttonsResponseMessage.selectedDisplayText;
  }
  if (m.listResponseMessage?.title) return m.listResponseMessage.title;

  return "";
}

/**
 * Returns true if the message contains real user content (text or media),
 * filtering out internal WhatsApp protocol/sync/receipt/senderKey messages.
 */
export function isUserAuthoredMessage(msg: WAMessage): boolean {
  const m = unwrapMessageContent(msg.message);
  if (!m) return false;
  if (extractMessageText(msg).trim().length > 0) return true;
  return Boolean(
    m.imageMessage ||
      m.videoMessage ||
      m.audioMessage ||
      m.documentMessage ||
      m.stickerMessage ||
      m.contactMessage ||
      m.locationMessage,
  );
}

export function extractMessageContextInfo(msg: WAMessage): {
  mentionedJids: string[];
  quotedParticipant?: string;
} {
  const m = unwrapMessageContent(msg.message);
  if (!m) return { mentionedJids: [] };

  const ctx =
    m.extendedTextMessage?.contextInfo ??
    m.imageMessage?.contextInfo ??
    m.videoMessage?.contextInfo ??
    m.documentMessage?.contextInfo ??
    m.buttonsResponseMessage?.contextInfo ??
    m.listResponseMessage?.contextInfo;

  return {
    mentionedJids: ctx?.mentionedJid ?? [],
    quotedParticipant: ctx?.participant ?? undefined,
  };
}

/**
 * Evaluates whether the bot should respond to a message in a WhatsApp group.
 * Supports @mention tagging (bot phone, bot LID, or custom triggerOnMentionPhones)
 * and replying to a bot message.
 */
export function shouldTriggerGroupReply(params: {
  groupJid: string;
  text: string;
  mentionedJids: string[];
  quotedParticipant?: string;
  botPhone: string;
  botLid?: string;
  groupConfig: GroupConfig;
}): boolean {
  const {
    groupJid,
    text,
    mentionedJids,
    quotedParticipant,
    botPhone,
    botLid,
    groupConfig,
  } = params;

  if (!groupConfig.enabled) return false;

  if (
    groupConfig.blockedGroups.length > 0 &&
    groupConfig.blockedGroups.includes(groupJid)
  ) {
    return false;
  }

  if (
    groupConfig.allowedGroups.length > 0 &&
    !groupConfig.allowedGroups.includes(groupJid)
  ) {
    return false;
  }

  if (!groupConfig.requireMention) {
    return true;
  }

  const targetIds = new Set<string>();
  if (botPhone) targetIds.add(normalizePhone(botPhone));
  if (botLid) targetIds.add(normalizePhone(botLid));
  for (const phone of groupConfig.triggerOnMentionPhones) {
    const normalized = normalizePhone(phone);
    if (normalized) targetIds.add(normalized);
  }

  // 1. Check Baileys mentionedJid metadata (supports both @s.whatsapp.net and @lid)
  for (const jid of mentionedJids) {
    if (targetIds.has(normalizePhone(jid))) {
      return true;
    }
  }

  // 2. Fallback: check raw `@628xxxx` or `@lid` text mention
  for (const id of targetIds) {
    if (text.includes(`@${id}`)) {
      return true;
    }
  }

  // 3. Check if user quoted/replied to the bot's own message
  if (
    groupConfig.replyOnQuoteBot &&
    quotedParticipant &&
    targetIds.has(normalizePhone(quotedParticipant))
  ) {
    return true;
  }

  return false;
}

/**
 * Removes `@628xxxx` mention tags from group message text so rules and agents
 * receive clean user intent.
 */
export function stripMentionTags(text: string, mentionedJids: string[]): string {
  let cleaned = text;
  for (const jid of mentionedJids) {
    const phone = normalizePhone(jid);
    if (!phone) continue;
    const rawUser = jid.split("@")[0]?.split(":")[0] ?? phone;
    cleaned = cleaned.replace(new RegExp(`@${rawUser}\\b`, "gi"), "");
    cleaned = cleaned.replace(new RegExp(`@${phone}\\b`, "gi"), "");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

const ESCALATE_STAFF_MARKER_RE = /\[\[\s*ESCALATE_STAFF\s*\]\]/gi;

export function extractEscalationMarker(rawText: string): {
  text: string;
  escalate: boolean;
} {
  const escalate = ESCALATE_STAFF_MARKER_RE.test(rawText);
  ESCALATE_STAFF_MARKER_RE.lastIndex = 0;
  if (!escalate) {
    return { text: rawText, escalate: false };
  }
  const cleaned = rawText
    .replace(ESCALATE_STAFF_MARKER_RE, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  return { text: cleaned, escalate: true };
}

export class WhatsAppGuardClient {
  readonly accountId: string;
  readonly config: WhatsAppGuardAccountConfig;
  readonly handover: HandoverManager;
  readonly antiSpam: AntiSpamEngine;
  readonly autoReply: AutoReplyEngine;
  readonly chatStore: ChatStore;
  readonly blastQueue: BlastQueueManager;

  private readonly logger: OpenClawLogger;
  private sock: WASocket | null = null;
  private isConnected = false;
  private isStopping = false;
  private connectSeq = 0;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private botPhone = "";
  private botLid = "";
  private connectionState: ConnectionState = "disconnected";
  private currentQr: string | null = null;
  private qrUpdatedAt: number | null = null;
  private connectedAt: number | null = null;
  private lastError: string | null = null;
  private logSeq = 0;
  private activeGenerations = 0;
  private readonly maxConcurrentGenerations = 4;
  private staffNotifChain: Promise<void> = Promise.resolve();
  private lastStaffNotifAt = 0;
  private readonly recentLogs: ActivityLogEntry[] = [];
  private readonly maxRecentLogs = 200;

  /**
   * Keeps the latest inbound WAMessage per JID so group replies can quote it.
   */
  private readonly lastInboundMessage = new Map<string, WAMessage>();

  /**
   * Prevents a race condition where Baileys emits the `fromMe: true` upsert
   * milliseconds before `sock.sendMessage(...)` resolves its Promise.
   */
  private readonly inFlightBotSends = new Map<string, number>();

  constructor(options: {
    accountId: string;
    config: WhatsAppGuardAccountConfig;
    logger?: OpenClawLogger;
    openClawDispatcher?: ReplyGenerator;
  }) {
    this.accountId = options.accountId;
    this.config = options.config;
    const baseLogger: OpenClawLogger = options.logger ?? {
      info: (msg, meta) =>
        console.log(`[wa-guard:${this.accountId}] ${msg}`, meta ?? ""),
      warn: (msg, meta) =>
        console.warn(`[wa-guard:${this.accountId}] ${msg}`, meta ?? ""),
      error: (msg, meta) =>
        console.error(`[wa-guard:${this.accountId}] ${msg}`, meta ?? ""),
    };
    this.logger = {
      info: (msg, meta) => {
        this.pushLog("info", msg, meta);
        baseLogger.info(msg, meta);
      },
      warn: (msg, meta) => {
        this.pushLog("warn", msg, meta);
        baseLogger.warn(msg, meta);
      },
      error: (msg, meta) => {
        this.pushLog("error", msg, meta);
        baseLogger.error(msg, meta);
      },
      debug: (msg, meta) => {
        this.pushLog("debug", msg, meta);
        baseLogger.debug?.(msg, meta);
      },
    };

    this.handover = new HandoverManager(this.config.handover, {
      stateFile: this.config.stateFile,
    });
    this.antiSpam = new AntiSpamEngine(this.config.antiSpam);
    this.chatStore = new ChatStore(this.config.chatStore, this.accountId);

    let dispatcher = options.openClawDispatcher;
    if (!dispatcher && this.config.openclawGateway.enabled) {
      const bridge = new OpenClawGatewayBridge(this.config.openclawGateway, {
        chatStore: this.chatStore,
        logger: this.logger,
        blockFrom: this.config.blockFrom,
        allowFrom: this.config.allowFrom,
      });
      dispatcher = (ctx) => bridge.generateReplyDetailed(ctx);
      this.logger.info(
        `OpenClaw Gateway Bridge aktif -> ${this.config.openclawGateway.url} (agent=${this.config.openclawGateway.agentId})`,
      );
    }

    this.autoReply = new AutoReplyEngine(this.config.autoReply, dispatcher);
    this.blastQueue = new BlastQueueManager(
      (jid, text, opts) => this.sendBlastText(jid, text, opts),
      this.logger,
    );
  }

  private isSocketOpen(): boolean {
    if (!this.sock || !this.isConnected || this.isStopping) return false;
    const ws = (this.sock as unknown as {
      ws?: { isOpen?: boolean; isClosed?: boolean; readyState?: number };
    }).ws;
    if (ws) {
      if (typeof ws.isClosed === "boolean" && ws.isClosed) return false;
      if (typeof ws.isOpen === "boolean" && !ws.isOpen) return false;
      if (typeof ws.readyState === "number" && ws.readyState !== 1) return false;
    }
    return true;
  }

  async start(): Promise<void> {
    if (!this.config.enabled) {
      this.logger.info("Account disabled in config; skipping start.");
      return;
    }

    if (this.sock || this.connectionState === "connecting") {
      return;
    }

    this.isStopping = false;
    this.lastError = null;
    this.connectionState = "connecting";
    fs.mkdirSync(this.config.authDir, { recursive: true });
    await this.connect();
  }

  async disconnect(): Promise<void> {
    this.isStopping = true;
    this.connectSeq += 1;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const prevSock = this.sock;
    this.sock = null;
    if (prevSock) {
      try {
        prevSock.ev.removeAllListeners("connection.update");
        prevSock.ev.removeAllListeners("messages.upsert");
        prevSock.ev.removeAllListeners("creds.update");
      } catch {
        // Ignore listener cleanup errors
      }
      try {
        prevSock.end(undefined);
      } catch {
        // Ignore disconnect errors
      }
    }
    this.isConnected = false;
    this.connectedAt = null;
    this.currentQr = null;
    this.qrUpdatedAt = null;
    this.connectionState = "disconnected";
    this.logger.info("Koneksi WhatsApp diputus.");
  }

  async reconnect(): Promise<void> {
    await this.disconnect();
    this.isStopping = false;
    this.reconnectAttempts = 0;
    this.lastError = null;
    this.connectionState = "connecting";
    fs.mkdirSync(this.config.authDir, { recursive: true });
    await this.connect();
  }

  async resetAuthAndReconnect(): Promise<void> {
    if (this.sock && this.isConnected) {
      try {
        await this.sock.logout();
      } catch {
        // Best-effort logout before clearing local authDir
      }
    }
    await this.disconnect();
    try {
      fs.rmSync(this.config.authDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
    this.botPhone = "";
    this.botLid = "";
    this.connectedAt = null;
    this.logger.info("Sesi authDir dihapus; memulai pairing QR baru.");
    await this.reconnect();
  }

  async stop(): Promise<void> {
    this.blastQueue.stopAll();
    await this.disconnect();
    this.antiSpam.dispose();
    this.chatStore.close();
    this.logger.info("WhatsApp Guard client stopped.");
  }

  getQrState(): {
    connectionState: ConnectionState;
    qr: string | null;
    qrUpdatedAt: number | null;
    botPhone: string;
    connected: boolean;
    lastError: string | null;
  } {
    const liveConnected = this.isSocketOpen();
    if (this.isConnected && !liveConnected) {
      this.isConnected = false;
      if (this.connectionState === "connected") {
        this.connectionState = this.isStopping ? "disconnected" : "connecting";
      }
    }
    return {
      connectionState: this.connectionState,
      qr: this.currentQr,
      qrUpdatedAt: this.qrUpdatedAt,
      botPhone: this.botPhone,
      connected: liveConnected,
      lastError: this.lastError,
    };
  }

  getRecentLogs(
    limit = 100,
    options?: { level?: string; search?: string; beforeId?: number },
  ): ActivityLogEntry[] {
    if (this.config.chatStore.enabled) {
      try {
        return this.chatStore.getActivityLogs({
          accountId: this.accountId,
          level: options?.level,
          search: options?.search,
          beforeId: options?.beforeId,
          limit,
        });
      } catch {
        // Fallback to in-memory ring buffer if SQLite is closed
      }
    }
    const safeLimit = Math.min(Math.max(limit, 1), this.maxRecentLogs);
    return this.recentLogs.slice(-safeLimit).reverse();
  }

  private pushLog(
    level: ActivityLogEntry["level"],
    message: string,
    meta?: Record<string, unknown>,
  ): void {
    const now = Date.now();
    this.logSeq += 1;
    this.recentLogs.push({
      id: this.logSeq,
      timestamp: now,
      level,
      message,
      meta,
    });
    if (this.recentLogs.length > this.maxRecentLogs) {
      this.recentLogs.shift();
    }
    if (this.chatStore) {
      try {
        this.chatStore.saveActivityLog({
          accountId: this.accountId,
          level,
          message,
          meta,
          timestamp: now,
        });
      } catch {
        // Never break message pipeline on log persistence error
      }
    }
  }

  getStatus(): {
    accountId: string;
    connected: boolean;
    connectionState: ConnectionState;
    botPhone: string;
    botLid: string;
    hasQr: boolean;
    qrUpdatedAt: number | null;
    connectedAt: number | null;
    reconnectAttempts: number;
    lastError: string | null;
    pausedCount: number;
    antiSpam: ReturnType<AntiSpamEngine["getStats"]>;
  } {
    const liveConnected = this.isSocketOpen();
    if (this.isConnected && !liveConnected) {
      this.isConnected = false;
      if (this.connectionState === "connected") {
        this.connectionState = this.isStopping ? "disconnected" : "connecting";
      }
    }
    return {
      accountId: this.accountId,
      connected: liveConnected,
      connectionState: this.connectionState,
      botPhone: this.botPhone,
      botLid: this.botLid,
      hasQr: Boolean(this.currentQr),
      qrUpdatedAt: this.qrUpdatedAt,
      connectedAt: this.connectedAt,
      reconnectAttempts: this.reconnectAttempts,
      lastError: this.lastError,
      pausedCount: this.handover.listPaused().length,
      antiSpam: this.antiSpam.getStats(),
    };
  }

  /**
   * Sends a text message through the full anti-spam queue, typing simulation,
   * handover safety checks, and ChatStore persistence.
   */
  async sendGuardedText(
    target: string,
    text: string,
    options?: {
      bypassHandoverCheck?: boolean;
      quotedMessage?: WAMessage;
      tokenUsage?: TokenUsage;
    },
  ): Promise<{
    ok: boolean;
    messageId?: string;
    sentMessage?: WAMessage;
    skippedReason?: string;
  }> {
    const jid = toWhatsAppJid(target);
    const trimmed = text.trim();
    if (!trimmed) {
      return { ok: false, skippedReason: "empty_text" };
    }

    if (!options?.bypassHandoverCheck && this.handover.isPaused(jid)) {
      return { ok: false, skippedReason: "handover_paused" };
    }

    const preCheck = this.antiSpam.canSendOutbound(jid, trimmed);
    if (!preCheck.allowed) {
      this.logger.warn("Outbound blocked by anti-spam guard", {
        jid,
        reason: preCheck.reason,
        retryAfterMs: preCheck.retryAfterMs,
      });
      return { ok: false, skippedReason: preCheck.reason };
    }

    let sentMessageId: string | undefined;
    let sentMessage: WAMessage | undefined;
    const sent = await this.antiSpam
      .enqueueOutbound(jid, trimmed, async () => {
        if (!this.sock || !this.isConnected) {
          throw new Error("WhatsApp socket is not connected");
        }

        // Final check right before sending in case staff replied while waiting in queue
        if (!options?.bypassHandoverCheck && this.handover.isPaused(jid)) {
          throw new Error("SKIP_HANDOVER_PAUSED");
        }

        const delayMs = this.antiSpam.computeReplyDelayMs(trimmed);
        if (this.config.antiSpam.simulateTyping) {
          try {
            await this.sock.presenceSubscribe(jid);
            await this.sock.sendPresenceUpdate("composing", jid);
          } catch {
            // Presence updates are best-effort
          }
        }

        if (delayMs > 0) {
          await sleep(delayMs);
        }

        // Re-check once more after typing delay in case staff replied during typing!
        if (!options?.bypassHandoverCheck && this.handover.isPaused(jid)) {
          if (this.config.antiSpam.simulateTyping) {
            await this.sock.sendPresenceUpdate("paused", jid).catch(() => {});
          }
          throw new Error("SKIP_HANDOVER_PAUSED");
        }

        if (this.config.antiSpam.simulateTyping) {
          await this.sock.sendPresenceUpdate("paused", jid).catch(() => {});
        }

        // Increment in-flight counter so Baileys echo won't be mistaken for staff reply
        const currentInFlight = this.inFlightBotSends.get(jid) ?? 0;
        this.inFlightBotSends.set(jid, currentInFlight + 1);

        try {
          const result = await this.sock.sendMessage(
            jid,
            { text: trimmed },
            options?.quotedMessage ? { quoted: options.quotedMessage } : undefined,
          );
          sentMessage = result ?? undefined;
          sentMessageId = result?.key?.id ?? undefined;
          this.handover.registerBotMessage(sentMessageId);

          // Persist bot reply into ChatStore (including AI token usage if present)
          this.chatStore.saveMessage({
            accountId: this.accountId,
            chatJid: jid,
            chatType: jid.endsWith("@g.us") ? "group" : "dm",
            senderJid: this.sock.user?.id ?? "bot",
            senderPhone: this.botPhone || "bot",
            senderName: "Bot",
            direction: "outbound_bot",
            messageId: sentMessageId,
            text: trimmed,
            promptTokens: options?.tokenUsage?.promptTokens,
            completionTokens: options?.tokenUsage?.completionTokens,
            totalTokens: options?.tokenUsage?.totalTokens,
            createdAt: Date.now(),
          });
        } finally {
          // Keep in-flight marker briefly to cover async echo delivery
          setTimeout(() => {
            const count = this.inFlightBotSends.get(jid) ?? 1;
            if (count <= 1) this.inFlightBotSends.delete(jid);
            else this.inFlightBotSends.set(jid, count - 1);
          }, 3_000);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.message === "SKIP_HANDOVER_PAUSED") {
          return false;
        }
        throw err;
      });

    if (!sent) {
      return { ok: false, skippedReason: "queue_guard_or_handover" };
    }

    return { ok: true, messageId: sentMessageId, sentMessage };
  }

  /**
   * Marks a WhatsApp chat as Unread (green dot on staff phone / WhatsApp Web)
   * using Baileys chatModify app-state patch.
   */
  async markChatUnread(
    target: string,
    latestSentMessage?: WAMessage,
  ): Promise<{ ok: boolean; error?: string }> {
    const jid = toWhatsAppJid(target);
    if (!this.sock || !this.isSocketOpen()) {
      return { ok: false, error: "WhatsApp belum terhubung." };
    }

    const lastMessages: Array<{
      key: WAMessage["key"];
      messageTimestamp: number;
    }> = [];

    const pushMsg = (msg?: WAMessage): void => {
      if (!msg?.key?.id) return;
      if (lastMessages.some((m) => m.key.id === msg.key.id)) return;
      const rawTs = msg.messageTimestamp;
      const ts =
        typeof rawTs === "number"
          ? rawTs
          : rawTs && typeof rawTs === "object" && "toNumber" in rawTs
            ? Number((rawTs as { toNumber: () => number }).toNumber())
            : Math.floor(Date.now() / 1000);
      lastMessages.push({
        key: {
          ...msg.key,
          remoteJid: msg.key.remoteJid || jid,
        },
        messageTimestamp: ts,
      });
    };

    // Baileys expects newest message first
    pushMsg(latestSentMessage);
    pushMsg(this.lastInboundMessage.get(jid));

    // Fallback to latest persisted message from SQLite if not in memory
    if (lastMessages.length === 0) {
      const recent = this.chatStore.getHistory({
        accountId: this.accountId,
        chatJid: jid,
        limit: 1,
      });
      const latest = recent[0];
      if (latest?.messageId) {
        lastMessages.push({
          key: {
            remoteJid: jid,
            id: latest.messageId,
            fromMe: latest.direction !== "inbound",
          },
          messageTimestamp: Math.floor(latest.createdAt / 1000),
        });
      }
    }

    if (lastMessages.length === 0) {
      return {
        ok: false,
        error: "Tidak ada ID pesan terakhir untuk menandai chat belum dibaca.",
      };
    }

    try {
      await this.sock.chatModify(
        {
          markRead: false,
          lastMessages,
        },
        jid,
      );
      this.logger.info(`Chat ${jid} ditandai belum dibaca (unread) untuk petugas.`);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Gagal menandai chat ${jid} sebagai unread`, { error: msg });
      return { ok: false, error: msg };
    }
  }

  /**
   * Sends a single queued blast / control reminder message with natural typing
   * simulation, echo-safe bot registration, and ChatStore persistence.
   */
  private async sendBlastText(
    jid: string,
    text: string,
    options: { skipIfPaused: boolean },
  ): Promise<{ ok: boolean; messageId?: string; skippedReason?: string; error?: string }> {
    if (!this.sock || !this.isSocketOpen()) {
      return { ok: false, error: "WhatsApp belum terhubung." };
    }
    if (options.skipIfPaused && this.handover.isPaused(jid)) {
      return { ok: false, skippedReason: "handover_paused" };
    }

    if (this.config.antiSpam.simulateTyping) {
      try {
        await this.sock.presenceSubscribe(jid);
        await this.sock.sendPresenceUpdate("composing", jid);
        await sleep(1_500 + Math.floor(Math.random() * 1_500));
        await this.sock.sendPresenceUpdate("paused", jid);
      } catch {
        // Presence updates are best-effort
      }
    }

    const currentInFlight = this.inFlightBotSends.get(jid) ?? 0;
    this.inFlightBotSends.set(jid, currentInFlight + 1);

    try {
      const result = await this.sock.sendMessage(jid, { text });
      const messageId = result?.key?.id ?? undefined;
      this.handover.registerBotMessage(messageId);
      this.chatStore.saveMessage({
        accountId: this.accountId,
        chatJid: jid,
        chatType: jid.endsWith("@g.us") ? "group" : "dm",
        senderJid: this.sock.user?.id ?? "bot",
        senderPhone: this.botPhone || "bot",
        senderName: "Bot (Notif)",
        direction: "outbound_bot",
        messageId,
        text,
        createdAt: Date.now(),
      });
      return { ok: true, messageId };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      setTimeout(() => {
        const count = this.inFlightBotSends.get(jid) ?? 1;
        if (count <= 1) this.inFlightBotSends.delete(jid);
        else this.inFlightBotSends.set(jid, count - 1);
      }, 3_000);
    }
  }

  /**
   * Sends a direct internal notification message to a staff phone without
   * triggering handover on the staff chat or tripping customer rate limits.
   */
  private async sendStaffNotification(
    target: string,
    text: string,
  ): Promise<{ ok: boolean; messageId?: string; error?: string }> {
    const jid = toWhatsAppJid(target);
    if (!this.sock || !this.isSocketOpen()) {
      return { ok: false, error: "WhatsApp belum terhubung." };
    }
    const currentInFlight = this.inFlightBotSends.get(jid) ?? 0;
    this.inFlightBotSends.set(jid, currentInFlight + 1);
    try {
      const result = await this.sock.sendMessage(jid, { text });
      const messageId = result?.key?.id ?? undefined;
      this.handover.registerBotMessage(messageId);
      return { ok: true, messageId };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      setTimeout(() => {
        const count = this.inFlightBotSends.get(jid) ?? 1;
        if (count <= 1) this.inFlightBotSends.delete(jid);
        else this.inFlightBotSends.set(jid, count - 1);
      }, 3_000);
    }
  }

  /**
   * Escalates a patient chat to human staff:
   * 1) Pauses auto-reply for the chat (handover)
   * 2) Marks the patient chat as Unread (green dot on staff WhatsApp)
   * 3) Sends a WhatsApp alert to all configured handover.notifyPhones
   */
  private async escalateChatToStaff(
    patientJid: string,
    info: {
      contactName: string;
      contactPhone: string;
      lastMessageText: string;
      sentMessage?: WAMessage;
    },
  ): Promise<void> {
    this.handover.pauseChat(patientJid, {
      reason: "ai_escalation",
      lastStaffMessage: "Eskalasi otomatis AI ke petugas",
    });

    this.logger.info(
      `Eskalasi ke petugas dipicu untuk ${patientJid} (${info.contactName || info.contactPhone}).`,
    );

    if (this.config.handover.markUnreadOnEscalate) {
      // Brief pause so WhatsApp commits our outbound reply before applying markRead: false
      await sleep(400);
      await this.markChatUnread(patientJid, info.sentMessage);
    }

    const notifyPhones = (this.config.handover.notifyPhones ?? [])
      .map((p) => p.trim())
      .filter(Boolean);
    if (notifyPhones.length === 0) return;

    const preview =
      info.lastMessageText.length > 220
        ? `${info.lastMessageText.slice(0, 220)}...`
        : info.lastMessageText;
    const displayContact = info.contactPhone
      ? `${info.contactName || "Pasien"} (${info.contactPhone})`
      : `${info.contactName || "Pasien"} (${patientJid})`;

    const notifText = [
      "Pasien butuh bantuan petugas.",
      `Pasien: ${displayContact}`,
      `Pesan terakhir: "${preview}"`,
      "Bot sudah dijeda otomatis untuk chat ini dan chat ditandai belum dibaca.",
    ].join("\n");

    const notified = new Set<string>();
    const targets: string[] = [];
    for (const phone of notifyPhones) {
      const staffJid = toWhatsAppJid(phone);
      if (notified.has(staffJid) || staffJid === patientJid) continue;
      notified.add(staffJid);
      targets.push(staffJid);
    }

    if (targets.length === 0) return;

    // Serialize staff notifications with natural random jitter (1.5s–3.5s)
    // so multi-staff or concurrent patient escalations never burst simultaneously.
    const runBatch = async (): Promise<void> => {
      for (const staffJid of targets) {
        if (this.lastStaffNotifAt > 0) {
          const minGapMs = 1_500 + Math.floor(Math.random() * 2_000);
          const elapsed = Date.now() - this.lastStaffNotifAt;
          if (elapsed < minGapMs) {
            await sleep(minGapMs - elapsed);
          }
        }
        const res = await this.sendStaffNotification(staffJid, notifText);
        this.lastStaffNotifAt = Date.now();
        if (res.ok) {
          this.logger.info(
            `Notifikasi eskalasi terkirim ke petugas ${staffJid} untuk pasien ${patientJid}.`,
          );
        } else {
          this.logger.warn(
            `Gagal mengirim notifikasi eskalasi ke petugas ${staffJid}`,
            { error: res.error },
          );
        }
      }
    };

    const next = this.staffNotifChain.then(runBatch, runBatch);
    this.staffNotifChain = next.catch(() => {});
    await next;
  }

  private async connect(): Promise<void> {
    const mySeq = ++this.connectSeq;
    const { state, saveCreds } = await useMultiFileAuthState(this.config.authDir);
    if (this.isStopping || mySeq !== this.connectSeq) return;

    const { version } = await fetchLatestBaileysVersion();
    if (this.isStopping || mySeq !== this.connectSeq) return;

    const baileysLogger = pino({ level: "warn" });

    const sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, baileysLogger),
      },
      logger: baileysLogger,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      defaultQueryTimeoutMs: 60_000,
    });

    this.sock = sock;

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", (update) => {
      // Ignore stale events from a replaced or disconnected socket
      if (mySeq !== this.connectSeq || this.sock !== sock) return;

      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        this.isConnected = false;
        this.currentQr = qr;
        this.qrUpdatedAt = Date.now();
        this.connectionState = "qr";
        this.lastError = null;
        if (this.config.webUi.enabled) {
          this.logger.info(
            `QR code siap di-scan melalui Web Dashboard (http://${this.config.webUi.host === "0.0.0.0" ? "127.0.0.1" : this.config.webUi.host}:${this.config.webUi.port}).`,
          );
        } else {
          this.logger.info("Scan QR code berikut menggunakan WhatsApp di HP:");
          qrcode.generate(qr, { small: true });
        }
      }

      if (connection === "connecting") {
        this.isConnected = false;
        if (!this.currentQr) {
          this.connectionState = "connecting";
        }
      }

      if (connection === "open") {
        if (this.isStopping) {
          try { sock.end(undefined); } catch { /* ignore */ }
          return;
        }
        this.isConnected = true;
        this.connectionState = "connected";
        this.currentQr = null;
        this.qrUpdatedAt = null;
        this.connectedAt = Date.now();
        this.lastError = null;
        this.reconnectAttempts = 0;
        this.botPhone = sock.user?.id ? normalizePhone(sock.user.id) : "";
        const userWithLid = sock.user as { id?: string; lid?: string } | undefined;
        this.botLid = userWithLid?.lid ? normalizePhone(userWithLid.lid) : "";
        this.logger.info(
          `WhatsApp terhubung (phone=${this.botPhone || "unknown"}, lid=${this.botLid || "-"}) dan siap melayani auto-reply.`,
        );
      }

      if (connection === "close") {
        this.isConnected = false;
        this.connectedAt = null;
        this.currentQr = null;
        this.qrUpdatedAt = null;
        this.sock = null;
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output
          ?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        if (this.isStopping) {
          this.connectionState = "disconnected";
          return;
        }

        if (loggedOut) {
          this.connectionState = "logged_out";
          this.lastError =
            "Sesi WhatsApp logged out. Klik QR Baru untuk pairing ulang.";
          this.logger.error(
            "Sesi WhatsApp logged out. Hapus folder authDir lalu scan QR ulang.",
            { authDir: this.config.authDir },
          );
          return;
        }

        this.connectionState = "connecting";
        this.lastError = `Koneksi terputus (code=${statusCode ?? "unknown"})`;
        this.reconnectAttempts += 1;
        const backoffMs = Math.min(
          30_000,
          2_000 * 2 ** (this.reconnectAttempts - 1),
        );
        this.logger.warn(
          `Koneksi terputus (code=${statusCode}). Reconnect dalam ${backoffMs}ms...`,
        );
        this.reconnectTimer = setTimeout(() => {
          if (this.isStopping || mySeq !== this.connectSeq) return;
          void this.connect();
        }, backoffMs);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (mySeq !== this.connectSeq || this.sock !== sock) return;
      // Only handle real-time incoming/outgoing notifications (ignore history sync)
      if (type !== "notify") return;

      for (const msg of messages) {
        await this.handleUpsertMessage(msg);
      }
    });
  }

  private async handleUpsertMessage(msg: WAMessage): Promise<void> {
    const jid = msg.key.remoteJid;
    if (!jid) return;

    // Ignore WhatsApp Status / Broadcast / Newsletters
    if (
      this.config.ignoreStatus &&
      (jid === "status@broadcast" || jid.endsWith("@newsletter"))
    ) {
      return;
    }

    const isGroup = jid.endsWith("@g.us");
    const chatType: "dm" | "group" = isGroup ? "group" : "dm";
    const rawText = extractMessageText(msg);
    const text = rawText.length > 8_000 ? rawText.slice(0, 8_000) : rawText;
    const { mentionedJids, quotedParticipant } = extractMessageContextInfo(msg);
    const now = Date.now();

    // 1. Outgoing messages (fromMe === true): distinguish bot vs self-chat vs manual staff reply
    if (msg.key.fromMe) {
      if (this.handover.isBotMessage(msg.key.id)) {
        return;
      }
      if ((this.inFlightBotSends.get(jid) ?? 0) > 0) {
        this.handover.registerBotMessage(msg.key.id);
        return;
      }

      // Ignore internal WhatsApp protocol/sync/receipt messages with no user content
      if (!isUserAuthoredMessage(msg)) {
        return;
      }

      const jidNorm = normalizePhone(jid);
      const isSelfChat =
        !isGroup &&
        ((this.botPhone !== "" && jidNorm === this.botPhone) ||
          (this.botLid !== "" && jidNorm === this.botLid));

      if (isSelfChat) {
        if (!this.config.allowSelfChat) {
          this.logger.info(
            `Pesan ke nomor sendiri (${jid}) diabaikan. Kirim dari nomor WA lain untuk tes, atau set "allowSelfChat": true di config.local.json.`,
          );
          return;
        }
        // Fall through to inbound auto-reply pipeline for solo testing!
      } else {
        const result = this.handover.handleFromMeMessage(jid, msg.key.id, text);
        const isHandoverTrigger =
          result.action === "paused_by_reply" || result.action === "command_off";

        if (text.trim()) {
          this.chatStore.saveMessage({
            accountId: this.accountId,
            chatJid: jid,
            chatType,
            senderJid: this.sock?.user?.id ?? "staff",
            senderPhone: this.botPhone || "staff",
            senderName: "Petugas",
            direction: "outbound_staff",
            messageId: msg.key.id ?? undefined,
            text,
            mentionedJids: mentionedJids.length > 0 ? mentionedJids : undefined,
            isHandoverTrigger,
            createdAt: now,
          });
        }

        if (result.action === "paused_by_reply") {
          this.antiSpam.clearDebounce(jid);
          this.logger.info(
            `Petugas membalas manual di ${jid} -> Auto-reply DIHENTIKAN (handover aktif).`,
          );
        } else if (result.action === "command_off") {
          this.antiSpam.clearDebounce(jid);
          this.logger.info(
            `Petugas menonaktifkan bot permanen untuk ${jid} (/bot off).`,
          );
        } else if (result.action === "command_on") {
          this.logger.info(
            `Petugas mengaktifkan kembali bot untuk ${jid} (/bot on).`,
          );
        } else if (result.action === "command_status") {
          this.logger.info(`Status bot untuk ${jid}:`, {
            paused: result.entry !== null,
            entry: result.entry,
          });
        }
        return;
      }
    }

    // 2. Inbound messages
    if (!text.trim()) {
      const msgKeys = msg.message ? Object.keys(msg.message) : [];
      if (msgKeys.length > 0) {
        this.logger.info(
          `Pesan masuk non-teks di ${jid} dilewati (keys=${msgKeys.join(",")}).`,
        );
      }
      return;
    }

    const senderJid = msg.key.participant ?? jid;
    const senderPhone = normalizePhone(senderJid);
    const pushName = msg.pushName ?? "";
    this.logger.info(
      `Pesan masuk [${chatType}] dari ${pushName || senderPhone} (${jid}): "${text.slice(0, 80)}"`,
    );

    // 2a. Check if sender is a registered staff phone inside a group chat
    if (isGroup && this.handover.isStaffPhone(senderPhone)) {
      const staffResult = this.handover.handleStaffGroupMessage(
        jid,
        senderPhone,
        text,
      );
      const isHandoverTrigger =
        staffResult.action === "paused_by_reply" ||
        staffResult.action === "command_off";

      this.chatStore.saveMessage({
        accountId: this.accountId,
        chatJid: jid,
        chatType: "group",
        senderJid,
        senderPhone,
        senderName: pushName || "Petugas",
        direction: "outbound_staff",
        messageId: msg.key.id ?? undefined,
        text,
        mentionedJids: mentionedJids.length > 0 ? mentionedJids : undefined,
        isHandoverTrigger,
        agentEligible: true,
        createdAt: now,
      });

      if (isHandoverTrigger) {
        this.antiSpam.clearDebounce(jid);
        this.logger.info(
          `Petugas (${senderPhone}) membalas di grup ${jid} -> Auto-reply grup DIHENTIKAN.`,
        );
      } else if (staffResult.action === "command_on") {
        this.logger.info(
          `Petugas (${senderPhone}) mengaktifkan kembali bot di grup ${jid}.`,
        );
      }
      return;
    }

    // 2b. Allowlist / Blocklist enforcement BEFORE any persistence or flood state
    if (this.config.blockFrom.length > 0) {
      const blocked = this.config.blockFrom.some(
        (num) => normalizePhone(num) === senderPhone,
      );
      if (blocked) return;
    }

    if (this.config.allowFrom.length > 0 && !isGroup) {
      const allowed = this.config.allowFrom.some(
        (num) => normalizePhone(num) === senderPhone,
      );
      if (!allowed) return;
    }

    // 2c. Group filter & @mention tag trigger check BEFORE persistence into agent context
    if (isGroup) {
      if (this.config.ignoreGroups || !this.config.group.enabled) {
        return;
      }

      const triggered = shouldTriggerGroupReply({
        groupJid: jid,
        text,
        mentionedJids,
        quotedParticipant,
        botPhone: this.botPhone,
        botLid: this.botLid,
        groupConfig: this.config.group,
      });

      if (!triggered) {
        this.logger.info(
          `Pesan grup di ${jid} diabaikan karena tidak men-tag bot (mentionedJids=${JSON.stringify(mentionedJids)}).`,
        );
        return;
      }
    }

    // 2d. Anti-spam inbound flood detection BEFORE persistence to prevent DB exhaustion
    const flood = this.antiSpam.checkInboundFlood(jid);
    if (!flood.allowed) {
      if (flood.newlyMuted) {
        this.logger.warn(
          `Terdeteksi flood/spam dari ${jid}. Nomor di-mute sementara selama ${this.config.antiSpam.floodMuteMinutes} menit.`,
        );
      }
      return;
    }

    // Persist verified, flood-admitted, eligible inbound message to ChatStore
    this.chatStore.saveMessage({
      accountId: this.accountId,
      chatJid: jid,
      chatType,
      senderJid,
      senderPhone,
      senderName: pushName,
      direction: "inbound",
      messageId: msg.key.id ?? undefined,
      text,
      mentionedJids: mentionedJids.length > 0 ? mentionedJids : undefined,
      agentEligible: true,
      createdAt: now,
    });

    // 2e. Handover evaluation:
    // If patient chats again after minStaffSilenceMinutes -> auto-resume bot!
    // If still in active handover window (or permanently paused) -> stay silent.
    const handoverEval = this.handover.evaluateCustomerMessage(jid);
    if (handoverEval.paused) {
      this.logger.info(
        `Pesan dari ${jid} dilewati karena masih dalam handover petugas.`,
      );
      return;
    }
    if (handoverEval.resumedByCustomer) {
      this.logger.info(
        `Pasien/pelanggan di ${jid} mengirim chat baru -> Bot otomatis AKTIF kembali.`,
      );
    }

    // Natural delayed read receipt
    if (this.config.antiSpam.markAsRead && this.sock && msg.key.id) {
      const readDelay = this.antiSpam.computeReadDelayMs();
      const keyToRead = msg.key;
      setTimeout(() => {
        if (!this.handover.isPaused(jid)) {
          void this.sock?.readMessages([keyToRead]).catch(() => {});
        }
      }, readDelay);
    }

    this.lastInboundMessage.set(jid, msg);

    // Strip @mention tags in groups so rules/agent get clean text
    const cleanText = isGroup ? stripMentionTags(text, mentionedJids) : text;
    const messageId = msg.key.id ?? "";

    // Debounce & batch consecutive customer messages
    this.antiSpam.enqueueInbound(
      jid,
      cleanText || text,
      messageId,
      async (combinedText, messageIds) => {
        // Re-check handover after debounce window
        if (this.handover.isPaused(jid)) {
          return;
        }

        const adminPhoneSet = new Set(
          (this.config.openclawGateway.adminPhones ?? [])
            .map((p) => normalizePhone(p))
            .filter(Boolean),
        );
        const isAdmin =
          !isGroup &&
          adminPhoneSet.size > 0 &&
          (adminPhoneSet.has(senderPhone) ||
            adminPhoneSet.has(normalizePhone(jid)));

        const ctx: InboundMessageContext = {
          accountId: this.accountId,
          jid,
          senderPhone,
          pushName,
          text: combinedText,
          isGroup,
          isAdmin,
          mentionedJids: mentionedJids.length > 0 ? mentionedJids : undefined,
          messageIds,
          timestamp: Date.now(),
        };

        try {
          // Enforce outbound quota & bounded concurrency BEFORE invoking AI inference
          const quotaCheck = this.antiSpam.canGenerateReply(jid);
          if (!quotaCheck.allowed) {
            this.logger.warn(
              `Generasi balasan dilewati untuk ${jid} karena kuota outbound penuh (${quotaCheck.reason}).`,
            );
            return;
          }
          if (this.activeGenerations >= this.maxConcurrentGenerations) {
            this.logger.warn(
              `Generasi balasan dilewati untuk ${jid} karena batas konkurensi AI tercapai.`,
            );
            return;
          }

          this.activeGenerations += 1;
          let reply: GeneratedReply | null = null;
          try {
            reply = await this.autoReply.generateReplyDetailed(ctx);
          } finally {
            this.activeGenerations = Math.max(0, this.activeGenerations - 1);
          }
          if (!reply) {
            this.logger.info(
              `Tidak ada balasan untuk ${jid} (autoReply.enabled=${this.config.autoReply.enabled}, AI & fallback kosong).`,
            );
            return;
          }

          const extracted = isAdmin
            ? { text: reply.text, escalate: false }
            : extractEscalationMarker(reply.text);
          const finalReplyText =
            extracted.text ||
            (extracted.escalate
              ? "Siap, chat ini sudah saya teruskan ke petugas klinik ya, mohon ditunggu sebentar."
              : "");
          if (!finalReplyText) {
            return;
          }

          const quotedMessage =
            isGroup && this.config.group.quoteReply
              ? this.lastInboundMessage.get(jid)
              : undefined;

          const sendResult = await this.sendGuardedText(jid, finalReplyText, {
            quotedMessage,
            tokenUsage: reply.usage,
          });
          if (sendResult.ok) {
            this.logger.info(`Auto-reply terkirim ke ${jid}`, {
              messageId: sendResult.messageId,
              source: reply.source,
              tokens: reply.usage?.totalTokens,
              escalated: extracted.escalate || undefined,
            });
            if (extracted.escalate) {
              await this.escalateChatToStaff(jid, {
                contactName: pushName,
                contactPhone: senderPhone,
                lastMessageText: combinedText,
                sentMessage: sendResult.sentMessage,
              });
            }
          } else {
            this.logger.info(`Auto-reply dibatalkan untuk ${jid}`, {
              reason: sendResult.skippedReason,
            });
          }
        } catch (err) {
          this.logger.error("Gagal memproses auto-reply", {
            jid,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    );
  }
}

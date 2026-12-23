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
import { ChatStore } from "./chat-store.js";
import { normalizePhone, toWhatsAppJid } from "./config.js";
import { HandoverManager } from "./handover.js";
import { OpenClawGatewayBridge } from "./openclaw-bridge.js";
import type {
  GroupConfig,
  InboundMessageContext,
  OpenClawLogger,
  ReplyGenerator,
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

export class WhatsAppGuardClient {
  readonly accountId: string;
  readonly config: WhatsAppGuardAccountConfig;
  readonly handover: HandoverManager;
  readonly antiSpam: AntiSpamEngine;
  readonly autoReply: AutoReplyEngine;
  readonly chatStore: ChatStore;

  private readonly logger: OpenClawLogger;
  private sock: WASocket | null = null;
  private isConnected = false;
  private isStopping = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private botPhone = "";
  private botLid = "";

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
    this.logger = options.logger ?? {
      info: (msg, meta) =>
        console.log(`[wa-guard:${this.accountId}] ${msg}`, meta ?? ""),
      warn: (msg, meta) =>
        console.warn(`[wa-guard:${this.accountId}] ${msg}`, meta ?? ""),
      error: (msg, meta) =>
        console.error(`[wa-guard:${this.accountId}] ${msg}`, meta ?? ""),
    };

    this.handover = new HandoverManager(this.config.handover, {
      stateFile: this.config.stateFile,
    });
    this.antiSpam = new AntiSpamEngine(this.config.antiSpam);
    this.chatStore = new ChatStore(this.config.chatStore);

    let dispatcher = options.openClawDispatcher;
    if (!dispatcher && this.config.openclawGateway.enabled) {
      const bridge = new OpenClawGatewayBridge(this.config.openclawGateway, {
        chatStore: this.chatStore,
        logger: this.logger,
      });
      dispatcher = (ctx) => bridge.generateReply(ctx);
      this.logger.info(
        `OpenClaw Gateway Bridge aktif -> ${this.config.openclawGateway.url} (agent=${this.config.openclawGateway.agentId})`,
      );
    }

    this.autoReply = new AutoReplyEngine(this.config.autoReply, dispatcher);
  }

  async start(): Promise<void> {
    if (!this.config.enabled) {
      this.logger.info("Account disabled in config; skipping start.");
      return;
    }

    this.isStopping = false;
    fs.mkdirSync(this.config.authDir, { recursive: true });
    await this.connect();
  }

  async stop(): Promise<void> {
    this.isStopping = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.antiSpam.dispose();
    this.chatStore.close();
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // Ignore shutdown errors
      }
      this.sock = null;
    }
    this.isConnected = false;
    this.logger.info("WhatsApp Guard client stopped.");
  }

  getStatus(): {
    accountId: string;
    connected: boolean;
    botPhone: string;
    pausedCount: number;
    antiSpam: ReturnType<AntiSpamEngine["getStats"]>;
  } {
    return {
      accountId: this.accountId,
      connected: this.isConnected,
      botPhone: this.botPhone,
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
    },
  ): Promise<{ ok: boolean; messageId?: string; skippedReason?: string }> {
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
          sentMessageId = result?.key?.id ?? undefined;
          this.handover.registerBotMessage(sentMessageId);

          // Persist bot reply into ChatStore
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

    return { ok: true, messageId: sentMessageId };
  }

  private async connect(): Promise<void> {
    const { state, saveCreds } = await useMultiFileAuthState(this.config.authDir);
    const { version } = await fetchLatestBaileysVersion();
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
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        this.logger.info("Scan QR code berikut menggunakan WhatsApp di HP:");
        qrcode.generate(qr, { small: true });
      }

      if (connection === "open") {
        this.isConnected = true;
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
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output
          ?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        if (this.isStopping) return;

        if (loggedOut) {
          this.logger.error(
            "Sesi WhatsApp logged out. Hapus folder authDir lalu scan QR ulang.",
            { authDir: this.config.authDir },
          );
          return;
        }

        this.reconnectAttempts += 1;
        const backoffMs = Math.min(
          30_000,
          2_000 * 2 ** (this.reconnectAttempts - 1),
        );
        this.logger.warn(
          `Koneksi terputus (code=${statusCode}). Reconnect dalam ${backoffMs}ms...`,
        );
        this.reconnectTimer = setTimeout(() => {
          void this.connect();
        }, backoffMs);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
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
    const text = extractMessageText(msg);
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

    // Save inbound customer/patient message to ChatStore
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
      createdAt: now,
    });

    // 2b. Group filter & @mention tag trigger check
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

    // 2c. Allowlist / Blocklist enforcement (for sender)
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

    // 2d. Handover evaluation:
    // If patient chats again after minStaffSilenceMinutes -> auto-resume bot!
    // If still in active handover window -> stay silent.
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

    // 2e. Anti-spam inbound flood detection
    const flood = this.antiSpam.checkInboundFlood(jid);
    if (!flood.allowed) {
      if (flood.newlyMuted) {
        this.logger.warn(
          `Terdeteksi flood/spam dari ${jid}. Nomor di-mute sementara selama ${this.config.antiSpam.floodMuteMinutes} menit.`,
        );
      }
      return;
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

        const ctx: InboundMessageContext = {
          accountId: this.accountId,
          jid,
          senderPhone,
          pushName,
          text: combinedText,
          isGroup,
          mentionedJids: mentionedJids.length > 0 ? mentionedJids : undefined,
          messageIds,
          timestamp: Date.now(),
        };

        try {
          const reply = await this.autoReply.generateReply(ctx);
          if (!reply) return;

          const quotedMessage =
            isGroup && this.config.group.quoteReply
              ? this.lastInboundMessage.get(jid)
              : undefined;

          const sendResult = await this.sendGuardedText(jid, reply, {
            quotedMessage,
          });
          if (sendResult.ok) {
            this.logger.info(`Auto-reply terkirim ke ${jid}`, {
              messageId: sendResult.messageId,
            });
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

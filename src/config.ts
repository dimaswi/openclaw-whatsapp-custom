import type { PartialAccountConfig, WhatsAppGuardAccountConfig } from "./types.js";

export const DEFAULT_ACCOUNT_CONFIG: WhatsAppGuardAccountConfig = {
  enabled: true,
  authDir: "./data/wa-auth",
  stateFile: "./data/handover-state.json",
  ignoreGroups: false,
  ignoreStatus: true,
  allowSelfChat: false,
  allowFrom: [],
  blockFrom: [],
  group: {
    enabled: true,
    requireMention: true,
    replyOnQuoteBot: true,
    triggerOnMentionPhones: [],
    allowedGroups: [],
    blockedGroups: [],
    quoteReply: true,
  },
  chatStore: {
    enabled: true,
    sqlitePath: "./data/chats.sqlite",
    enableJsonlMirror: false,
    jsonlDir: "./data/chats",
  },
  webUi: {
    enabled: false,
    host: "127.0.0.1",
    port: 3456,
    authToken: "",
    authFilePath: "./data/web-auth.json",
    configFilePath: "./config.local.json",
    workspaceDir: "",
    adminWorkspaceDir: "",
  },
  openclawGateway: {
    enabled: false,
    url: "http://127.0.0.1:18789",
    token: "",
    agentId: "main",
    adminPhones: [],
    adminAgentId: "main",
    model: "openclaw",
    systemPrompt: "",
    historyMessages: 10,
    timeoutMs: 30_000,
  },
  handover: {
    enabled: true,
    pauseDurationMinutes: 60,
    commandPrefix: "/bot",
    botMessageTtlMs: 120_000,
    staffPhones: [],
    notifyPhones: [],
    markUnreadOnEscalate: true,
    resumeOnCustomerMessage: true,
    minStaffSilenceMinutes: 10,
  },
  antiSpam: {
    debounceMs: 3_500,
    minReplyDelayMs: 2_000,
    maxReplyDelayMs: 6_000,
    simulateTyping: true,
    markAsRead: true,
    minReadDelayMs: 800,
    maxReadDelayMs: 2_000,
    maxInboundPerMinute: 10,
    floodMuteMinutes: 15,
    maxRepliesPerContactPerHour: 12,
    minIntervalPerContactMs: 5_000,
    maxGlobalMessagesPerMinute: 18,
    maxGlobalMessagesPerHour: 200,
    duplicateWindowMs: 60_000,
  },
  autoReply: {
    enabled: true,
    useOpenClawAgent: true,
    preferAgentOverRules: true,
    fallbackMessage:
      "Halo! Terima kasih sudah menghubungi kami. Pesan Anda sudah kami terima dan petugas kami akan segera membantu Anda.",
    rules: [
      {
        id: "greeting",
        pattern:
          "^(halo|hai|hi|hello|assalamualaikum|permisi|selamat\\s+(pagi|siang|sore|malam))\\b",
        matchType: "regex",
        reply:
          "Halo {{name}}! Selamat datang. Ada yang bisa kami bantu hari ini?",
      },
      {
        id: "hours",
        pattern: "jam buka|jam operasional|buka jam",
        matchType: "regex",
        reply:
          "Jam operasional kami adalah Senin–Sabtu pukul 08.00–17.00 WIB. Silakan tinggalkan pesan Anda, petugas kami akan segera membalas.",
      },
    ],
  },
};

export function resolveAccountConfig(
  raw?: PartialAccountConfig | null,
): WhatsAppGuardAccountConfig {
  const input = raw ?? {};
  const groupEnabled =
    input.group?.enabled ??
    (input.ignoreGroups !== undefined
      ? !input.ignoreGroups
      : DEFAULT_ACCOUNT_CONFIG.group.enabled);

  return {
    enabled: input.enabled ?? DEFAULT_ACCOUNT_CONFIG.enabled,
    authDir: input.authDir ?? DEFAULT_ACCOUNT_CONFIG.authDir,
    stateFile: input.stateFile ?? DEFAULT_ACCOUNT_CONFIG.stateFile,
    ignoreGroups: input.ignoreGroups ?? !groupEnabled,
    ignoreStatus: input.ignoreStatus ?? DEFAULT_ACCOUNT_CONFIG.ignoreStatus,
    allowSelfChat: input.allowSelfChat ?? DEFAULT_ACCOUNT_CONFIG.allowSelfChat,
    allowFrom: input.allowFrom ?? DEFAULT_ACCOUNT_CONFIG.allowFrom,
    blockFrom: input.blockFrom ?? DEFAULT_ACCOUNT_CONFIG.blockFrom,
    group: {
      ...DEFAULT_ACCOUNT_CONFIG.group,
      ...(input.group ?? {}),
      enabled: groupEnabled,
    },
    chatStore: {
      ...DEFAULT_ACCOUNT_CONFIG.chatStore,
      ...(input.chatStore ?? {}),
    },
    webUi: {
      ...DEFAULT_ACCOUNT_CONFIG.webUi,
      ...(input.webUi ?? {}),
      host:
        input.webUi?.host ||
        process.env.WA_GUARD_WEB_HOST ||
        DEFAULT_ACCOUNT_CONFIG.webUi.host,
      port:
        input.webUi?.port ??
        (process.env.WA_GUARD_WEB_PORT
          ? Number(process.env.WA_GUARD_WEB_PORT)
          : DEFAULT_ACCOUNT_CONFIG.webUi.port),
      authToken:
        input.webUi?.authToken ||
        process.env.WA_GUARD_WEB_TOKEN ||
        DEFAULT_ACCOUNT_CONFIG.webUi.authToken,
      authFilePath:
        input.webUi?.authFilePath ||
        DEFAULT_ACCOUNT_CONFIG.webUi.authFilePath,
      configFilePath:
        input.webUi?.configFilePath ||
        DEFAULT_ACCOUNT_CONFIG.webUi.configFilePath,
      workspaceDir:
        input.webUi?.workspaceDir ||
        process.env.OPENCLAW_WORKSPACE_DIR ||
        DEFAULT_ACCOUNT_CONFIG.webUi.workspaceDir,
      adminWorkspaceDir:
        input.webUi?.adminWorkspaceDir ||
        process.env.OPENCLAW_ADMIN_WORKSPACE_DIR ||
        DEFAULT_ACCOUNT_CONFIG.webUi.adminWorkspaceDir,
    },
    openclawGateway: {
      ...DEFAULT_ACCOUNT_CONFIG.openclawGateway,
      ...(input.openclawGateway ?? {}),
      token:
        input.openclawGateway?.token ||
        process.env.OPENCLAW_GATEWAY_TOKEN ||
        DEFAULT_ACCOUNT_CONFIG.openclawGateway.token,
      url:
        input.openclawGateway?.url ||
        process.env.OPENCLAW_GATEWAY_URL ||
        DEFAULT_ACCOUNT_CONFIG.openclawGateway.url,
    },
    handover: {
      ...DEFAULT_ACCOUNT_CONFIG.handover,
      ...(input.handover ?? {}),
    },
    antiSpam: {
      ...DEFAULT_ACCOUNT_CONFIG.antiSpam,
      ...(input.antiSpam ?? {}),
    },
    autoReply: {
      ...DEFAULT_ACCOUNT_CONFIG.autoReply,
      ...(input.autoReply ?? {}),
      rules: input.autoReply?.rules ?? DEFAULT_ACCOUNT_CONFIG.autoReply.rules,
    },
  };
}

/**
 * Normalizes phone numbers or JIDs into a consistent digits-only string for comparisons.
 */
export function normalizePhone(input: string): string {
  const withoutDomain = input.split("@")[0] ?? input;
  const withoutDevice = withoutDomain.split(":")[0] ?? withoutDomain;
  const digits = withoutDevice.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length >= 9) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Ensures a target phone/JID is a valid WhatsApp JID.
 */
export function toWhatsAppJid(target: string): string {
  if (target.includes("@")) {
    return target;
  }
  const phone = normalizePhone(target);
  return `${phone}@s.whatsapp.net`;
}

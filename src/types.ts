export type MatchType = "contains" | "exact" | "regex";

export interface AutoReplyRule {
  id?: string;
  pattern: string;
  matchType?: MatchType;
  reply: string;
}

export interface HandoverConfig {
  enabled: boolean;
  /** Durasi jeda auto-reply (menit) setelah petugas membalas manual */
  pauseDurationMinutes: number;
  /** Prefix perintah khusus yang diketik petugas di chat, misal "/bot" */
  commandPrefix: string;
  /** Lama penyimpanan ID pesan bot (ms) untuk membedakan pesan bot vs petugas */
  botMessageTtlMs: number;
  /** Daftar nomor WA petugas tambahan (berguna untuk deteksi handover di grup) */
  staffPhones: string[];
  /** Daftar nomor WA petugas yang dikirimi notifikasi saat AI melakukan eskalasi pasien */
  notifyPhones: string[];
  /** Tandai chat pasien sebagai belum dibaca (unread / titik hijau) saat eskalasi ke petugas */
  markUnreadOnEscalate: boolean;
  /**
   * Jika true, saat pasien/pelanggan mengirim chat baru setelah jeda `minStaffSilenceMinutes`
   * sejak balasan terakhir petugas, bot otomatis menyala lagi (dan berhenti lagi jika petugas membalas).
   */
  resumeOnCustomerMessage: boolean;
  /**
   * Jeda minimum (menit) sejak balasan terakhir petugas sebelum chat baru pasien
   * menyalakan bot kembali. Set 0 agar langsung menyala di chat pasien berikutnya.
   */
  minStaffSilenceMinutes: number;
}

export interface GroupConfig {
  /** Aktifkan penanganan chat grup */
  enabled: boolean;
  /** Hanya balas jika nomor bot (atau nomor di triggerOnMentionPhones) di-tag (@mention) */
  requireMention: boolean;
  /** Juga balas jika pesan me-reply pesan bot di grup */
  replyOnQuoteBot: boolean;
  /** Nomor tambahan yang jika di-tag (@mention) akan memicu bot membalas */
  triggerOnMentionPhones: string[];
  /** Daftar JID grup yang diizinkan (kosong = semua grup diizinkan) */
  allowedGroups: string[];
  /** Daftar JID grup yang diblokir */
  blockedGroups: string[];
  /** Quote/reply pesan pengirim saat membalas di grup agar jelas ditujukan ke siapa */
  quoteReply: boolean;
}

export interface ChatStoreConfig {
  /** Aktifkan penyimpanan riwayat chat */
  enabled: boolean;
  /** Path file database SQLite (menggunakan node:sqlite bawaan Node.js) */
  sqlitePath: string;
  /** Opsional: tulis salinan log JSONL per chat di folder jsonlDir */
  enableJsonlMirror: boolean;
  /** Folder untuk log JSONL jika enableJsonlMirror = true */
  jsonlDir: string;
}

export interface WebUiConfig {
  /** Aktifkan dashboard web (konfigurasi, scan QR, monitoring, dan viewer SQLite) */
  enabled: boolean;
  /** Host bind HTTP server (default 127.0.0.1; pakai 0.0.0.0 jika diakses dari VPS/LAN) */
  host: string;
  /** Port HTTP server Web Dashboard (default 3456) */
  port: number;
  /** Token API opsional (tambahan selain login akun, atau lewat env WA_GUARD_WEB_TOKEN) */
  authToken: string;
  /** Path file untuk menyimpan akun login Web UI (default ./data/web-auth.json) */
  authFilePath: string;
  /** Path file JSON untuk menyimpan perubahan konfigurasi dari Web UI */
  configFilePath: string;
  /** Path folder workspace OpenClaw untuk agent CS/utama (SOUL.md, USER.md, dll.) */
  workspaceDir: string;
  /** Path folder workspace OpenClaw khusus untuk agent Admin/main (default ~/.openclaw/workspace) */
  adminWorkspaceDir: string;
}

export interface AntiSpamConfig {
  /** Jeda penggabungan pesan berturut-turut dari pelanggan (ms) */
  debounceMs: number;
  /** Jeda acak minimum sebelum mengirim balasan (ms) */
  minReplyDelayMs: number;
  /** Jeda acak maksimum sebelum mengirim balasan (ms) */
  maxReplyDelayMs: number;
  /** Kirim status "sedang mengetik..." sebelum membalas */
  simulateTyping: boolean;
  /** Tandai pesan terbaca dengan jeda natural */
  markAsRead: boolean;
  /** Jeda minimum sebelum menandai terbaca (ms) */
  minReadDelayMs: number;
  /** Jeda maksimum sebelum menandai terbaca (ms) */
  maxReadDelayMs: number;
  /** Batas pesan masuk per menit dari 1 nomor sebelum dianggap flood/spam */
  maxInboundPerMinute: number;
  /** Lama mute (menit) untuk nomor yang melakukan flood */
  floodMuteMinutes: number;
  /** Batas maksimal balasan bot per jam ke 1 nomor */
  maxRepliesPerContactPerHour: number;
  /** Jarak waktu minimum antar balasan ke nomor yang sama (ms) */
  minIntervalPerContactMs: number;
  /** Batas maksimal pesan keluar global per menit */
  maxGlobalMessagesPerMinute: number;
  /** Batas maksimal pesan keluar global per jam */
  maxGlobalMessagesPerHour: number;
  /** Jendela pencegahan pengiriman teks identik ke nomor yang sama (ms) */
  duplicateWindowMs: number;
}

export interface OpenClawGatewayConfig {
  /** Aktifkan koneksi ke OpenClaw Gateway (di VPS / server / localhost) via HTTP /v1/chat/completions */
  enabled: boolean;
  /** Base URL OpenClaw Gateway, misal "http://127.0.0.1:18789" atau "https://openclaw.domain.com" */
  url: string;
  /** Gateway auth token (bisa juga lewat env OPENCLAW_GATEWAY_TOKEN) */
  token: string;
  /** Target OpenClaw agent ID (dikirim via header x-openclaw-agent-id), default "main" */
  agentId: string;
  /** Nomor WA / LID admin pribadi (khusus DM) yang diarahkan ke adminAgentId */
  adminPhones: string[];
  /** Target OpenClaw agent ID khusus untuk adminPhones (default "main") */
  adminAgentId: string;
  /** Model string untuk OpenClaw, default "openclaw" */
  model: string;
  /** Opsional: system prompt tambahan (misal instruksi CS klinik) */
  systemPrompt: string;
  /** Jumlah pesan riwayat terakhir dari SQLite yang ikut dikirim sebagai konteks AI */
  historyMessages: number;
  /** Timeout request ke VPS OpenClaw dalam ms */
  timeoutMs: number;
}

export interface AutoReplyConfig {
  enabled: boolean;
  /** Gunakan OpenClaw agent bila plugin berjalan di dalam OpenClaw Gateway atau bridge aktif */
  useOpenClawAgent: boolean;
  /**
   * Jika true, saat AI OpenClaw aktif maka pesan langsung diproses AI lebih dulu;
   * keyword rules hanya jadi fallback jika AI gagal/kosong.
   */
  preferAgentOverRules: boolean;
  /** Pesan default jika tidak ada rule cocok & tidak ada respons OpenClaw agent (kosongkan "" untuk tidak membalas) */
  fallbackMessage: string;
  /** Daftar aturan auto-reply berbasis keyword/regex */
  rules: AutoReplyRule[];
}

export interface WhatsAppGuardAccountConfig {
  enabled: boolean;
  authDir: string;
  stateFile: string;
  ignoreGroups: boolean;
  ignoreStatus: boolean;
  /** Jika true, pesan ke nomor sendiri (Note to Self) ikut dibalas bot untuk memudahkan testing dengan 1 HP */
  allowSelfChat: boolean;
  allowFrom: string[];
  blockFrom: string[];
  group: GroupConfig;
  chatStore: ChatStoreConfig;
  webUi: WebUiConfig;
  openclawGateway: OpenClawGatewayConfig;
  handover: HandoverConfig;
  antiSpam: AntiSpamConfig;
  autoReply: AutoReplyConfig;
}

export type PartialAccountConfig = Partial<
  Omit<
    WhatsAppGuardAccountConfig,
    "group" | "chatStore" | "webUi" | "openclawGateway" | "handover" | "antiSpam" | "autoReply"
  >
> & {
  group?: Partial<GroupConfig>;
  chatStore?: Partial<ChatStoreConfig>;
  webUi?: Partial<WebUiConfig>;
  openclawGateway?: Partial<OpenClawGatewayConfig>;
  handover?: Partial<HandoverConfig>;
  antiSpam?: Partial<AntiSpamConfig>;
  autoReply?: Partial<AutoReplyConfig>;
};

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "qr"
  | "connected"
  | "logged_out";

export interface ActivityLogEntry {
  id: number;
  timestamp: number;
  level: "info" | "warn" | "error" | "debug";
  message: string;
  meta?: Record<string, unknown>;
}

export interface PausedChatEntry {
  jid: string;
  pausedAt: number;
  /** null berarti di-pause permanen sampai petugas/operator mengaktifkan kembali */
  resumeAt: number | null;
  /** Penanda eksplisit apakah pause bersifat permanen (independen dari reason) */
  permanent?: boolean;
  reason:
    | "staff_reply"
    | "staff_group_reply"
    | "staff_command"
    | "ai_escalation"
    | "api";
  lastStaffMessage?: string;
  staffPhone?: string;
}

export type ChatDirection = "inbound" | "outbound_bot" | "outbound_staff";

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface GeneratedReply {
  text: string;
  usage?: TokenUsage;
  source?: "agent" | "rule" | "fallback";
}

export interface ChatMessageRecord {
  id?: number;
  accountId: string;
  chatJid: string;
  chatType: "dm" | "group";
  senderJid: string;
  senderPhone: string;
  senderName: string;
  direction: ChatDirection;
  messageId?: string;
  text: string;
  mentionedJids?: string[];
  isHandoverTrigger?: boolean;
  /** True jika pesan lolos verifikasi & boleh masuk ke konteks AI agent */
  agentEligible?: boolean;
  /** Pemakaian token AI (khusus balasan outbound_bot dari OpenClaw Agent) */
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  createdAt: number;
}

export interface ChatHistoryFilter {
  accountId?: string;
  chatJid?: string;
  senderPhone?: string;
  direction?: ChatDirection;
  search?: string;
  since?: number;
  until?: number;
  /** Jika true, hanya kembalikan pesan dengan agent_eligible = 1 */
  agentEligibleOnly?: boolean;
  /** Keyset pagination: fetch rows with id < beforeId (newer -> older) */
  beforeId?: number;
  /** Keyset pagination: fetch rows with id > afterId (older -> newer, returned newest first) */
  afterId?: number;
  limit?: number;
  offset?: number;
}

export interface InboundMessageContext {
  accountId: string;
  jid: string;
  senderPhone: string;
  pushName: string;
  text: string;
  isGroup: boolean;
  /** True jika pengirim DM termasuk dalam openclawGateway.adminPhones */
  isAdmin?: boolean;
  mentionedJids?: string[];
  messageIds: string[];
  timestamp: number;
}

export type ReplyGenerator = (
  ctx: InboundMessageContext,
) => Promise<string | GeneratedReply | null | undefined>;

/**
 * Minimal structural typing for OpenClaw Plugin API so this plugin compiles
 * cleanly standalone and integrates natively when loaded by OpenClaw Gateway.
 */
export interface OpenClawLogger {
  info: (msg: string, meta?: Record<string, unknown>) => void;
  warn: (msg: string, meta?: Record<string, unknown>) => void;
  error: (msg: string, meta?: Record<string, unknown>) => void;
  debug?: (msg: string, meta?: Record<string, unknown>) => void;
}

export interface OpenClawConfig {
  channels?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

export interface OpenClawPluginApi {
  config?: OpenClawConfig;
  logger?: OpenClawLogger;
  runtime?: {
    dispatchInbound?: (payload: Record<string, unknown>) => Promise<unknown>;
    [key: string]: unknown;
  };
  registerChannel: (entry: { plugin: Record<string, unknown> }) => void;
  registerGatewayMethod?: (
    method: string,
    handler: (ctx: { params?: Record<string, unknown> }) => Promise<unknown> | unknown,
  ) => void;
  on?: (
    hookName: string,
    handler: (event: Record<string, unknown>) => Promise<unknown> | unknown,
  ) => void;
}

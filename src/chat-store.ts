import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ActivityLogEntry,
  ChatHistoryFilter,
  ChatMessageRecord,
  ChatStoreConfig,
} from "./types.js";

export interface ChatSummary {
  chatJid: string;
  chatType: "dm" | "group";
  contactName: string;
  contactPhone: string;
  messageCount: number;
  totalTokens: number;
  lastMessageAt: number;
  lastMessageText: string;
  lastSenderName: string;
  lastDirection: string;
}

export interface ChatStoreStats {
  enabled: boolean;
  sqlitePath: string;
  fileSizeBytes: number;
  totalMessages: number;
  totalChats: number;
  dmChats: number;
  groupChats: number;
  totalTokens: number;
  byDirection: {
    inbound: number;
    outbound_bot: number;
    outbound_staff: number;
  };
  tables: Array<{ name: string; rowCount: number }>;
}

interface RawMessageRow {
  id: number;
  account_id: string;
  chat_jid: string;
  chat_type: "dm" | "group";
  sender_jid: string;
  sender_phone: string;
  sender_name: string;
  direction: ChatMessageRecord["direction"];
  message_id: string | null;
  text: string;
  mentioned_jids: string | null;
  is_handover_trigger: number;
  agent_eligible: number;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  created_at: number;
}

const MAX_STORED_TEXT_CHARS = 8_000;
const MAX_STORED_MESSAGES_PER_ACCOUNT = 100_000;
const MAX_STORED_LOGS_PER_ACCOUNT = 20_000;

function sanitizeFilename(jid: string): string {
  return jid.replace(/[^a-zA-Z0-9._-]/g, "_");
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR, including
 * after leading whitespace/control chars) before applying RFC-4180 CSV quoting.
 */
export function csvEscape(val: unknown): string {
  let str = val === null || val === undefined ? "" : String(val);
  if (/^[\s\x00-\x1f]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class ChatStore {
  private readonly config: ChatStoreConfig;
  private readonly defaultAccountId?: string;
  private db: DatabaseSync | null = null;
  private writesSincePrune = 0;
  private logWritesSincePrune = 0;

  constructor(config: ChatStoreConfig, defaultAccountId?: string) {
    this.config = config;
    this.defaultAccountId = defaultAccountId;
    if (this.config.enabled) {
      this.initDatabase();
    }
  }

  private initDatabase(): void {
    const dbPath = this.config.sqlitePath;
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id TEXT NOT NULL,
        chat_jid TEXT NOT NULL,
        chat_type TEXT NOT NULL,
        sender_jid TEXT NOT NULL,
        sender_phone TEXT NOT NULL,
        sender_name TEXT NOT NULL DEFAULT '',
        direction TEXT NOT NULL,
        message_id TEXT,
        text TEXT NOT NULL,
        mentioned_jids TEXT,
        is_handover_trigger INTEGER NOT NULL DEFAULT 0,
        agent_eligible INTEGER NOT NULL DEFAULT 1,
        prompt_tokens INTEGER,
        completion_tokens INTEGER,
        total_tokens INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_account_jid_id
        ON chat_messages (account_id, chat_jid, id DESC);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_account_id
        ON chat_messages (account_id, id DESC);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_jid_time
        ON chat_messages (chat_jid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_phone_time
        ON chat_messages (sender_phone, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_direction_id
        ON chat_messages (direction, id DESC);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_created_id
        ON chat_messages (created_at DESC, id DESC);
      CREATE TABLE IF NOT EXISTS activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id TEXT NOT NULL,
        level TEXT NOT NULL,
        message TEXT NOT NULL,
        meta TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_activity_logs_account_id
        ON activity_logs (account_id, id DESC);
      CREATE INDEX IF NOT EXISTS idx_activity_logs_level_id
        ON activity_logs (account_id, level, id DESC);
    `);

    // Migrate pre-existing SQLite databases that lack newer columns
    const cols = this.db
      .prepare("PRAGMA table_info(chat_messages)")
      .all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has("agent_eligible")) {
      this.db.exec(
        "ALTER TABLE chat_messages ADD COLUMN agent_eligible INTEGER NOT NULL DEFAULT 1",
      );
    }
    if (!colNames.has("prompt_tokens")) {
      this.db.exec("ALTER TABLE chat_messages ADD COLUMN prompt_tokens INTEGER");
    }
    if (!colNames.has("completion_tokens")) {
      this.db.exec(
        "ALTER TABLE chat_messages ADD COLUMN completion_tokens INTEGER",
      );
    }
    if (!colNames.has("total_tokens")) {
      this.db.exec("ALTER TABLE chat_messages ADD COLUMN total_tokens INTEGER");
    }

    if (this.config.enableJsonlMirror) {
      fs.mkdirSync(this.config.jsonlDir, { recursive: true });
    }
  }

  saveMessage(record: ChatMessageRecord): number | null {
    if (!this.config.enabled || !this.db) return null;

    const accountId = record.accountId || this.defaultAccountId || "default";
    const boundedText =
      record.text.length > MAX_STORED_TEXT_CHARS
        ? record.text.slice(0, MAX_STORED_TEXT_CHARS)
        : record.text;
    const boundedSenderName = (record.senderName ?? "").slice(0, 128);
    const agentEligible = record.agentEligible === false ? 0 : 1;

    const stmt = this.db.prepare(`
      INSERT INTO chat_messages (
        account_id,
        chat_jid,
        chat_type,
        sender_jid,
        sender_phone,
        sender_name,
        direction,
        message_id,
        text,
        mentioned_jids,
        is_handover_trigger,
        agent_eligible,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      accountId,
      record.chatJid,
      record.chatType,
      record.senderJid,
      record.senderPhone,
      boundedSenderName,
      record.direction,
      record.messageId ?? null,
      boundedText,
      record.mentionedJids ? JSON.stringify(record.mentionedJids) : null,
      record.isHandoverTrigger ? 1 : 0,
      agentEligible,
      typeof record.promptTokens === "number" ? record.promptTokens : null,
      typeof record.completionTokens === "number" ? record.completionTokens : null,
      typeof record.totalTokens === "number" ? record.totalTokens : null,
      record.createdAt,
    );

    const insertedId = Number(result.lastInsertRowid);

    // Periodically enforce per-account row retention budget
    this.writesSincePrune += 1;
    if (this.writesSincePrune >= 250) {
      this.writesSincePrune = 0;
      this.pruneOldMessages(accountId);
    }

    if (this.config.enableJsonlMirror) {
      this.appendJsonl({
        ...record,
        accountId,
        senderName: boundedSenderName,
        text: boundedText,
        agentEligible: agentEligible === 1,
        id: insertedId,
      });
    }

    return insertedId;
  }

  saveActivityLog(entry: {
    accountId?: string;
    level: ActivityLogEntry["level"];
    message: string;
    meta?: Record<string, unknown>;
    timestamp?: number;
  }): number | null {
    if (!this.config.enabled || !this.db) return null;

    const accountId = entry.accountId || this.defaultAccountId || "default";
    const boundedMsg =
      entry.message.length > 2_000
        ? entry.message.slice(0, 2_000)
        : entry.message;
    let metaJson: string | null = null;
    if (entry.meta !== undefined) {
      try {
        const raw = JSON.stringify(entry.meta);
        metaJson = raw.length > 4_000 ? raw.slice(0, 4_000) : raw;
      } catch {
        metaJson = null;
      }
    }

    const result = this.db
      .prepare(
        `INSERT INTO activity_logs (account_id, level, message, meta, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        accountId,
        entry.level,
        boundedMsg,
        metaJson,
        entry.timestamp ?? Date.now(),
      );

    this.logWritesSincePrune += 1;
    if (this.logWritesSincePrune >= 250) {
      this.logWritesSincePrune = 0;
      try {
        this.db
          .prepare(
            `DELETE FROM activity_logs
             WHERE account_id = ?
               AND id NOT IN (
                 SELECT id FROM activity_logs
                 WHERE account_id = ?
                 ORDER BY id DESC
                 LIMIT ?
               )`,
          )
          .run(accountId, accountId, MAX_STORED_LOGS_PER_ACCOUNT);
      } catch {
        // Best-effort log pruning
      }
    }

    return Number(result.lastInsertRowid);
  }

  getActivityLogs(filter?: {
    accountId?: string;
    level?: string;
    search?: string;
    beforeId?: number;
    limit?: number;
  }): ActivityLogEntry[] {
    if (!this.config.enabled || !this.db) return [];

    const clauses: string[] = [];
    const params: Array<string | number> = [];
    const effectiveAccountId = filter?.accountId ?? this.defaultAccountId;
    if (effectiveAccountId) {
      clauses.push("account_id = ?");
      params.push(effectiveAccountId);
    }
    if (filter?.level) {
      clauses.push("level = ?");
      params.push(filter.level);
    }
    if (filter?.search) {
      clauses.push("(message LIKE ? OR meta LIKE ?)");
      params.push(`%${filter.search}%`, `%${filter.search}%`);
    }
    if (typeof filter?.beforeId === "number") {
      clauses.push("id < ?");
      params.push(filter.beforeId);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const safeLimit = Math.min(Math.max(filter?.limit ?? 100, 1), 500);
    const rows = this.db
      .prepare(
        `SELECT id, level, message, meta, created_at
         FROM activity_logs
         ${where}
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(...params, safeLimit) as Array<{
      id: number;
      level: ActivityLogEntry["level"];
      message: string;
      meta: string | null;
      created_at: number;
    }>;

    return rows.map((r) => {
      let parsedMeta: Record<string, unknown> | undefined;
      if (r.meta) {
        try {
          parsedMeta = JSON.parse(r.meta) as Record<string, unknown>;
        } catch {
          parsedMeta = undefined;
        }
      }
      return {
        id: r.id,
        timestamp: r.created_at,
        level: r.level,
        message: r.message,
        meta: parsedMeta,
      };
    });
  }

  private pruneOldMessages(accountId: string): void {
    if (!this.db) return;
    try {
      this.db
        .prepare(
          `
          DELETE FROM chat_messages
          WHERE account_id = ?
            AND id NOT IN (
              SELECT id FROM chat_messages
              WHERE account_id = ?
              ORDER BY id DESC
              LIMIT ?
            )
        `,
        )
        .run(accountId, accountId, MAX_STORED_MESSAGES_PER_ACCOUNT);
    } catch {
      // Best-effort retention cleanup
    }
  }

  private buildWhereClause(filter: ChatHistoryFilter): {
    clauses: string[];
    params: Array<string | number>;
  } {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    const effectiveAccountId = filter.accountId ?? this.defaultAccountId;
    if (effectiveAccountId) {
      clauses.push("account_id = ?");
      params.push(effectiveAccountId);
    }
    if (filter.chatJid) {
      clauses.push("chat_jid = ?");
      params.push(filter.chatJid);
    }
    if (filter.senderPhone) {
      clauses.push("sender_phone LIKE ?");
      params.push(`%${filter.senderPhone}%`);
    }
    if (filter.direction) {
      clauses.push("direction = ?");
      params.push(filter.direction);
    }
    if (filter.agentEligibleOnly) {
      clauses.push("agent_eligible = 1");
    }
    if (filter.search) {
      clauses.push("text LIKE ?");
      params.push(`%${filter.search}%`);
    }
    if (typeof filter.since === "number") {
      clauses.push("created_at >= ?");
      params.push(filter.since);
    }
    if (typeof filter.until === "number") {
      clauses.push("created_at <= ?");
      params.push(filter.until);
    }
    return { clauses, params };
  }

  private mapRow(row: RawMessageRow): ChatMessageRecord {
    return {
      id: row.id,
      accountId: row.account_id,
      chatJid: row.chat_jid,
      chatType: row.chat_type,
      senderJid: row.sender_jid,
      senderPhone: row.sender_phone,
      senderName: row.sender_name,
      direction: row.direction,
      messageId: row.message_id ?? undefined,
      text: row.text,
      mentionedJids: row.mentioned_jids
        ? (JSON.parse(row.mentioned_jids) as string[])
        : undefined,
      isHandoverTrigger: row.is_handover_trigger === 1,
      agentEligible: row.agent_eligible !== 0,
      promptTokens: row.prompt_tokens ?? undefined,
      completionTokens: row.completion_tokens ?? undefined,
      totalTokens: row.total_tokens ?? undefined,
      createdAt: row.created_at,
    };
  }

  getHistory(filter: ChatHistoryFilter = {}): ChatMessageRecord[] {
    if (!this.config.enabled || !this.db) return [];

    const { clauses, params } = this.buildWhereClause(filter);
    const limit = Math.min(Math.max(filter.limit ?? 100, 1), 1000);

    if (typeof filter.beforeId === "number") {
      clauses.push("id < ?");
      params.push(filter.beforeId);
      const where = `WHERE ${clauses.join(" AND ")}`;
      const rows = this.db
        .prepare(`SELECT * FROM chat_messages ${where} ORDER BY id DESC LIMIT ?`)
        .all(...params, limit) as unknown as RawMessageRow[];
      return rows.map((r) => this.mapRow(r));
    }

    if (typeof filter.afterId === "number") {
      clauses.push("id > ?");
      params.push(filter.afterId);
      const where = `WHERE ${clauses.join(" AND ")}`;
      const rows = this.db
        .prepare(`SELECT * FROM chat_messages ${where} ORDER BY id ASC LIMIT ?`)
        .all(...params, limit) as unknown as RawMessageRow[];
      return rows.reverse().map((r) => this.mapRow(r));
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = Math.max(filter.offset ?? 0, 0);

    const sql = `
      SELECT *
      FROM chat_messages
      ${where}
      ORDER BY id DESC
      LIMIT ? OFFSET ?
    `;

    const rows = this.db
      .prepare(sql)
      .all(...params, limit, offset) as unknown as RawMessageRow[];

    return rows.map((r) => this.mapRow(r));
  }

  /**
   * Keyset-paginated query that stays O(log N) even at 100k+ rows by avoiding OFFSET scans.
   */
  getHistoryPage(filter: ChatHistoryFilter = {}): {
    messages: ChatMessageRecord[];
    hasNext: boolean;
    hasPrev: boolean;
    nextCursor: number | null;
    prevCursor: number | null;
    queryMs: number;
  } {
    const t0 = performance.now();
    if (!this.config.enabled || !this.db) {
      return {
        messages: [],
        hasNext: false,
        hasPrev: false,
        nextCursor: null,
        prevCursor: null,
        queryMs: 0,
      };
    }

    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const { clauses, params } = this.buildWhereClause(filter);

    let rows: RawMessageRow[] = [];
    let hasNext = false;
    let hasPrev = false;

    if (typeof filter.beforeId === "number") {
      clauses.push("id < ?");
      params.push(filter.beforeId);
      const where = `WHERE ${clauses.join(" AND ")}`;
      const fetched = this.db
        .prepare(`SELECT * FROM chat_messages ${where} ORDER BY id DESC LIMIT ?`)
        .all(...params, limit + 1) as unknown as RawMessageRow[];
      hasNext = fetched.length > limit;
      rows = hasNext ? fetched.slice(0, limit) : fetched;
      hasPrev = true;
    } else if (typeof filter.afterId === "number") {
      clauses.push("id > ?");
      params.push(filter.afterId);
      const where = `WHERE ${clauses.join(" AND ")}`;
      const fetched = this.db
        .prepare(`SELECT * FROM chat_messages ${where} ORDER BY id ASC LIMIT ?`)
        .all(...params, limit + 1) as unknown as RawMessageRow[];
      hasPrev = fetched.length > limit;
      const sliced = hasPrev ? fetched.slice(0, limit) : fetched;
      rows = sliced.reverse();
      hasNext = true;
    } else {
      const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const offset = Math.max(filter.offset ?? 0, 0);
      const fetched = this.db
        .prepare(
          `SELECT * FROM chat_messages ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
        )
        .all(...params, limit + 1, offset) as unknown as RawMessageRow[];
      hasNext = fetched.length > limit;
      rows = hasNext ? fetched.slice(0, limit) : fetched;
      hasPrev = offset > 0;
    }

    const messages = rows.map((r) => this.mapRow(r));
    const firstId = messages[0]?.id ?? null;
    const lastId = messages[messages.length - 1]?.id ?? null;
    const queryMs = Math.round((performance.now() - t0) * 100) / 100;

    return {
      messages,
      hasNext,
      hasPrev,
      nextCursor: hasNext ? lastId : null,
      prevCursor: hasPrev ? firstId : null,
      queryMs,
    };
  }

  listChats(limit = 50, accountId?: string): ChatSummary[] {
    if (!this.config.enabled || !this.db) return [];

    const safeLimit = Math.min(Math.max(limit, 1), 500);
    const effectiveAccountId = accountId ?? this.defaultAccountId;
    const accountClause = effectiveAccountId ? "WHERE account_id = ?" : "";
    const params: Array<string | number> = effectiveAccountId
      ? [effectiveAccountId, safeLimit]
      : [safeLimit];

    const sql = `
      SELECT
        m.chat_jid,
        m.chat_type,
        stats.message_count,
        stats.total_tokens,
        m.created_at AS last_message_at,
        m.text AS last_message_text,
        m.sender_name AS last_sender_name,
        m.direction AS last_direction,
        COALESCE(
          (
            SELECT ib.sender_name
            FROM chat_messages ib
            WHERE ib.account_id = m.account_id
              AND ib.chat_jid = m.chat_jid
              AND ib.direction = 'inbound'
              AND TRIM(ib.sender_name) != ''
            ORDER BY ib.id DESC
            LIMIT 1
          ),
          ''
        ) AS contact_name,
        COALESCE(
          (
            SELECT ib.sender_phone
            FROM chat_messages ib
            WHERE ib.account_id = m.account_id
              AND ib.chat_jid = m.chat_jid
              AND ib.direction = 'inbound'
              AND TRIM(ib.sender_phone) != ''
            ORDER BY ib.id DESC
            LIMIT 1
          ),
          ''
        ) AS contact_phone
      FROM (
        SELECT account_id, chat_jid, MAX(id) AS max_id, COUNT(*) AS message_count, COALESCE(SUM(total_tokens), 0) AS total_tokens
        FROM chat_messages
        ${accountClause}
        GROUP BY account_id, chat_jid
      ) stats
      JOIN chat_messages m ON m.id = stats.max_id
      ORDER BY m.created_at DESC
      LIMIT ?
    `;

    const rows = this.db.prepare(sql).all(...params) as Array<{
      chat_jid: string;
      chat_type: "dm" | "group";
      message_count: number;
      total_tokens: number;
      last_message_at: number;
      last_message_text: string;
      last_sender_name: string;
      last_direction: string;
      contact_name: string;
      contact_phone: string;
    }>;

    return rows.map((r) => ({
      chatJid: r.chat_jid,
      chatType: r.chat_type,
      contactName: r.contact_name,
      contactPhone: r.contact_phone || r.chat_jid.split("@")[0] || "",
      messageCount: r.message_count,
      totalTokens: Number(r.total_tokens ?? 0),
      lastMessageAt: r.last_message_at,
      lastMessageText: r.last_message_text,
      lastSenderName: r.last_sender_name,
      lastDirection: r.last_direction,
    }));
  }

  exportCsv(filter: ChatHistoryFilter = {}): string {
    const records = this.getHistory({ ...filter, limit: filter.limit ?? 1000 });
    const header = [
      "id",
      "createdAt",
      "chatJid",
      "chatType",
      "direction",
      "senderPhone",
      "senderName",
      "text",
      "isHandoverTrigger",
      "promptTokens",
      "completionTokens",
      "totalTokens",
    ].join(",");

    const lines = records.map((r) =>
      [
        r.id,
        new Date(r.createdAt).toISOString(),
        r.chatJid,
        r.chatType,
        r.direction,
        r.senderPhone,
        r.senderName,
        r.text,
        r.isHandoverTrigger ? "true" : "false",
        r.promptTokens ?? "",
        r.completionTokens ?? "",
        r.totalTokens ?? "",
      ]
        .map(csvEscape)
        .join(","),
    );

    return [header, ...lines].join("\n");
  }

  countHistory(filter: ChatHistoryFilter = {}): number {
    if (!this.config.enabled || !this.db) return 0;

    const { clauses, params } = this.buildWhereClause(filter);
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM chat_messages ${where}`)
      .get(...params) as { cnt?: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  getStats(accountId?: string): ChatStoreStats {
    const empty: ChatStoreStats = {
      enabled: this.config.enabled,
      sqlitePath: this.config.sqlitePath,
      fileSizeBytes: 0,
      totalMessages: 0,
      totalChats: 0,
      dmChats: 0,
      groupChats: 0,
      totalTokens: 0,
      byDirection: {
        inbound: 0,
        outbound_bot: 0,
        outbound_staff: 0,
      },
      tables: [],
    };
    if (!this.config.enabled || !this.db) return empty;

    const effectiveAccountId = accountId ?? this.defaultAccountId;
    const whereClause = effectiveAccountId ? "WHERE account_id = ?" : "";
    const whereParams: Array<string> = effectiveAccountId
      ? [effectiveAccountId]
      : [];

    let fileSizeBytes = 0;
    if (
      this.config.sqlitePath !== ":memory:" &&
      fs.existsSync(this.config.sqlitePath)
    ) {
      try {
        fileSizeBytes = fs.statSync(this.config.sqlitePath).size;
      } catch {
        fileSizeBytes = 0;
      }
    }

    const totalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(total_tokens), 0) AS tok FROM chat_messages ${whereClause}`,
      )
      .get(...whereParams) as { cnt?: number; tok?: number } | undefined;
    const totalMessages = Number(totalRow?.cnt ?? 0);
    const totalTokens = Number(totalRow?.tok ?? 0);

    const chatRows = this.db
      .prepare(
        `SELECT chat_type, COUNT(DISTINCT chat_jid) AS cnt FROM chat_messages ${whereClause} GROUP BY chat_type`,
      )
      .all(...whereParams) as Array<{ chat_type: string; cnt: number }>;
    let dmChats = 0;
    let groupChats = 0;
    for (const r of chatRows) {
      if (r.chat_type === "group") groupChats = Number(r.cnt ?? 0);
      else dmChats += Number(r.cnt ?? 0);
    }

    const dirRows = this.db
      .prepare(
        `SELECT direction, COUNT(*) AS cnt FROM chat_messages ${whereClause} GROUP BY direction`,
      )
      .all(...whereParams) as Array<{ direction: string; cnt: number }>;
    const byDirection = {
      inbound: 0,
      outbound_bot: 0,
      outbound_staff: 0,
    };
    for (const r of dirRows) {
      if (r.direction === "inbound") byDirection.inbound = Number(r.cnt ?? 0);
      if (r.direction === "outbound_bot")
        byDirection.outbound_bot = Number(r.cnt ?? 0);
      if (r.direction === "outbound_staff")
        byDirection.outbound_staff = Number(r.cnt ?? 0);
    }

    const tableRows = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>;
    const tables = tableRows.map((t) => {
      const safeName = t.name.replace(/"/g, '""');
      const cntRow = this.db!
        .prepare(`SELECT COUNT(*) AS cnt FROM "${safeName}"`)
        .get() as { cnt?: number } | undefined;
      return { name: t.name, rowCount: Number(cntRow?.cnt ?? 0) };
    });

    return {
      enabled: true,
      sqlitePath: this.config.sqlitePath,
      fileSizeBytes,
      totalMessages,
      totalChats: dmChats + groupChats,
      dmChats,
      groupChats,
      totalTokens,
      byDirection,
      tables,
    };
  }

  /**
   * Executes a strictly predefined, parameterized inspection preset scoped to
   * the active account (no arbitrary SQL execution on the gateway thread).
   */
  runInspectionPreset(
    preset:
      | "recent_messages"
      | "top_chats"
      | "handover_triggers"
      | "direction_summary"
      | "recent_logs"
      | "error_logs",
    accountId?: string,
    limit = 50,
  ): { columns: string[]; rows: Record<string, unknown>[]; truncated: boolean } {
    if (!this.config.enabled || !this.db) {
      throw new Error("ChatStore SQLite is disabled or not initialized.");
    }

    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const effectiveAccountId = accountId ?? this.defaultAccountId ?? "default";
    let rows: Array<Record<string, unknown>> = [];

    switch (preset) {
      case "recent_messages":
        rows = this.db
          .prepare(
            `SELECT id, datetime(created_at/1000, 'unixepoch', 'localtime') AS waktu, chat_jid, direction, sender_name, substr(text, 1, 160) AS text
             FROM chat_messages
             WHERE account_id = ?
             ORDER BY id DESC
             LIMIT ?`,
          )
          .all(effectiveAccountId, safeLimit) as Array<Record<string, unknown>>;
        break;
      case "top_chats":
        rows = this.db
          .prepare(
            `SELECT chat_jid, chat_type, COUNT(*) AS total_pesan, datetime(MAX(created_at)/1000, 'unixepoch', 'localtime') AS terakhir
             FROM chat_messages
             WHERE account_id = ?
             GROUP BY chat_jid, chat_type
             ORDER BY total_pesan DESC
             LIMIT ?`,
          )
          .all(effectiveAccountId, safeLimit) as Array<Record<string, unknown>>;
        break;
      case "handover_triggers":
        rows = this.db
          .prepare(
            `SELECT id, datetime(created_at/1000, 'unixepoch', 'localtime') AS waktu, chat_jid, sender_name, substr(text, 1, 160) AS text
             FROM chat_messages
             WHERE account_id = ? AND is_handover_trigger = 1
             ORDER BY id DESC
             LIMIT ?`,
          )
          .all(effectiveAccountId, safeLimit) as Array<Record<string, unknown>>;
        break;
      case "direction_summary":
        rows = this.db
          .prepare(
            `SELECT direction, COUNT(*) AS jumlah
             FROM chat_messages
             WHERE account_id = ?
             GROUP BY direction
             ORDER BY jumlah DESC`,
          )
          .all(effectiveAccountId) as Array<Record<string, unknown>>;
        break;
      case "recent_logs":
        rows = this.db
          .prepare(
            `SELECT id, datetime(created_at/1000, 'unixepoch', 'localtime') AS waktu, level, substr(message, 1, 200) AS message, substr(COALESCE(meta, ''), 1, 160) AS meta
             FROM activity_logs
             WHERE account_id = ?
             ORDER BY id DESC
             LIMIT ?`,
          )
          .all(effectiveAccountId, safeLimit) as Array<Record<string, unknown>>;
        break;
      case "error_logs":
        rows = this.db
          .prepare(
            `SELECT id, datetime(created_at/1000, 'unixepoch', 'localtime') AS waktu, level, substr(message, 1, 200) AS message, substr(COALESCE(meta, ''), 1, 160) AS meta
             FROM activity_logs
             WHERE account_id = ? AND level IN ('warn', 'error')
             ORDER BY id DESC
             LIMIT ?`,
          )
          .all(effectiveAccountId, safeLimit) as Array<Record<string, unknown>>;
        break;
      default:
        throw new Error(
          "Preset tidak dikenali. Gunakan: recent_messages, top_chats, handover_triggers, direction_summary, recent_logs, atau error_logs.",
        );
    }

    const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
    return { columns, rows, truncated: false };
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  private appendJsonl(record: ChatMessageRecord): void {
    try {
      fs.mkdirSync(this.config.jsonlDir, { recursive: true });
      const filePath = path.join(
        this.config.jsonlDir,
        `${sanitizeFilename(record.chatJid)}.jsonl`,
      );
      fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`, "utf-8");
    } catch {
      // Best-effort JSONL mirror
    }
  }
}

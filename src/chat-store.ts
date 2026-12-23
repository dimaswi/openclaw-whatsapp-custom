import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ChatHistoryFilter,
  ChatMessageRecord,
  ChatStoreConfig,
} from "./types.js";

export interface ChatSummary {
  chatJid: string;
  chatType: "dm" | "group";
  messageCount: number;
  lastMessageAt: number;
  lastMessageText: string;
  lastSenderName: string;
  lastDirection: string;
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
  created_at: number;
}

function sanitizeFilename(jid: string): string {
  return jid.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function csvEscape(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class ChatStore {
  private readonly config: ChatStoreConfig;
  private db: DatabaseSync | null = null;

  constructor(config: ChatStoreConfig) {
    this.config = config;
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
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_jid_time
        ON chat_messages (chat_jid, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_phone_time
        ON chat_messages (sender_phone, created_at DESC);
    `);

    if (this.config.enableJsonlMirror) {
      fs.mkdirSync(this.config.jsonlDir, { recursive: true });
    }
  }

  saveMessage(record: ChatMessageRecord): number | null {
    if (!this.config.enabled || !this.db) return null;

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
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      record.accountId,
      record.chatJid,
      record.chatType,
      record.senderJid,
      record.senderPhone,
      record.senderName ?? "",
      record.direction,
      record.messageId ?? null,
      record.text,
      record.mentionedJids ? JSON.stringify(record.mentionedJids) : null,
      record.isHandoverTrigger ? 1 : 0,
      record.createdAt,
    );

    const insertedId = Number(result.lastInsertRowid);

    if (this.config.enableJsonlMirror) {
      this.appendJsonl({ ...record, id: insertedId });
    }

    return insertedId;
  }

  getHistory(filter: ChatHistoryFilter = {}): ChatMessageRecord[] {
    if (!this.config.enabled || !this.db) return [];

    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filter.accountId) {
      clauses.push("account_id = ?");
      params.push(filter.accountId);
    }
    if (filter.chatJid) {
      clauses.push("chat_jid = ?");
      params.push(filter.chatJid);
    }
    if (filter.senderPhone) {
      clauses.push("sender_phone = ?");
      params.push(filter.senderPhone);
    }
    if (filter.direction) {
      clauses.push("direction = ?");
      params.push(filter.direction);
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

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(filter.limit ?? 100, 1), 1000);
    const offset = Math.max(filter.offset ?? 0, 0);

    const sql = `
      SELECT *
      FROM chat_messages
      ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?
    `;

    const rows = this.db
      .prepare(sql)
      .all(...params, limit, offset) as unknown as RawMessageRow[];

    return rows.map((row) => ({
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
      createdAt: row.created_at,
    }));
  }

  listChats(limit = 50): ChatSummary[] {
    if (!this.config.enabled || !this.db) return [];

    const safeLimit = Math.min(Math.max(limit, 1), 500);
    const sql = `
      SELECT
        m.chat_jid,
        m.chat_type,
        stats.message_count,
        m.created_at AS last_message_at,
        m.text AS last_message_text,
        m.sender_name AS last_sender_name,
        m.direction AS last_direction
      FROM (
        SELECT chat_jid, MAX(id) AS max_id, COUNT(*) AS message_count
        FROM chat_messages
        GROUP BY chat_jid
      ) stats
      JOIN chat_messages m ON m.id = stats.max_id
      ORDER BY m.created_at DESC
      LIMIT ?
    `;

    const rows = this.db.prepare(sql).all(safeLimit) as Array<{
      chat_jid: string;
      chat_type: "dm" | "group";
      message_count: number;
      last_message_at: number;
      last_message_text: string;
      last_sender_name: string;
      last_direction: string;
    }>;

    return rows.map((r) => ({
      chatJid: r.chat_jid,
      chatType: r.chat_type,
      messageCount: r.message_count,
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
      ]
        .map(csvEscape)
        .join(","),
    );

    return [header, ...lines].join("\n");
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

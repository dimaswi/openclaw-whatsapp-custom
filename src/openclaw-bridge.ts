import type { ChatStore } from "./chat-store.js";
import { normalizePhone } from "./config.js";
import type {
  GeneratedReply,
  InboundMessageContext,
  OpenClawGatewayConfig,
  OpenClawLogger,
  TokenUsage,
} from "./types.js";

interface ChatCompletionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    message?: string;
  };
}

export class OpenClawGatewayBridge {
  private readonly config: OpenClawGatewayConfig;
  private readonly chatStore?: ChatStore;
  private readonly logger?: OpenClawLogger;
  private readonly fetchFn: typeof fetch;
  private readonly blockedPhones: Set<string>;
  private readonly allowedPhones: Set<string>;
  private readonly adminPhones: Set<string>;

  constructor(
    config: OpenClawGatewayConfig,
    options?: {
      chatStore?: ChatStore;
      logger?: OpenClawLogger;
      fetchFn?: typeof fetch;
      blockFrom?: string[];
      allowFrom?: string[];
    },
  ) {
    this.config = config;
    this.chatStore = options?.chatStore;
    this.logger = options?.logger;
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
    this.blockedPhones = new Set(
      (options?.blockFrom ?? []).map((p) => normalizePhone(p)).filter(Boolean),
    );
    this.allowedPhones = new Set(
      (options?.allowFrom ?? []).map((p) => normalizePhone(p)).filter(Boolean),
    );
    this.adminPhones = new Set(
      (config.adminPhones ?? []).map((p) => normalizePhone(p)).filter(Boolean),
    );
  }

  isAdminContext(ctx: Pick<InboundMessageContext, "isGroup" | "senderPhone" | "jid">): boolean {
    if (ctx.isGroup || this.adminPhones.size === 0) return false;
    const normSender = normalizePhone(ctx.senderPhone || "");
    const normJid = normalizePhone(ctx.jid || "");
    return (
      (normSender !== "" && this.adminPhones.has(normSender)) ||
      (normJid !== "" && this.adminPhones.has(normJid))
    );
  }

  async generateReplyDetailed(
    ctx: InboundMessageContext,
  ): Promise<GeneratedReply | null> {
    if (!this.config.enabled) return null;

    const baseUrl = this.config.url.replace(/\/+$/, "");
    const endpoint = baseUrl.endsWith("/v1/chat/completions")
      ? baseUrl
      : `${baseUrl}/v1/chat/completions`;

    const messages = this.buildMessages(ctx);

    const isAdmin = this.isAdminContext(ctx);
    const targetAgentId = isAdmin
      ? this.config.adminAgentId || "main"
      : this.config.agentId;
    const sessionUser = isAdmin ? `${ctx.jid}:admin` : ctx.jid;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.token) {
      headers["Authorization"] = `Bearer ${this.config.token}`;
    }
    if (targetAgentId) {
      headers["x-openclaw-agent-id"] = targetAgentId;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await this.fetchFn(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: this.config.model || "openclaw",
          user: sessionUser,
          messages,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        this.logger?.error("OpenClaw Gateway HTTP error", {
          status: response.status,
          endpoint,
          body: bodyText.slice(0, 300),
        });
        return null;
      }

      const data = (await response.json()) as ChatCompletionResponse;
      const reply = data.choices?.[0]?.message?.content?.trim();
      if (!reply) {
        this.logger?.warn("OpenClaw Gateway mengembalikan respons kosong", {
          endpoint,
          hasChoices: Boolean(data.choices?.length),
        });
        return null;
      }

      let usage: TokenUsage | undefined;
      if (data.usage && typeof data.usage === "object") {
        const promptTokens = Number(data.usage.prompt_tokens ?? 0) || 0;
        const completionTokens = Number(data.usage.completion_tokens ?? 0) || 0;
        const totalTokens =
          Number(data.usage.total_tokens ?? promptTokens + completionTokens) ||
          promptTokens + completionTokens;
        if (totalTokens > 0 || promptTokens > 0 || completionTokens > 0) {
          usage = { promptTokens, completionTokens, totalTokens };
        }
      }

      return { text: reply, usage, source: "agent" };
    } catch (err) {
      this.logger?.error("Gagal menghubungi OpenClaw Gateway di VPS", {
        endpoint,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  async generateReply(ctx: InboundMessageContext): Promise<string | null> {
    const res = await this.generateReplyDetailed(ctx);
    return res ? res.text : null;
  }

  private buildMessages(ctx: InboundMessageContext): ChatCompletionMessage[] {
    const messages: ChatCompletionMessage[] = [];

    if (this.config.systemPrompt && this.config.systemPrompt.trim()) {
      messages.push({
        role: "system",
        content: this.config.systemPrompt.trim(),
      });
    }

    // Load recent eligible, account-scoped conversation history from SQLite ChatStore (oldest -> newest)
    if (this.chatStore && this.config.historyMessages > 0) {
      const recent = this.chatStore
        .getHistory({
          accountId: ctx.accountId,
          chatJid: ctx.jid,
          agentEligibleOnly: true,
          limit: this.config.historyMessages + 2,
        })
        .reverse();

      for (const rec of recent) {
        // Avoid duplicating the exact message(s) already in this turn
        if (rec.messageId && ctx.messageIds.includes(rec.messageId)) {
          continue;
        }
        if (rec.direction === "inbound") {
          // Revalidate stored inbound sender against current blocklist/allowlist
          const normSender = normalizePhone(rec.senderPhone || rec.senderJid);
          if (this.blockedPhones.has(normSender)) {
            continue;
          }
          if (
            !ctx.isGroup &&
            this.allowedPhones.size > 0 &&
            !this.allowedPhones.has(normSender)
          ) {
            continue;
          }
          const prefix = rec.senderName ? `${rec.senderName}: ` : "";
          messages.push({ role: "user", content: `${prefix}${rec.text}` });
        } else if (rec.direction === "outbound_bot") {
          messages.push({ role: "assistant", content: rec.text });
        } else if (rec.direction === "outbound_staff") {
          // Keep trustworthy sender attribution: never impersonate human staff as assistant
          const staffLabel = rec.senderName || "Petugas";
          messages.push({
            role: "user",
            content: `[Catatan balasan petugas ${staffLabel}]: ${rec.text}`,
          });
        }
      }
    }

    const senderLabel = ctx.pushName
      ? `${ctx.pushName} (${ctx.senderPhone})`
      : ctx.senderPhone;
    const channelPrefix = ctx.isGroup
      ? `[Grup WA | Pengirim: ${senderLabel}] `
      : `[DM WA | Pengirim: ${senderLabel}] `;

    messages.push({
      role: "user",
      content: `${channelPrefix}${ctx.text}`,
    });

    return messages;
  }
}

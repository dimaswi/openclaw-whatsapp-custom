import type { ChatStore } from "./chat-store.js";
import type {
  InboundMessageContext,
  OpenClawGatewayConfig,
  OpenClawLogger,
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
  error?: {
    message?: string;
  };
}

export class OpenClawGatewayBridge {
  private readonly config: OpenClawGatewayConfig;
  private readonly chatStore?: ChatStore;
  private readonly logger?: OpenClawLogger;
  private readonly fetchFn: typeof fetch;

  constructor(
    config: OpenClawGatewayConfig,
    options?: {
      chatStore?: ChatStore;
      logger?: OpenClawLogger;
      fetchFn?: typeof fetch;
    },
  ) {
    this.config = config;
    this.chatStore = options?.chatStore;
    this.logger = options?.logger;
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
  }

  async generateReply(ctx: InboundMessageContext): Promise<string | null> {
    if (!this.config.enabled) return null;

    const baseUrl = this.config.url.replace(/\/+$/, "");
    const endpoint = baseUrl.endsWith("/v1/chat/completions")
      ? baseUrl
      : `${baseUrl}/v1/chat/completions`;

    const messages = this.buildMessages(ctx);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.token) {
      headers["Authorization"] = `Bearer ${this.config.token}`;
    }
    if (this.config.agentId) {
      headers["x-openclaw-agent-id"] = this.config.agentId;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await this.fetchFn(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: this.config.model || "openclaw",
          user: ctx.jid,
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
        return null;
      }
      return reply;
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

  private buildMessages(ctx: InboundMessageContext): ChatCompletionMessage[] {
    const messages: ChatCompletionMessage[] = [];

    if (this.config.systemPrompt && this.config.systemPrompt.trim()) {
      messages.push({
        role: "system",
        content: this.config.systemPrompt.trim(),
      });
    }

    // Load recent conversation history from SQLite ChatStore (oldest -> newest)
    if (this.chatStore && this.config.historyMessages > 0) {
      const recent = this.chatStore
        .getHistory({
          chatJid: ctx.jid,
          limit: this.config.historyMessages + 2,
        })
        .reverse();

      for (const rec of recent) {
        // Avoid duplicating the exact message(s) already in this turn
        if (rec.messageId && ctx.messageIds.includes(rec.messageId)) {
          continue;
        }
        if (rec.direction === "inbound") {
          const prefix = rec.senderName ? `${rec.senderName}: ` : "";
          messages.push({ role: "user", content: `${prefix}${rec.text}` });
        } else {
          messages.push({ role: "assistant", content: rec.text });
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

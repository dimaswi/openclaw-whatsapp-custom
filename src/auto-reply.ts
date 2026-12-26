import type {
  AutoReplyConfig,
  AutoReplyRule,
  GeneratedReply,
  InboundMessageContext,
  ReplyGenerator,
} from "./types.js";

function normalizeAgentOutput(
  raw: string | GeneratedReply | null | undefined,
): GeneratedReply | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed ? { text: trimmed, source: "agent" } : null;
  }
  const trimmed = (raw.text ?? "").trim();
  if (!trimmed) return null;
  return {
    text: trimmed,
    usage: raw.usage,
    source: raw.source ?? "agent",
  };
}

export class AutoReplyEngine {
  private readonly config: AutoReplyConfig;
  private readonly openClawDispatcher?: ReplyGenerator;

  constructor(config: AutoReplyConfig, openClawDispatcher?: ReplyGenerator) {
    this.config = config;
    this.openClawDispatcher = openClawDispatcher;
  }

  async generateReplyDetailed(
    ctx: InboundMessageContext,
  ): Promise<GeneratedReply | null> {
    if (!this.config.enabled) {
      return null;
    }

    const canUseAgent = Boolean(
      this.config.useOpenClawAgent && this.openClawDispatcher,
    );

    // Admin DM messages always go straight to the admin AI agent (skip CS FAQ rules)
    if (canUseAgent && (ctx.isAdmin || this.config.preferAgentOverRules)) {
      const agentReply = normalizeAgentOutput(
        await this.openClawDispatcher!(ctx),
      );
      if (agentReply) {
        return agentReply;
      }
    }

    // Check explicit keyword/regex rules
    for (const rule of this.config.rules) {
      if (this.matchesRule(ctx.text, rule)) {
        return {
          text: this.renderTemplate(rule.reply, ctx),
          source: "rule",
        };
      }
    }

    // If rules ran first and none matched, delegate to OpenClaw Agent
    if (canUseAgent && !this.config.preferAgentOverRules) {
      const agentReply = normalizeAgentOutput(
        await this.openClawDispatcher!(ctx),
      );
      if (agentReply) {
        return agentReply;
      }
    }

    // Fallback auto-reply message if configured
    if (this.config.fallbackMessage && this.config.fallbackMessage.trim()) {
      return {
        text: this.renderTemplate(this.config.fallbackMessage, ctx),
        source: "fallback",
      };
    }

    return null;
  }

  async generateReply(ctx: InboundMessageContext): Promise<string | null> {
    const res = await this.generateReplyDetailed(ctx);
    return res ? res.text : null;
  }

  private matchesRule(text: string, rule: AutoReplyRule): boolean {
    const normalizedText = text.trim();
    const matchType = rule.matchType ?? "contains";

    switch (matchType) {
      case "exact":
        return normalizedText.toLowerCase() === rule.pattern.trim().toLowerCase();
      case "regex": {
        try {
          const regex = new RegExp(rule.pattern, "i");
          return regex.test(normalizedText);
        } catch {
          return false;
        }
      }
      case "contains":
      default:
        return normalizedText.toLowerCase().includes(rule.pattern.toLowerCase());
    }
  }

  private renderTemplate(template: string, ctx: InboundMessageContext): string {
    const displayName = ctx.pushName || "Kak";
    return template
      .replace(/\{\{\s*name\s*\}\}/gi, displayName)
      .replace(/\{\{\s*sender\s*\}\}/gi, ctx.senderPhone)
      .replace(/\{\{\s*text\s*\}\}/gi, ctx.text);
  }
}

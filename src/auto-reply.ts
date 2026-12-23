import type {
  AutoReplyConfig,
  AutoReplyRule,
  InboundMessageContext,
  ReplyGenerator,
} from "./types.js";

export class AutoReplyEngine {
  private readonly config: AutoReplyConfig;
  private readonly openClawDispatcher?: ReplyGenerator;

  constructor(config: AutoReplyConfig, openClawDispatcher?: ReplyGenerator) {
    this.config = config;
    this.openClawDispatcher = openClawDispatcher;
  }

  async generateReply(ctx: InboundMessageContext): Promise<string | null> {
    if (!this.config.enabled) {
      return null;
    }

    const canUseAgent = Boolean(
      this.config.useOpenClawAgent && this.openClawDispatcher,
    );

    // If AI agent is preferred over static rules, call OpenClaw AI first
    if (canUseAgent && this.config.preferAgentOverRules) {
      const agentReply = await this.openClawDispatcher!(ctx);
      if (agentReply && agentReply.trim().length > 0) {
        return agentReply.trim();
      }
    }

    // Check explicit keyword/regex rules
    for (const rule of this.config.rules) {
      if (this.matchesRule(ctx.text, rule)) {
        return this.renderTemplate(rule.reply, ctx);
      }
    }

    // If rules ran first and none matched, delegate to OpenClaw Agent
    if (canUseAgent && !this.config.preferAgentOverRules) {
      const agentReply = await this.openClawDispatcher!(ctx);
      if (agentReply && agentReply.trim().length > 0) {
        return agentReply.trim();
      }
    }

    // Fallback auto-reply message if configured
    if (this.config.fallbackMessage && this.config.fallbackMessage.trim()) {
      return this.renderTemplate(this.config.fallbackMessage, ctx);
    }

    return null;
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

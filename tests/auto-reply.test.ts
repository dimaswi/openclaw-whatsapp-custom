import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AutoReplyEngine } from "../src/auto-reply.js";
import { DEFAULT_ACCOUNT_CONFIG, normalizePhone, toWhatsAppJid } from "../src/config.js";
import type { InboundMessageContext } from "../src/types.js";

const baseCtx: InboundMessageContext = {
  accountId: "default",
  jid: "6281234567890@s.whatsapp.net",
  senderPhone: "6281234567890",
  pushName: "Andi",
  text: "Halo kak",
  isGroup: false,
  messageIds: ["m1"],
  timestamp: Date.now(),
};

describe("AutoReplyEngine & Config Helpers", () => {
  it("matches regex rule and interpolates template variables", async () => {
    const engine = new AutoReplyEngine(DEFAULT_ACCOUNT_CONFIG.autoReply);
    const reply = await engine.generateReply(baseCtx);

    assert.ok(reply);
    assert.match(reply, /Halo Andi!/);
  });

  it("delegates to OpenClaw dispatcher when no rule matches", async () => {
    const engine = new AutoReplyEngine(
      { ...DEFAULT_ACCOUNT_CONFIG.autoReply, rules: [] },
      async (ctx) => `Agent menjawab: ${ctx.text}`,
    );

    const reply = await engine.generateReply({ ...baseCtx, text: "Stok masih ada?" });
    assert.equal(reply, "Agent menjawab: Stok masih ada?");
  });

  it("falls back to fallbackMessage when dispatcher returns null", async () => {
    const engine = new AutoReplyEngine(
      {
        enabled: true,
        useOpenClawAgent: true,
        preferAgentOverRules: true,
        fallbackMessage: "Pesan diterima, {{name}}!",
        rules: [],
      },
      async () => null,
    );

    const reply = await engine.generateReply({ ...baseCtx, text: "Random text" });
    assert.equal(reply, "Pesan diterima, Andi!");
  });

  it("normalizes Indonesian phone formats consistently", () => {
    assert.equal(normalizePhone("0812-3456-7890"), "6281234567890");
    assert.equal(normalizePhone("+62 812 3456 7890"), "6281234567890");
    assert.equal(
      normalizePhone("6281234567890:12@s.whatsapp.net"),
      "6281234567890",
    );
    assert.equal(toWhatsAppJid("081234567890"), "6281234567890@s.whatsapp.net");
  });
});

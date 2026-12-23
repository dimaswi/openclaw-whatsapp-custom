import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ChatStore } from "../src/chat-store.js";
import { OpenClawGatewayBridge } from "../src/openclaw-bridge.js";
import type { InboundMessageContext } from "../src/types.js";

const sampleCtx: InboundMessageContext = {
  accountId: "default",
  jid: "628111111111@s.whatsapp.net",
  senderPhone: "628111111111",
  pushName: "Budi",
  text: "Jadwal dokter gigi besok jam berapa?",
  isGroup: false,
  messageIds: ["m-current"],
  timestamp: Date.now(),
};

describe("OpenClawGatewayBridge", () => {
  it("sends chat completions request with auth header, agent header, and SQLite history", async () => {
    const store = new ChatStore({
      enabled: true,
      sqlitePath: ":memory:",
      enableJsonlMirror: false,
      jsonlDir: "",
    });

    try {
      store.saveMessage({
        accountId: "default",
        chatJid: sampleCtx.jid,
        chatType: "dm",
        senderJid: sampleCtx.jid,
        senderPhone: sampleCtx.senderPhone,
        senderName: "Budi",
        direction: "inbound",
        messageId: "m-old-1",
        text: "Halo klinik",
        createdAt: 1000,
      });
      store.saveMessage({
        accountId: "default",
        chatJid: sampleCtx.jid,
        chatType: "dm",
        senderJid: "bot",
        senderPhone: "bot",
        senderName: "Bot",
        direction: "outbound_bot",
        messageId: "m-old-2",
        text: "Halo Budi, ada yang bisa dibantu?",
        createdAt: 2000,
      });

      let capturedUrl = "";
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: {
        model: string;
        user: string;
        messages: Array<{ role: string; content: string }>;
      } | null = null;

      const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        capturedBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "Besok dokter gigi praktik pukul 09.00–14.00 WIB.",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const bridge = new OpenClawGatewayBridge(
        {
          enabled: true,
          url: "http://10.0.0.5:18789/",
          token: "secret-token-123",
          agentId: "cs-klinik",
          model: "openclaw",
          systemPrompt: "Jawab ramah dan singkat.",
          historyMessages: 10,
          timeoutMs: 5000,
        },
        { chatStore: store, fetchFn: mockFetch },
      );

      const reply = await bridge.generateReply(sampleCtx);
      assert.equal(reply, "Besok dokter gigi praktik pukul 09.00–14.00 WIB.");
      assert.equal(capturedUrl, "http://10.0.0.5:18789/v1/chat/completions");
      assert.equal(capturedHeaders["Authorization"], "Bearer secret-token-123");
      assert.equal(capturedHeaders["x-openclaw-agent-id"], "cs-klinik");
      assert.ok(capturedBody);
      assert.equal(capturedBody!.user, sampleCtx.jid);
      // system + 2 history + current user message = 4
      assert.equal(capturedBody!.messages.length, 4);
      assert.equal(capturedBody!.messages[0].role, "system");
      assert.match(capturedBody!.messages[3].content, /Jadwal dokter gigi/);
    } finally {
      store.close();
    }
  });

  it("returns null gracefully when OpenClaw VPS returns HTTP error", async () => {
    const mockFetch = (async () =>
      new Response("Unauthorized", { status: 401 })) as typeof fetch;

    const bridge = new OpenClawGatewayBridge(
      {
        enabled: true,
        url: "http://10.0.0.5:18789",
        token: "wrong",
        agentId: "main",
        model: "openclaw",
        systemPrompt: "",
        historyMessages: 0,
        timeoutMs: 5000,
      },
      { fetchFn: mockFetch },
    );

    const reply = await bridge.generateReply(sampleCtx);
    assert.equal(reply, null);
  });
});

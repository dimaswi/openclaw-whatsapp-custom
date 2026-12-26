import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { resolveAccountConfig } from "../src/config.js";
import type { PartialAccountConfig } from "../src/types.js";
import { WebDashboardServer } from "../src/web-server.js";
import { WhatsAppGuardClient } from "../src/whatsapp-client.js";

describe("WebDashboardServer", () => {
  let config = resolveAccountConfig({
    enabled: false,
    stateFile: "",
    chatStore: {
      enabled: true,
      sqlitePath: ":memory:",
      enableJsonlMirror: false,
      jsonlDir: "",
    },
    webUi: {
      enabled: true,
      host: "127.0.0.1",
      port: 0,
      authToken: "secret-test-token",
      authFilePath: ":memory:",
    },
  });

  let client = new WhatsAppGuardClient({
    accountId: "test",
    config,
  });

  let server: WebDashboardServer;
  let baseUrl = "";

  const authHeaders = {
    Authorization: "Bearer secret-test-token",
    "Content-Type": "application/json",
  };

  before(async () => {
    // Seed sample messages into in-memory SQLite
    client.chatStore.saveMessage({
      accountId: "test",
      chatJid: "628123456789@s.whatsapp.net",
      chatType: "dm",
      senderJid: "628123456789@s.whatsapp.net",
      senderPhone: "628123456789",
      senderName: "Budi",
      direction: "inbound",
      messageId: "msg-1",
      text: "Halo, jadwal dokter hari ini jam berapa?",
      createdAt: Date.now() - 10_000,
    });
    client.chatStore.saveMessage({
      accountId: "test",
      chatJid: "628123456789@s.whatsapp.net",
      chatType: "dm",
      senderJid: "bot",
      senderPhone: "bot",
      senderName: "Bot",
      direction: "outbound_bot",
      messageId: "msg-2",
      text: "Halo Budi! Dokter praktek pukul 09.00-15.00 WIB.",
      createdAt: Date.now() - 5_000,
    });

    server = new WebDashboardServer({
      webConfig: config.webUi,
      controller: {
        getClient: () => client,
        getConfig: () => config,
        updateConfig: async (partial: PartialAccountConfig) => {
          config = resolveAccountConfig({
            ...config,
            ...partial,
            handover: { ...config.handover, ...(partial.handover ?? {}) },
          });
          return config;
        },
      },
    });

    baseUrl = await server.start();
  });

  after(async () => {
    await server.stop();
    await client.stop();
  });

  it("serves dashboard HTML at /", async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes("whatsapp-guard"));
    assert.ok(html.includes("SQLite Data"));
  });

  it("enforces authToken on /api/* endpoints", async () => {
    const unauth = await fetch(`${baseUrl}/api/status`);
    assert.equal(unauth.status, 401);

    const authed = await fetch(`${baseUrl}/api/status`, { headers: authHeaders });
    assert.equal(authed.status, 200);
    const data = (await authed.json()) as {
      ok: boolean;
      status: { accountId: string; connectionState: string };
      dbStats: { totalMessages: number };
    };
    assert.equal(data.ok, true);
    assert.equal(data.status.accountId, "test");
    assert.equal(data.status.connectionState, "disconnected");
    assert.equal(data.dbStats.totalMessages, 2);
  });

  it("gets and updates config via /api/config", async () => {
    const putRes = await fetch(`${baseUrl}/api/config`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        handover: { pauseDurationMinutes: 45 },
      }),
    });
    assert.equal(putRes.status, 200);
    const putData = (await putRes.json()) as {
      ok: boolean;
      config: { handover: { pauseDurationMinutes: number } };
    };
    assert.equal(putData.ok, true);
    assert.equal(putData.config.handover.pauseDurationMinutes, 45);
  });

  it("pauses and resumes chats via /api/handover", async () => {
    const pauseRes = await fetch(`${baseUrl}/api/handover/pause`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ to: "08123456789", permanent: true }),
    });
    assert.equal(pauseRes.status, 200);

    const listRes = await fetch(`${baseUrl}/api/handover`, {
      headers: authHeaders,
    });
    const listData = (await listRes.json()) as {
      pausedChats: Array<{ jid: string; resumeAt: number | null }>;
    };
    assert.equal(listData.pausedChats.length, 1);
    assert.equal(listData.pausedChats[0]?.jid, "628123456789@s.whatsapp.net");
    assert.equal(listData.pausedChats[0]?.resumeAt, null);

    const resumeRes = await fetch(`${baseUrl}/api/handover/resume`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ to: "08123456789" }),
    });
    assert.equal(resumeRes.status, 200);
  });

  it("browses, exports, and safely queries SQLite via /api/db/*", async () => {
    const chatsRes = await fetch(`${baseUrl}/api/db/chats`, {
      headers: authHeaders,
    });
    const chatsData = (await chatsRes.json()) as {
      chats: Array<{ chatJid: string; messageCount: number }>;
    };
    assert.equal(chatsData.chats.length, 1);
    assert.equal(chatsData.chats[0]?.messageCount, 2);

    const msgsRes = await fetch(
      `${baseUrl}/api/db/messages?search=dokter&direction=inbound`,
      { headers: authHeaders },
    );
    const msgsData = (await msgsRes.json()) as {
      total: number;
      messages: Array<{ senderName: string }>;
    };
    assert.equal(msgsData.total, 1);
    assert.equal(msgsData.messages[0]?.senderName, "Budi");

    // Read-only SELECT works
    const queryRes = await fetch(`${baseUrl}/api/db/query`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        sql: "SELECT sender_name, direction FROM chat_messages ORDER BY id ASC",
      }),
    });
    assert.equal(queryRes.status, 200);
    const queryData = (await queryRes.json()) as {
      ok: boolean;
      columns: string[];
      rows: Array<{ sender_name: string }>;
    };
    assert.equal(queryData.ok, true);
    assert.deepEqual(queryData.columns, ["sender_name", "direction"]);
    assert.equal(queryData.rows.length, 2);

    // Mutating SQL is rejected
    const badQuery = await fetch(`${baseUrl}/api/db/query`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ sql: "DELETE FROM chat_messages" }),
    });
    assert.equal(badQuery.status, 400);

    // Keyset cursor pagination works cleanly without OFFSET scans
    const page1 = await fetch(`${baseUrl}/api/db/messages?limit=1&skipCount=1`, {
      headers: authHeaders,
    });
    const page1Data = (await page1.json()) as {
      hasNext: boolean;
      nextCursor: number | null;
      queryMs: number;
      messages: Array<{ id: number }>;
    };
    assert.equal(page1Data.hasNext, true);
    assert.equal(page1Data.messages.length, 1);
    assert.ok(typeof page1Data.nextCursor === "number");
    assert.ok(typeof page1Data.queryMs === "number");

    const page2 = await fetch(
      `${baseUrl}/api/db/messages?limit=1&skipCount=1&beforeId=${page1Data.nextCursor}`,
      { headers: authHeaders },
    );
    const page2Data = (await page2.json()) as {
      hasPrev: boolean;
      hasNext: boolean;
      messages: Array<{ id: number }>;
    };
    assert.equal(page2Data.hasPrev, true);
    assert.equal(page2Data.hasNext, false);
    assert.equal(page2Data.messages.length, 1);
    assert.ok(page2Data.messages[0]!.id < page1Data.messages[0]!.id);

    // CSV export works
    const csvRes = await fetch(`${baseUrl}/api/db/export?format=csv`, {
      headers: authHeaders,
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("senderName"));
    assert.ok(csvText.includes("Budi"));
  });

  it("requires single-use bootstrap code for setup, supports login/logout, and enforces immediate token rotation", async () => {
    const statusBefore = await fetch(`${baseUrl}/api/auth/status`);
    const beforeData = (await statusBefore.json()) as {
      needsSetup: boolean;
      authenticated: boolean;
    };
    assert.equal(beforeData.needsSetup, true);
    assert.equal(beforeData.authenticated, false);

    // Unauthenticated setup without bootstrap code must be rejected (CWE-306)
    const unauthSetup = await fetch(`${baseUrl}/api/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "attacker", password: "password123" }),
    });
    assert.equal(unauthSetup.status, 401);

    // Setup with valid single-use bootstrap code succeeds
    const bootstrapCode = server.getBootstrapCode();
    assert.ok(bootstrapCode && bootstrapCode.length >= 16);

    const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        setupCode: bootstrapCode,
        username: "admin",
        password: "password123",
      }),
    });
    assert.equal(setupRes.status, 200);
    const setupData = (await setupRes.json()) as {
      ok: boolean;
      username: string;
      token: string;
    };
    assert.equal(setupData.ok, true);
    assert.equal(setupData.username, "admin");
    assert.ok(setupData.token.length >= 32);
    assert.equal(server.getBootstrapCode(), null);

    // Second setup must be rejected with 409
    const dupSetup = await fetch(`${baseUrl}/api/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        setupCode: bootstrapCode,
        username: "hacker",
        password: "password123",
      }),
    });
    assert.equal(dupSetup.status, 409);

    // Wrong password rejected
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
    assert.equal(badLogin.status, 401);

    // Valid login succeeds and token grants access
    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "password123" }),
    });
    assert.equal(goodLogin.status, 200);
    const loginData = (await goodLogin.json()) as { token: string };

    const protectedRes = await fetch(`${baseUrl}/api/status`, {
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    assert.equal(protectedRes.status, 200);

    // Rotating static webUi.authToken immediately revokes the previous token (CWE-613)
    const rotateRes = await fetch(`${baseUrl}/api/config`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${loginData.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        webUi: { authToken: "rotated-new-token" },
      }),
    });
    assert.equal(rotateRes.status, 200);

    const oldTokenCheck = await fetch(`${baseUrl}/api/status`, {
      headers: { Authorization: "Bearer secret-test-token" },
    });
    assert.equal(oldTokenCheck.status, 401);

    const newTokenCheck = await fetch(`${baseUrl}/api/status`, {
      headers: { Authorization: "Bearer rotated-new-token" },
    });
    assert.equal(newTokenCheck.status, 200);

    // Logout revokes session token
    await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    const afterLogout = await fetch(`${baseUrl}/api/status`, {
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    assert.equal(afterLogout.status, 401);
  });
});

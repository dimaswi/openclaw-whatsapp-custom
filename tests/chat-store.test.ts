import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { ChatStore } from "../src/chat-store.js";

describe("ChatStore (SQLite + JSONL)", () => {
  it("saves messages, queries with filters, lists chats, exports CSV, and writes JSONL mirror", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wa-guard-chat-"));
    const sqlitePath = path.join(tmpDir, "chats.sqlite");
    const jsonlDir = path.join(tmpDir, "jsonl");

    const store = new ChatStore({
      enabled: true,
      sqlitePath,
      enableJsonlMirror: true,
      jsonlDir,
    });

    try {
      const dmJid = "628111111111@s.whatsapp.net";
      const grpJid = "120363000000000@g.us";

      store.saveMessage({
        accountId: "default",
        chatJid: dmJid,
        chatType: "dm",
        senderJid: dmJid,
        senderPhone: "628111111111",
        senderName: "Pasien A",
        direction: "inbound",
        messageId: "m1",
        text: "Halo dok, mau daftar poli gigi",
        createdAt: 1000,
      });

      store.saveMessage({
        accountId: "default",
        chatJid: dmJid,
        chatType: "dm",
        senderJid: "628000000000@s.whatsapp.net",
        senderPhone: "628000000000",
        senderName: "Bot",
        direction: "outbound_bot",
        messageId: "m2",
        text: "Baik kak, poli gigi buka jam 09.00",
        createdAt: 2000,
      });

      store.saveMessage({
        accountId: "default",
        chatJid: grpJid,
        chatType: "group",
        senderJid: "628222222222@s.whatsapp.net",
        senderPhone: "628222222222",
        senderName: "Petugas CS",
        direction: "outbound_staff",
        messageId: "m3",
        text: "Saya bantu daftarkan ya bu",
        isHandoverTrigger: true,
        createdAt: 3000,
      });

      const dmHistory = store.getHistory({ chatJid: dmJid });
      assert.equal(dmHistory.length, 2);
      assert.equal(dmHistory[0].messageId, "m2"); // newest first

      const searchResult = store.getHistory({ search: "poli gigi" });
      assert.equal(searchResult.length, 2);

      const staffOnly = store.getHistory({ direction: "outbound_staff" });
      assert.equal(staffOnly.length, 1);
      assert.equal(staffOnly[0].isHandoverTrigger, true);

      const chats = store.listChats(10);
      assert.equal(chats.length, 2);
      assert.equal(chats[0].chatJid, grpJid);
      assert.equal(chats[1].messageCount, 2);

      const csv = store.exportCsv({ chatJid: dmJid });
      assert.match(csv, /^id,createdAt,chatJid/);
      assert.match(csv, /Pasien A/);

      // Check JSONL mirror file exists and has 2 lines for dmJid
      const jsonlFiles = fs.readdirSync(jsonlDir);
      assert.equal(jsonlFiles.length, 2);
      const dmJsonl = fs
        .readFileSync(
          path.join(jsonlDir, "628111111111_s.whatsapp.net.jsonl"),
          "utf-8",
        )
        .trim()
        .split("\n");
      assert.equal(dmJsonl.length, 2);
    } finally {
      store.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

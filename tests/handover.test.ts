import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { DEFAULT_ACCOUNT_CONFIG } from "../src/config.js";
import { HandoverManager } from "../src/handover.js";

describe("HandoverManager", () => {
  const jid = "6281234567890@s.whatsapp.net";
  const groupJid = "120363111111111@g.us";

  it("ignores messages sent by the bot itself", () => {
    let now = 1_000_000;
    const manager = new HandoverManager(DEFAULT_ACCOUNT_CONFIG.handover, {
      nowFn: () => now,
    });

    manager.registerBotMessage("BOT_MSG_1");
    const result = manager.handleFromMeMessage(jid, "BOT_MSG_1", "Halo!");

    assert.equal(result.action, "ignored_bot_message");
    assert.equal(manager.isPaused(jid), false);
  });

  it("pauses on staff reply, resumes when patient chats again after silence, and pauses again on re-handover", () => {
    let now = 1_000_000;
    const manager = new HandoverManager(
      {
        ...DEFAULT_ACCOUNT_CONFIG.handover,
        pauseDurationMinutes: 60,
        resumeOnCustomerMessage: true,
        minStaffSilenceMinutes: 10,
      },
      { nowFn: () => now },
    );

    // 1. Petugas replies -> bot pauses
    const r1 = manager.handleFromMeMessage(jid, "STAFF_1", "Halo bu, saya perawat CS");
    assert.equal(r1.action, "paused_by_reply");
    assert.equal(manager.isPaused(jid), true);

    // 2. Pasien replies 2 minutes later (still active conversation with petugas) -> stays paused
    now += 2 * 60_000;
    const evalEarly = manager.evaluateCustomerMessage(jid);
    assert.equal(evalEarly.paused, true);
    assert.equal(evalEarly.resumedByCustomer, false);

    // 3. Pasien chats again 11 minutes after petugas's reply -> bot automatically turns back ON!
    now += 9 * 60_000;
    const evalLater = manager.evaluateCustomerMessage(jid);
    assert.equal(evalLater.paused, false);
    assert.equal(evalLater.resumedByCustomer, true);
    assert.equal(manager.isPaused(jid), false);

    // 4. Petugas replies again (re-handover) -> bot stops again!
    const r2 = manager.handleFromMeMessage(jid, "STAFF_2", "Saya bantu lagi ya bu");
    assert.equal(r2.action, "paused_by_reply");
    assert.equal(manager.isPaused(jid), true);
  });

  it("supports immediate resume on next patient message when minStaffSilenceMinutes is 0", () => {
    let now = 1_000_000;
    const manager = new HandoverManager(
      {
        ...DEFAULT_ACCOUNT_CONFIG.handover,
        resumeOnCustomerMessage: true,
        minStaffSilenceMinutes: 0,
      },
      { nowFn: () => now },
    );

    manager.handleFromMeMessage(jid, "STAFF_1", "Baik bu");
    assert.equal(manager.isPaused(jid), true);

    now += 1_000;
    const evalNext = manager.evaluateCustomerMessage(jid);
    assert.equal(evalNext.paused, false);
    assert.equal(evalNext.resumedByCustomer, true);
  });

  it("detects registered staffPhones in group chats", () => {
    const manager = new HandoverManager({
      ...DEFAULT_ACCOUNT_CONFIG.handover,
      staffPhones: ["0812-9999-8888"],
    });

    assert.equal(manager.isStaffPhone("6281299998888@s.whatsapp.net"), true);
    assert.equal(manager.isStaffPhone("6281111111111@s.whatsapp.net"), false);

    const res = manager.handleStaffGroupMessage(
      groupJid,
      "6281299998888",
      "Saya sudah proses pendaftarannya ya",
    );
    assert.equal(res.action, "paused_by_reply");
    assert.equal(manager.isPaused(groupJid), true);
  });

  it("keeps /bot off permanent even when patient sends new messages until /bot on", () => {
    let now = 1_000_000;
    const manager = new HandoverManager(
      {
        ...DEFAULT_ACCOUNT_CONFIG.handover,
        resumeOnCustomerMessage: true,
        minStaffSilenceMinutes: 0,
      },
      { nowFn: () => now },
    );

    const offRes = manager.handleFromMeMessage(jid, "CMD_1", "/bot off");
    assert.equal(offRes.action, "command_off");
    assert.equal(manager.isPaused(jid), true);

    // Patient chats 2 hours later -> STILL paused because /bot off is permanent
    now += 2 * 3_600_000;
    const evalPatient = manager.evaluateCustomerMessage(jid);
    assert.equal(evalPatient.paused, true);
    assert.equal(evalPatient.resumedByCustomer, false);

    // Petugas runs /bot on -> active again
    const onRes = manager.handleFromMeMessage(jid, "CMD_2", "/bot on");
    assert.equal(onRes.action, "command_on");
    assert.equal(manager.isPaused(jid), false);
  });

  it("persists paused state to disk and restores on reload", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wa-guard-test-"));
    const stateFile = path.join(tmpDir, "handover-state.json");
    const now = 5_000_000;

    try {
      const m1 = new HandoverManager(
        { ...DEFAULT_ACCOUNT_CONFIG.handover, pauseDurationMinutes: 60 },
        { stateFile, nowFn: () => now },
      );
      m1.handleFromMeMessage(jid, "STAFF_99", "Sebentar ya kak");

      const m2 = new HandoverManager(
        { ...DEFAULT_ACCOUNT_CONFIG.handover, pauseDurationMinutes: 60 },
        { stateFile, nowFn: () => now + 10_000 },
      );
      assert.equal(m2.isPaused(jid), true);
      assert.equal(m2.listPaused().length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

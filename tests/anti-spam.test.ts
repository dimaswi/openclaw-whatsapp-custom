import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AntiSpamEngine } from "../src/anti-spam.js";
import { DEFAULT_ACCOUNT_CONFIG } from "../src/config.js";

describe("AntiSpamEngine", () => {
  const jid = "6281234567890@s.whatsapp.net";

  it("detects inbound flood and temporarily mutes spammer", () => {
    let now = 1_000_000;
    const engine = new AntiSpamEngine(
      {
        ...DEFAULT_ACCOUNT_CONFIG.antiSpam,
        maxInboundPerMinute: 3,
        floodMuteMinutes: 10,
      },
      { nowFn: () => now },
    );

    assert.equal(engine.checkInboundFlood(jid).allowed, true);
    assert.equal(engine.checkInboundFlood(jid).allowed, true);
    assert.equal(engine.checkInboundFlood(jid).allowed, true);

    const fourth = engine.checkInboundFlood(jid);
    assert.equal(fourth.allowed, false);
    assert.equal(fourth.newlyMuted, true);

    // Still muted 5 minutes later
    now += 5 * 60_000;
    assert.equal(engine.checkInboundFlood(jid).allowed, false);

    // Unmuted after 10 minutes
    now += 6 * 60_000;
    assert.equal(engine.checkInboundFlood(jid).allowed, true);
  });

  it("enforces duplicate guard, per-contact interval, and global minute limits", () => {
    let now = 2_000_000;
    const engine = new AntiSpamEngine(
      {
        ...DEFAULT_ACCOUNT_CONFIG.antiSpam,
        minIntervalPerContactMs: 5_000,
        duplicateWindowMs: 60_000,
        maxGlobalMessagesPerMinute: 2,
      },
      { nowFn: () => now },
    );

    assert.equal(engine.canSendOutbound(jid, "Halo").allowed, true);
    engine.recordOutbound(jid, "Halo");

    // Same text within duplicateWindowMs -> blocked
    const dup = engine.canSendOutbound(jid, "Halo");
    assert.equal(dup.allowed, false);
    assert.equal(dup.reason, "duplicate_reply");

    // Different text within minIntervalPerContactMs -> blocked
    const tooFast = engine.canSendOutbound(jid, "Ada yang bisa dibantu?");
    assert.equal(tooFast.allowed, false);
    assert.equal(tooFast.reason, "contact_interval");

    // After interval passes -> allowed
    now += 6_000;
    assert.equal(engine.canSendOutbound(jid, "Info lengkap").allowed, true);
    engine.recordOutbound(jid, "Info lengkap");

    // 3rd global message in same minute -> blocked
    const globalBlocked = engine.canSendOutbound(
      "628999999999@s.whatsapp.net",
      "Halo juga",
    );
    assert.equal(globalBlocked.allowed, false);
    assert.equal(globalBlocked.reason, "global_minute_limit");
  });

  it("debounces and combines consecutive inbound messages into one", async () => {
    const engine = new AntiSpamEngine({
      ...DEFAULT_ACCOUNT_CONFIG.antiSpam,
      debounceMs: 40,
    });

    const flushed: Array<{ text: string; ids: string[] }> = [];
    const onFlush = (text: string, ids: string[]) => {
      flushed.push({ text, ids });
    };

    engine.enqueueInbound(jid, "halo", "m1", onFlush);
    engine.enqueueInbound(jid, "kak", "m2", onFlush);
    engine.enqueueInbound(jid, "mau tanya harga", "m3", onFlush);

    await new Promise((r) => setTimeout(r, 90));
    engine.dispose();

    assert.equal(flushed.length, 1);
    assert.equal(flushed[0].text, "halo\nkak\nmau tanya harga");
    assert.deepEqual(flushed[0].ids, ["m1", "m2", "m3"]);
  });

  it("cancels pending debounce when clearDebounce is called (e.g. staff jumped in)", async () => {
    const engine = new AntiSpamEngine({
      ...DEFAULT_ACCOUNT_CONFIG.antiSpam,
      debounceMs: 50,
    });

    let flushCount = 0;
    engine.enqueueInbound(jid, "halo", "m1", () => {
      flushCount += 1;
    });
    engine.clearDebounce(jid);

    await new Promise((r) => setTimeout(r, 90));
    engine.dispose();
    assert.equal(flushCount, 0);
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import { BlastQueueManager, renderBlastTemplate } from "../src/blast-queue.js";
import type { OpenClawLogger } from "../src/types.js";

const silentLogger: OpenClawLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
};

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

test("renderBlastTemplate interpolates variables cleanly", () => {
  const out = renderBlastTemplate(
    "Halo {{nama}}, jadwal kontrol Anda tanggal {{tanggal}} bersama {{dokter}}.",
    { nama: "Pak Budi", tanggal: "31 Des 2026", dokter: "dr. Haryo" },
  );
  assert.equal(
    out,
    "Halo Pak Budi, jadwal kontrol Anda tanggal 31 Des 2026 bersama dr. Haryo.",
  );
});

test("BlastQueueManager sends sequentially, dedupes same-day, and respects daily limit", async () => {
  const sentCalls: Array<{ jid: string; text: string }> = [];
  const queue = new BlastQueueManager(
    async (jid, text) => {
      sentCalls.push({ jid, text });
      return { ok: true, messageId: `msg_${sentCalls.length}` };
    },
    silentLogger,
    { dailyLimit: 2, minAllowedDelayMs: 1 },
  );

  const job1 = queue.enqueue({
    name: "Notif Kontrol Test",
    template: "Halo {{nama}}, kontrol besok ya.",
    minDelayMs: 1,
    maxDelayMs: 2,
    dedupeSameDay: true,
    recipients: [
      { to: "081200000001", vars: { nama: "Ani" } },
      { to: "081200000001", vars: { nama: "Ani Duplikat" } }, // deduped in job
      { to: "081200000002", vars: { nama: "Budi" } },
      { to: "081200000003", vars: { nama: "Citra" } }, // exceeds daily limit of 2
    ],
  });

  assert.equal(job1.total, 4);
  assert.equal(job1.skipped, 1);

  // Wait for async queue to finish
  for (let i = 0; i < 40; i += 1) {
    const detail = queue.getJob(job1.id);
    if (detail?.status === "completed") break;
    await sleep(10);
  }

  const final1 = queue.getJob(job1.id)!;
  assert.equal(final1.status, "completed");
  assert.equal(final1.sent, 2);
  assert.equal(final1.skipped, 2);
  assert.equal(final1.failed, 0);
  assert.deepEqual(sentCalls, [
    { jid: "6281200000001@s.whatsapp.net", text: "Halo Ani, kontrol besok ya." },
    { jid: "6281200000002@s.whatsapp.net", text: "Halo Budi, kontrol besok ya." },
  ]);

  // Same-day dedupe prevents re-sending to 081200000001 in a second job
  const job2 = queue.enqueue({
    name: "Notif Kontrol Ulang",
    minDelayMs: 1,
    maxDelayMs: 2,
    dedupeSameDay: true,
    recipients: [{ to: "081200000001", text: "Halo lagi" }],
  });
  assert.equal(job2.status, "completed");
  assert.equal(job2.skipped, 1);
  assert.equal(job2.sent, 0);
});

test("BlastQueueManager cancels running job immediately", async () => {
  let count = 0;
  const queue = new BlastQueueManager(
    async () => {
      count += 1;
      return { ok: true, messageId: `m_${count}` };
    },
    silentLogger,
    { dailyLimit: 50, minAllowedDelayMs: 10 },
  );

  const job = queue.enqueue({
    name: "Job Cancel Test",
    minDelayMs: 500,
    maxDelayMs: 500,
    recipients: [
      { to: "081300000001", text: "Pesan 1" },
      { to: "081300000002", text: "Pesan 2" },
      { to: "081300000003", text: "Pesan 3" },
    ],
  });

  // Let the first message send and enter the 500ms sleep before message 2
  await sleep(30);
  const cancelRes = queue.cancelJob(job.id);
  assert.equal(cancelRes.ok, true);
  assert.equal(cancelRes.status, "cancelled");

  await sleep(30);
  const detail = queue.getJob(job.id)!;
  assert.equal(detail.sent, 1);
  assert.equal(detail.skipped, 2);
  assert.equal(detail.pending, 0);
});

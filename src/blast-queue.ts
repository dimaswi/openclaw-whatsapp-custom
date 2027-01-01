import crypto from "node:crypto";
import { toWhatsAppJid } from "./config.js";
import type { OpenClawLogger } from "./types.js";

export type BlastRecipientStatus = "pending" | "sent" | "failed" | "skipped";
export type BlastJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "cancelled"
  | "failed";

export interface BlastRecipientInput {
  to: string;
  text?: string;
  vars?: Record<string, string | number | boolean | null | undefined>;
}

export interface CreateBlastJobInput {
  name?: string;
  template?: string;
  recipients: BlastRecipientInput[];
  /** Jeda minimum antar pesan (ms), default 15000 (15 detik), batas bawah 5000 */
  minDelayMs?: number;
  /** Jeda maksimum antar pesan (ms), default 35000 (35 detik), batas atas 120000 */
  maxDelayMs?: number;
  /** Istirahat ekstra tiap N pesan terkirim, default 20 */
  pauseEvery?: number;
  /** Lama istirahat ekstra (ms), default 120000 (2 menit) */
  batchPauseMs?: number;
  /** Skip nomor yang sudah menerima blast hari ini (default true) */
  dedupeSameDay?: boolean;
  /** Lewati jika chat sedang dalam handover pause (default false) */
  skipIfPaused?: boolean;
}

export interface BlastRecipientRecord {
  index: number;
  to: string;
  jid: string;
  text: string;
  status: BlastRecipientStatus;
  messageId?: string;
  error?: string;
  processedAt?: number;
}

export interface BlastJobSummary {
  id: string;
  name: string;
  status: BlastJobStatus;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  minDelayMs: number;
  maxDelayMs: number;
  pauseEvery: number;
  batchPauseMs: number;
  total: number;
  pending: number;
  sent: number;
  failed: number;
  skipped: number;
}

export interface BlastJobDetail extends BlastJobSummary {
  recipients: BlastRecipientRecord[];
}

export type BlastSendFn = (
  jid: string,
  text: string,
  options: { skipIfPaused: boolean },
) => Promise<{ ok: boolean; messageId?: string; skippedReason?: string; error?: string }>;

const MAX_RECIPIENTS_PER_JOB = 300;
const MAX_STORED_JOBS = 30;
const DEFAULT_DAILY_LIMIT = 150;
const DEFAULT_MIN_DELAY_MS = 15_000;
const DEFAULT_MAX_DELAY_MS = 35_000;
const DEFAULT_PAUSE_EVERY = 20;
const DEFAULT_BATCH_PAUSE_MS = 120_000;

export function renderBlastTemplate(
  template: string,
  vars?: Record<string, string | number | boolean | null | undefined>,
): string {
  if (!vars) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) => {
    const val = vars[key];
    return val === null || val === undefined ? "" : String(val);
  });
}

function getLocalDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export class BlastQueueManager {
  private readonly sendFn: BlastSendFn;
  private readonly logger: OpenClawLogger;
  private readonly dailyLimit: number;
  private readonly nowFn: () => number;
  private readonly minAllowedDelayMs: number;

  private readonly jobs = new Map<string, BlastJobDetail & { skipIfPaused: boolean; dedupeSameDay: boolean }>();
  private readonly jobOrder: string[] = [];
  private readonly queue: string[] = [];
  private activeJobId: string | null = null;
  private activeSleepAbort: (() => void) | null = null;
  private isProcessing = false;

  private dayKey = "";
  private sentTodayJids = new Set<string>();
  private todaySentCount = 0;

  constructor(
    sendFn: BlastSendFn,
    logger: OpenClawLogger,
    options?: {
      dailyLimit?: number;
      nowFn?: () => number;
      minAllowedDelayMs?: number;
    },
  ) {
    this.sendFn = sendFn;
    this.logger = logger;
    this.dailyLimit = Math.max(1, options?.dailyLimit ?? DEFAULT_DAILY_LIMIT);
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.minAllowedDelayMs = options?.minAllowedDelayMs ?? 5_000;
    this.dayKey = getLocalDayKey(this.nowFn());
  }

  private rollDayIfNeeded(): void {
    const current = getLocalDayKey(this.nowFn());
    if (current !== this.dayKey) {
      this.dayKey = current;
      this.sentTodayJids.clear();
      this.todaySentCount = 0;
    }
  }

  getQuotaStats(): {
    day: string;
    todaySent: number;
    dailyLimit: number;
    remainingToday: number;
    activeJobId: string | null;
    queuedJobs: number;
  } {
    this.rollDayIfNeeded();
    return {
      day: this.dayKey,
      todaySent: this.todaySentCount,
      dailyLimit: this.dailyLimit,
      remainingToday: Math.max(0, this.dailyLimit - this.todaySentCount),
      activeJobId: this.activeJobId,
      queuedJobs: this.queue.length,
    };
  }

  enqueue(input: CreateBlastJobInput): BlastJobSummary {
    this.rollDayIfNeeded();

    if (!Array.isArray(input.recipients) || input.recipients.length === 0) {
      throw new Error("Field 'recipients' wajib berupa array minimal 1 penerima.");
    }
    if (input.recipients.length > MAX_RECIPIENTS_PER_JOB) {
      throw new Error(
        `Maksimal ${MAX_RECIPIENTS_PER_JOB} penerima per job blast.`,
      );
    }

    const template = typeof input.template === "string" ? input.template : "";
    const dedupeSameDay = input.dedupeSameDay !== false;
    const skipIfPaused = Boolean(input.skipIfPaused);

    const rawMin =
      typeof input.minDelayMs === "number" && Number.isFinite(input.minDelayMs)
        ? input.minDelayMs
        : DEFAULT_MIN_DELAY_MS;
    const minDelayMs = Math.max(this.minAllowedDelayMs, Math.min(120_000, rawMin));

    const rawMax =
      typeof input.maxDelayMs === "number" && Number.isFinite(input.maxDelayMs)
        ? input.maxDelayMs
        : Math.max(DEFAULT_MAX_DELAY_MS, minDelayMs);
    const maxDelayMs = Math.max(minDelayMs, Math.min(180_000, rawMax));

    const pauseEvery =
      typeof input.pauseEvery === "number" && input.pauseEvery >= 0
        ? Math.floor(input.pauseEvery)
        : DEFAULT_PAUSE_EVERY;
    const batchPauseMs =
      typeof input.batchPauseMs === "number" && input.batchPauseMs >= 0
        ? Math.min(600_000, Math.floor(input.batchPauseMs))
        : DEFAULT_BATCH_PAUSE_MS;

    const seenInJob = new Set<string>();
    const recipients: BlastRecipientRecord[] = [];
    let skipped = 0;

    for (let i = 0; i < input.recipients.length; i += 1) {
      const item = input.recipients[i];
      const rawTo = String(item?.to ?? "").trim();
      const rawText =
        typeof item?.text === "string" && item.text.trim()
          ? item.text.trim()
          : renderBlastTemplate(template, item?.vars).trim();

      if (!rawTo || !rawText) {
        recipients.push({
          index: i,
          to: rawTo,
          jid: rawTo ? toWhatsAppJid(rawTo) : "",
          text: rawText,
          status: "skipped",
          error: !rawTo ? "nomor_kosong" : "pesan_kosong",
          processedAt: this.nowFn(),
        });
        skipped += 1;
        continue;
      }

      const jid = toWhatsAppJid(rawTo);
      if (seenInJob.has(jid)) {
        recipients.push({
          index: i,
          to: rawTo,
          jid,
          text: rawText,
          status: "skipped",
          error: "duplikat_dalam_job",
          processedAt: this.nowFn(),
        });
        skipped += 1;
        continue;
      }
      seenInJob.add(jid);

      if (dedupeSameDay && this.sentTodayJids.has(jid)) {
        recipients.push({
          index: i,
          to: rawTo,
          jid,
          text: rawText,
          status: "skipped",
          error: "sudah_dikirim_hari_ini",
          processedAt: this.nowFn(),
        });
        skipped += 1;
        continue;
      }

      recipients.push({
        index: i,
        to: rawTo,
        jid,
        text: rawText,
        status: "pending",
      });
    }

    const now = this.nowFn();
    const id = `blast_${this.dayKey.replace(/-/g, "")}_${crypto.randomBytes(3).toString("hex")}`;
    const name =
      (input.name ?? "").trim() || `Notif Kontrol ${this.dayKey}`;

    const pending = recipients.length - skipped;
    const job: BlastJobDetail & { skipIfPaused: boolean; dedupeSameDay: boolean } = {
      id,
      name,
      status: pending === 0 ? "completed" : "queued",
      createdAt: now,
      startedAt: pending === 0 ? now : null,
      finishedAt: pending === 0 ? now : null,
      minDelayMs,
      maxDelayMs,
      pauseEvery,
      batchPauseMs,
      total: recipients.length,
      pending,
      sent: 0,
      failed: 0,
      skipped,
      recipients,
      skipIfPaused,
      dedupeSameDay,
    };

    this.jobs.set(id, job);
    this.jobOrder.unshift(id);
    while (this.jobOrder.length > MAX_STORED_JOBS) {
      const oldest = this.jobOrder.pop();
      if (oldest && oldest !== this.activeJobId && !this.queue.includes(oldest)) {
        this.jobs.delete(oldest);
      }
    }

    if (pending > 0) {
      this.queue.push(id);
      this.logger.info(
        `Job blast "${name}" (${id}) masuk antrean: ${pending} target (${skipped} dilewati).`,
      );
      void this.processLoop();
    } else {
      this.logger.info(
        `Job blast "${name}" (${id}) selesai langsung (semua ${skipped} target dilewati).`,
      );
    }

    return this.toSummary(job);
  }

  listJobs(): BlastJobSummary[] {
    return this.jobOrder
      .map((id) => this.jobs.get(id))
      .filter((j): j is NonNullable<typeof j> => Boolean(j))
      .map((j) => this.toSummary(j));
  }

  getJob(id: string): BlastJobDetail | null {
    const job = this.jobs.get(id);
    if (!job) return null;
    return {
      ...this.toSummary(job),
      recipients: job.recipients.map((r) => ({ ...r })),
    };
  }

  cancelJob(id: string): { ok: boolean; status?: BlastJobStatus; error?: string } {
    const job = this.jobs.get(id);
    if (!job) {
      return { ok: false, error: "Job blast tidak ditemukan." };
    }
    if (job.status === "completed" || job.status === "cancelled" || job.status === "failed") {
      return { ok: false, status: job.status, error: `Job sudah berstatus ${job.status}.` };
    }

    job.status = "cancelled";
    job.finishedAt = this.nowFn();
    for (const r of job.recipients) {
      if (r.status === "pending") {
        r.status = "skipped";
        r.error = "dibatalkan";
        r.processedAt = job.finishedAt;
        job.pending = Math.max(0, job.pending - 1);
        job.skipped += 1;
      }
    }

    const qIdx = this.queue.indexOf(id);
    if (qIdx >= 0) {
      this.queue.splice(qIdx, 1);
    }

    if (this.activeJobId === id && this.activeSleepAbort) {
      this.activeSleepAbort();
    }

    this.logger.info(`Job blast "${job.name}" (${id}) dibatalkan.`);
    return { ok: true, status: job.status };
  }

  stopAll(): void {
    for (const id of [...this.queue]) {
      this.cancelJob(id);
    }
    if (this.activeJobId) {
      this.cancelJob(this.activeJobId);
    }
  }

  private toSummary(
    job: BlastJobDetail & { skipIfPaused: boolean; dedupeSameDay: boolean },
  ): BlastJobSummary {
    return {
      id: job.id,
      name: job.name,
      status: job.status,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      minDelayMs: job.minDelayMs,
      maxDelayMs: job.maxDelayMs,
      pauseEvery: job.pauseEvery,
      batchPauseMs: job.batchPauseMs,
      total: job.total,
      pending: job.pending,
      sent: job.sent,
      failed: job.failed,
      skipped: job.skipped,
    };
  }

  private sleepCancellable(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.activeSleepAbort = null;
        resolve();
      }, ms);
      this.activeSleepAbort = () => {
        clearTimeout(timer);
        this.activeSleepAbort = null;
        resolve();
      };
    });
  }

  private async processLoop(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.queue.length > 0) {
        const jobId = this.queue.shift()!;
        const job = this.jobs.get(jobId);
        if (!job || job.status !== "queued") continue;

        this.activeJobId = jobId;
        job.status = "running";
        job.startedAt = this.nowFn();

        let sentInThisJob = 0;

        for (const recipient of job.recipients) {
          if (job.status !== "running") break;
          if (recipient.status !== "pending") continue;

          this.rollDayIfNeeded();

          if (this.todaySentCount >= this.dailyLimit) {
            recipient.status = "skipped";
            recipient.error = "kuota_harian_penuh";
            recipient.processedAt = this.nowFn();
            job.pending = Math.max(0, job.pending - 1);
            job.skipped += 1;
            continue;
          }

          if (job.dedupeSameDay && this.sentTodayJids.has(recipient.jid)) {
            recipient.status = "skipped";
            recipient.error = "sudah_dikirim_hari_ini";
            recipient.processedAt = this.nowFn();
            job.pending = Math.max(0, job.pending - 1);
            job.skipped += 1;
            continue;
          }

          // Wait before sending (except for the very first message of the job)
          if (sentInThisJob > 0) {
            if (job.pauseEvery > 0 && sentInThisJob % job.pauseEvery === 0 && job.batchPauseMs > 0) {
              this.logger.info(
                `Job blast ${job.id}: jeda istirahat ${Math.round(job.batchPauseMs / 1000)}d setelah ${sentInThisJob} pesan.`,
              );
              await this.sleepCancellable(job.batchPauseMs);
            } else {
              const span = Math.max(0, job.maxDelayMs - job.minDelayMs);
              const delay = job.minDelayMs + (span > 0 ? Math.floor(Math.random() * span) : 0);
              await this.sleepCancellable(delay);
            }
          }

          if (job.status !== "running") break;

          try {
            const res = await this.sendFn(recipient.jid, recipient.text, {
              skipIfPaused: job.skipIfPaused,
            });
            recipient.processedAt = this.nowFn();
            job.pending = Math.max(0, job.pending - 1);

            if (res.ok) {
              recipient.status = "sent";
              recipient.messageId = res.messageId;
              job.sent += 1;
              sentInThisJob += 1;
              this.todaySentCount += 1;
              this.sentTodayJids.add(recipient.jid);
            } else if (res.skippedReason) {
              recipient.status = "skipped";
              recipient.error = res.skippedReason;
              job.skipped += 1;
            } else {
              recipient.status = "failed";
              recipient.error = res.error || "gagal_kirim";
              job.failed += 1;
            }
          } catch (err) {
            recipient.processedAt = this.nowFn();
            recipient.status = "failed";
            recipient.error = err instanceof Error ? err.message : String(err);
            job.pending = Math.max(0, job.pending - 1);
            job.failed += 1;
          }
        }

        if (job.status === "running") {
          job.status = "completed";
          job.finishedAt = this.nowFn();
          this.logger.info(
            `Job blast "${job.name}" (${job.id}) selesai: terkirim=${job.sent}, gagal=${job.failed}, dilewati=${job.skipped}.`,
          );
        }
        this.activeJobId = null;
      }
    } finally {
      this.activeJobId = null;
      this.isProcessing = false;
    }
  }
}

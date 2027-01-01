import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import QRCode from "qrcode";
import { toWhatsAppJid } from "./config.js";
import type {
  ChatDirection,
  OpenClawLogger,
  PartialAccountConfig,
  WebUiConfig,
  WhatsAppGuardAccountConfig,
} from "./types.js";
import { WebAuthManager } from "./web-auth.js";
import { renderDashboardHtml } from "./web-ui.js";
import type { WhatsAppGuardClient } from "./whatsapp-client.js";

export interface WebDashboardController {
  getClient: () => WhatsAppGuardClient;
  getConfig: () => WhatsAppGuardAccountConfig;
  updateConfig: (
    partial: PartialAccountConfig,
  ) => Promise<WhatsAppGuardAccountConfig>;
  configFilePath?: string;
}

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const MAX_PERSONALITY_FILE_BYTES = 128 * 1024; // 128 KB
const SESSION_COOKIE_NAME = "wa_guard_session";

interface PersonalityFileMeta {
  name: string;
  label: string;
  description: string;
}

const ALLOWED_PERSONALITY_FILES: readonly PersonalityFileMeta[] = [
  {
    name: "SOUL.md",
    label: "SOUL.md",
    description: "Kepribadian, nada bicara, dan batasan perilaku AI agent.",
  },
  {
    name: "IDENTITY.md",
    label: "IDENTITY.md",
    description: "Nama, peran, dan identitas dasar agent.",
  },
  {
    name: "USER.md",
    label: "USER.md",
    description: "Profil bisnis/klinik, jadwal, dan info penting pengguna.",
  },
  {
    name: "AGENTS.md",
    label: "AGENTS.md",
    description: "SOP operasional dan panduan kerja agent.",
  },
  {
    name: "TOOLS.md",
    label: "TOOLS.md",
    description: "Catatan penggunaan tools dan integrasi.",
  },
  {
    name: "MEMORY.md",
    label: "MEMORY.md",
    description: "Ringkasan memori jangka panjang agent.",
  },
];

const ALLOWED_PERSONALITY_SET = new Set(
  ALLOWED_PERSONALITY_FILES.map((f) => f.name),
);

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function buildSessionCookie(token: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders?: Record<string, string>,
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...(extraHeaders ?? {}),
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Request body terlalu besar (maks 1 MB).");
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (!raw) return {};

  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Body harus berupa JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class WebDashboardServer {
  private webConfig: WebUiConfig;
  private readonly controller: WebDashboardController;
  private readonly logger: OpenClawLogger;
  private auth: WebAuthManager;
  private server: http.Server | null = null;
  private listeningPort: number | null = null;

  constructor(options: {
    webConfig: WebUiConfig;
    controller: WebDashboardController;
    logger?: OpenClawLogger;
  }) {
    this.webConfig = { ...options.webConfig };
    this.controller = options.controller;
    this.auth = new WebAuthManager(options.webConfig.authFilePath);
    this.logger = options.logger ?? {
      info: (msg, meta) => console.log(`[wa-guard:web] ${msg}`, meta ?? ""),
      warn: (msg, meta) => console.warn(`[wa-guard:web] ${msg}`, meta ?? ""),
      error: (msg, meta) => console.error(`[wa-guard:web] ${msg}`, meta ?? ""),
    };
  }

  getUrl(): string {
    const host =
      this.webConfig.host === "0.0.0.0" ? "127.0.0.1" : this.webConfig.host;
    const port = this.listeningPort ?? this.webConfig.port;
    return `http://${host}:${port}`;
  }

  getPort(): number | null {
    return this.listeningPort;
  }

  getBootstrapCode(): string | null {
    return this.auth.getBootstrapCode();
  }

  /**
   * Immediately applies updated Web UI security settings (token rotation, auth store path)
   * and reports whether listener settings (enabled/host/port) require a restart.
   */
  applyWebConfig(nextWebConfig: WebUiConfig): { restartRequired: boolean } {
    const prev = this.webConfig;
    const listenerChanged =
      prev.enabled !== nextWebConfig.enabled ||
      prev.host !== nextWebConfig.host ||
      prev.port !== nextWebConfig.port;

    const authPathChanged = prev.authFilePath !== nextWebConfig.authFilePath;
    this.webConfig = { ...nextWebConfig };

    if (authPathChanged) {
      this.auth = new WebAuthManager(nextWebConfig.authFilePath);
      const code = this.auth.getBootstrapCode();
      if (code) {
        this.logger.info(`Kode Setup Admin baru (sekali pakai): ${code}`);
      }
    }

    return { restartRequired: listenerChanged };
  }

  async start(): Promise<string> {
    if (this.server) return this.getUrl();

    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error("Web API error", { error: message });
        if (!res.headersSent) {
          sendJson(res, 500, { ok: false, error: message });
        }
      });
    });

    await new Promise<void>((resolve, reject) => {
      const srv = this.server!;
      srv.once("error", reject);
      srv.listen(this.webConfig.port, this.webConfig.host, () => {
        srv.removeListener("error", reject);
        const addr = srv.address();
        if (addr && typeof addr === "object") {
          this.listeningPort = addr.port;
        }
        resolve();
      });
    });

    const url = this.getUrl();
    this.logger.info(`Web Dashboard aktif di ${url}`);
    const bootstrapCode = this.auth.getBootstrapCode();
    if (bootstrapCode) {
      this.logger.info(
        `Belum ada akun admin. Gunakan Kode Setup sekali pakai berikut di browser: ${bootstrapCode}`,
      );
    }
    return url;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.listeningPort = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
    this.logger.info("Web Dashboard dihentikan.");
  }

  private extractRequestToken(req: IncomingMessage, url: URL): string | null {
    const authHeader = req.headers.authorization ?? "";
    if (authHeader.startsWith("Bearer ")) {
      return authHeader.slice(7).trim() || null;
    }

    const headerToken = req.headers["x-wa-guard-token"];
    if (typeof headerToken === "string" && headerToken.trim()) {
      return headerToken.trim();
    }

    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      return cookies[SESSION_COOKIE_NAME];
    }

    const queryToken = url.searchParams.get("token");
    if (queryToken && queryToken.trim()) {
      return queryToken.trim();
    }

    return null;
  }

  private getEffectiveStaticToken(): string {
    const live = this.controller.getConfig()?.webUi?.authToken;
    return (live ?? this.webConfig.authToken ?? "").trim();
  }

  private resolveWorkspaceDir(scope: "cs" | "admin" = "cs"): string {
    const liveWeb = this.controller.getConfig()?.webUi;
    const configured =
      scope === "admin"
        ? (liveWeb?.adminWorkspaceDir ?? this.webConfig.adminWorkspaceDir ?? "").trim()
        : (liveWeb?.workspaceDir ?? this.webConfig.workspaceDir ?? "").trim();
    if (configured) {
      return path.resolve(configured);
    }
    return path.join(os.homedir(), ".openclaw", "workspace");
  }

  private resolvePersonalityFilePath(
    fileName: string,
    scope: "cs" | "admin" = "cs",
  ): {
    workspaceDir: string;
    filePath: string;
    meta: PersonalityFileMeta;
  } | null {
    const cleanName = fileName.trim();
    if (
      !ALLOWED_PERSONALITY_SET.has(cleanName) ||
      path.basename(cleanName) !== cleanName
    ) {
      return null;
    }
    const workspaceDir = this.resolveWorkspaceDir(scope);
    const filePath = path.resolve(workspaceDir, cleanName);
    if (!filePath.startsWith(workspaceDir + path.sep)) {
      return null;
    }
    const meta = ALLOWED_PERSONALITY_FILES.find((f) => f.name === cleanName)!;
    return { workspaceDir, filePath, meta };
  }

  private getAuthContext(
    req: IncomingMessage,
    url: URL,
  ): { authenticated: boolean; username: string | null } {
    const reqToken = this.extractRequestToken(req, url);

    // 1. Live static API token (reflects token rotation immediately)
    const staticToken = this.getEffectiveStaticToken();
    if (
      staticToken &&
      reqToken &&
      timingSafeEqualString(reqToken, staticToken)
    ) {
      return { authenticated: true, username: "api-token" };
    }

    // 2. Account session token (cookie or Bearer)
    const session = this.auth.verifySession(reqToken);
    if (session) {
      return { authenticated: true, username: session.username };
    }

    return { authenticated: false, username: null };
  }

  private async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const method = (req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = url.pathname;

    // Serve the single-page dashboard HTML at root
    if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      const html = renderDashboardHtml({
        authRequired: true,
      });
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(html);
      return;
    }

    if (!pathname.startsWith("/api/")) {
      sendJson(res, 404, { ok: false, error: "Not found" });
      return;
    }

    // Public authentication endpoints (must work before login)
    if (method === "GET" && pathname === "/api/auth/status") {
      const ctx = this.getAuthContext(req, url);
      sendJson(res, 200, {
        ok: true,
        needsSetup: !this.auth.hasAccount(),
        authenticated: ctx.authenticated,
        username: ctx.username,
      });
      return;
    }

    if (method === "POST" && pathname === "/api/auth/setup") {
      if (this.auth.hasAccount()) {
        sendJson(res, 409, {
          ok: false,
          error: "Akun admin sudah dibuat. Silakan login.",
        });
        return;
      }
      const body = await readJsonBody(req);
      const setupCode = String(
        body.setupCode ?? body.bootstrapCode ?? "",
      ).trim();

      // Require single-use bootstrap code printed in server logs (prevents unauthenticated takeover)
      if (!this.auth.verifyBootstrapCode(setupCode)) {
        sendJson(res, 401, {
          ok: false,
          error:
            "Kode setup tidak valid. Lihat Kode Setup sekali pakai di log terminal server.",
        });
        return;
      }

      const username = String(body.username ?? "");
      const password = String(body.password ?? "");
      try {
        const created = await this.auth.setupAccount(username, password);
        sendJson(
          res,
          200,
          { ok: true, username: created.username, token: created.token },
          { "Set-Cookie": buildSessionCookie(created.token, 7 * 24 * 3600) },
        );
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    if (method === "POST" && pathname === "/api/auth/login") {
      if (!this.auth.hasAccount()) {
        sendJson(res, 400, {
          ok: false,
          error: "Belum ada akun. Buat akun admin terlebih dahulu.",
        });
        return;
      }
      const body = await readJsonBody(req);
      const username = String(body.username ?? "");
      const password = String(body.password ?? "");
      const sourceKey = req.socket.remoteAddress ?? "local";
      const result = await this.auth.login(username, password, sourceKey);
      if (!result.ok) {
        if (result.rateLimited) {
          sendJson(
            res,
            429,
            {
              ok: false,
              error: `Terlalu banyak percobaan login. Coba lagi dalam ${result.retryAfterSec ?? 30} detik.`,
            },
            { "Retry-After": String(result.retryAfterSec ?? 30) },
          );
          return;
        }
        sendJson(res, 401, {
          ok: false,
          error: "Username atau password salah.",
        });
        return;
      }
      sendJson(
        res,
        200,
        { ok: true, username: result.username, token: result.token },
        { "Set-Cookie": buildSessionCookie(result.token, 7 * 24 * 3600) },
      );
      return;
    }

    if (method === "POST" && pathname === "/api/auth/logout") {
      const token = this.extractRequestToken(req, url);
      this.auth.logout(token);
      sendJson(
        res,
        200,
        { ok: true },
        { "Set-Cookie": buildSessionCookie("", 0) },
      );
      return;
    }

    const authCtx = this.getAuthContext(req, url);
    if (!authCtx.authenticated) {
      sendJson(res, 401, {
        ok: false,
        needsSetup: !this.auth.hasAccount(),
        error: "Unauthorized. Silakan login terlebih dahulu.",
      });
      return;
    }

    const client = this.controller.getClient();

    // Auth check
    if (method === "GET" && pathname === "/api/auth/check") {
      sendJson(res, 200, {
        ok: true,
        authRequired: true,
        username: authCtx.username,
      });
      return;
    }

    // Status & monitoring
    if (method === "GET" && pathname === "/api/status") {
      sendJson(res, 200, {
        ok: true,
        status: client.getStatus(),
        dbStats: client.chatStore.getStats(),
        serverTime: Date.now(),
        configFilePath: this.controller.configFilePath ?? null,
      });
      return;
    }

    // QR Code SVG + connection state
    if (method === "GET" && pathname === "/api/qr") {
      const qrState = client.getQrState();
      let qrSvg: string | null = null;
      if (qrState.qr) {
        qrSvg = await QRCode.toString(qrState.qr, {
          type: "svg",
          margin: 2,
          width: 260,
        });
      }
      sendJson(res, 200, {
        ok: true,
        ...qrState,
        qrSvg,
      });
      return;
    }

    // Connection controls
    if (method === "POST" && pathname === "/api/connection/connect") {
      await client.start();
      sendJson(res, 200, { ok: true, status: client.getStatus() });
      return;
    }

    if (method === "POST" && pathname === "/api/connection/disconnect") {
      await client.disconnect();
      sendJson(res, 200, { ok: true, status: client.getStatus() });
      return;
    }

    if (method === "POST" && pathname === "/api/connection/reconnect") {
      await client.reconnect();
      sendJson(res, 200, { ok: true, status: client.getStatus() });
      return;
    }

    if (method === "POST" && pathname === "/api/connection/logout") {
      await client.resetAuthAndReconnect();
      sendJson(res, 200, { ok: true, status: client.getStatus() });
      return;
    }

    // Live & persisted SQLite activity logs (supports keyset pagination)
    if (method === "GET" && pathname === "/api/logs") {
      const t0 = performance.now();
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 100) || 100, 1), 200);
      const level = url.searchParams.get("level")?.trim() || undefined;
      const search = url.searchParams.get("search")?.trim() || undefined;
      const beforeIdRaw = url.searchParams.get("beforeId");
      const beforeId = beforeIdRaw ? Number(beforeIdRaw) : undefined;
      const fetched = client.getRecentLogs(limit + 1, {
        level,
        search,
        beforeId: Number.isFinite(beforeId) ? beforeId : undefined,
      });
      const hasNext = fetched.length > limit;
      const logs = hasNext ? fetched.slice(0, limit) : fetched;
      const nextCursor = hasNext ? (logs[logs.length - 1]?.id ?? null) : null;
      const queryMs = Math.round((performance.now() - t0) * 100) / 100;
      sendJson(res, 200, {
        ok: true,
        logs,
        hasNext,
        hasPrev: Boolean(beforeId),
        nextCursor,
        queryMs,
      });
      return;
    }

    // Handover controls
    if (method === "GET" && pathname === "/api/handover") {
      sendJson(res, 200, {
        ok: true,
        pausedChats: client.handover.listPaused(),
      });
      return;
    }

    if (method === "POST" && pathname === "/api/handover/pause") {
      const body = await readJsonBody(req);
      const target = String(body.to ?? body.jid ?? "").trim();
      if (!target) {
        sendJson(res, 400, { ok: false, error: "Field 'to' wajib diisi." });
        return;
      }
      const durationMinutes =
        typeof body.durationMinutes === "number"
          ? body.durationMinutes
          : undefined;
      const permanent = Boolean(body.permanent);
      const entry = client.handover.pauseChat(toWhatsAppJid(target), {
        reason: "api",
        permanent,
        durationMinutes,
      });
      sendJson(res, 200, { ok: true, entry });
      return;
    }

    if (method === "POST" && pathname === "/api/handover/resume") {
      const body = await readJsonBody(req);
      const target = String(body.to ?? body.jid ?? "").trim();
      if (!target) {
        sendJson(res, 400, { ok: false, error: "Field 'to' wajib diisi." });
        return;
      }
      const resumed = client.handover.resumeChat(toWhatsAppJid(target));
      sendJson(res, 200, { ok: true, resumed });
      return;
    }

    if (method === "POST" && pathname === "/api/chats/unread") {
      const body = await readJsonBody(req);
      const target = String(body.to ?? body.jid ?? "").trim();
      if (!target) {
        sendJson(res, 400, { ok: false, error: "Field 'to' wajib diisi." });
        return;
      }
      const result = await client.markChatUnread(target);
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    // Test send message
    if (method === "POST" && pathname === "/api/send") {
      const body = await readJsonBody(req);
      const target = String(body.to ?? "").trim();
      const text = String(body.text ?? "").trim();
      if (!target || !text) {
        sendJson(res, 400, {
          ok: false,
          error: "Field 'to' dan 'text' wajib diisi.",
        });
        return;
      }
      const result = await client.sendGuardedText(target, text, {
        bypassHandoverCheck: Boolean(body.bypassHandoverCheck),
      });
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    // Queued Blast / Notif Kontrol API (anti-ban jitter + daily quota + same-day dedupe)
    if (method === "GET" && pathname === "/api/blast") {
      sendJson(res, 200, {
        ok: true,
        quota: client.blastQueue.getQuotaStats(),
        jobs: client.blastQueue.listJobs(),
      });
      return;
    }

    if (method === "POST" && pathname === "/api/blast") {
      const body = await readJsonBody(req);
      try {
        const job = client.blastQueue.enqueue({
          name: typeof body.name === "string" ? body.name : undefined,
          template: typeof body.template === "string" ? body.template : undefined,
          recipients: Array.isArray(body.recipients)
            ? (body.recipients as Array<{
                to: string;
                text?: string;
                vars?: Record<string, string | number | boolean | null | undefined>;
              }>)
            : [],
          minDelayMs:
            typeof body.minDelayMs === "number" ? body.minDelayMs : undefined,
          maxDelayMs:
            typeof body.maxDelayMs === "number" ? body.maxDelayMs : undefined,
          pauseEvery:
            typeof body.pauseEvery === "number" ? body.pauseEvery : undefined,
          batchPauseMs:
            typeof body.batchPauseMs === "number" ? body.batchPauseMs : undefined,
          dedupeSameDay:
            typeof body.dedupeSameDay === "boolean"
              ? body.dedupeSameDay
              : undefined,
          skipIfPaused:
            typeof body.skipIfPaused === "boolean"
              ? body.skipIfPaused
              : undefined,
        });
        const avgDelaySec = Math.round((job.minDelayMs + job.maxDelayMs) / 2000);
        sendJson(res, 202, {
          ok: true,
          job,
          quota: client.blastQueue.getQuotaStats(),
          estimatedSeconds: job.pending > 1 ? (job.pending - 1) * avgDelaySec : 0,
        });
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    const blastCancelMatch = pathname.match(/^\/api\/blast\/([a-zA-Z0-9_-]+)\/cancel$/);
    if (method === "POST" && blastCancelMatch) {
      const jobId = blastCancelMatch[1]!;
      const result = client.blastQueue.cancelJob(jobId);
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    const blastDetailMatch = pathname.match(/^\/api\/blast\/([a-zA-Z0-9_-]+)$/);
    if (method === "GET" && blastDetailMatch) {
      const jobId = blastDetailMatch[1]!;
      const job = client.blastQueue.getJob(jobId);
      if (!job) {
        sendJson(res, 404, { ok: false, error: "Job blast tidak ditemukan." });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        job,
        quota: client.blastQueue.getQuotaStats(),
      });
      return;
    }

    // OpenClaw Workspace Personality Files (strict allowlist only, supports scope=cs|admin)
    if (method === "GET" && pathname === "/api/workspace/files") {
      const scope: "cs" | "admin" =
        url.searchParams.get("scope") === "admin" ? "admin" : "cs";
      const workspaceDir = this.resolveWorkspaceDir(scope);
      const dirExists = fs.existsSync(workspaceDir);
      const files = ALLOWED_PERSONALITY_FILES.map((meta) => {
        const filePath = path.resolve(workspaceDir, meta.name);
        let exists = false;
        let sizeBytes = 0;
        let updatedAt: number | null = null;
        if (dirExists && fs.existsSync(filePath)) {
          try {
            const st = fs.statSync(filePath);
            if (st.isFile()) {
              exists = true;
              sizeBytes = st.size;
              updatedAt = st.mtimeMs;
            }
          } catch {
            // ignore stat error
          }
        }
        return {
          ...meta,
          exists,
          sizeBytes,
          updatedAt,
        };
      });
      const liveCfg = this.controller.getConfig();
      sendJson(res, 200, {
        ok: true,
        scope,
        agentId:
          scope === "admin"
            ? liveCfg?.openclawGateway?.adminAgentId || "main"
            : liveCfg?.openclawGateway?.agentId || "cs",
        workspaceDir,
        dirExists,
        files,
      });
      return;
    }

    if (method === "GET" && pathname === "/api/workspace/file") {
      const scope: "cs" | "admin" =
        url.searchParams.get("scope") === "admin" ? "admin" : "cs";
      const name = url.searchParams.get("name") ?? "";
      const resolved = this.resolvePersonalityFilePath(name, scope);
      if (!resolved) {
        sendJson(res, 400, {
          ok: false,
          error:
            "Nama file tidak diizinkan. Hanya file personality OpenClaw (SOUL.md, IDENTITY.md, USER.md, AGENTS.md, TOOLS.md, MEMORY.md).",
        });
        return;
      }

      let exists = false;
      let content = "";
      let updatedAt: number | null = null;
      if (fs.existsSync(resolved.filePath)) {
        const st = fs.statSync(resolved.filePath);
        if (st.isFile()) {
          exists = true;
          updatedAt = st.mtimeMs;
          content = fs
            .readFileSync(resolved.filePath, "utf-8")
            .slice(0, MAX_PERSONALITY_FILE_BYTES);
        }
      }
      sendJson(res, 200, {
        ok: true,
        scope,
        workspaceDir: resolved.workspaceDir,
        name: resolved.meta.name,
        description: resolved.meta.description,
        exists,
        updatedAt,
        content,
      });
      return;
    }

    if (method === "PUT" && pathname === "/api/workspace/file") {
      const body = await readJsonBody(req);
      const scope: "cs" | "admin" = body.scope === "admin" ? "admin" : "cs";
      const name = String(body.name ?? "");
      const content = String(body.content ?? "");
      const resolved = this.resolvePersonalityFilePath(name, scope);
      if (!resolved) {
        sendJson(res, 400, {
          ok: false,
          error:
            "Nama file tidak diizinkan. Hanya file personality OpenClaw yang dapat diubah.",
        });
        return;
      }
      const byteLength = Buffer.byteLength(content, "utf-8");
      if (byteLength > MAX_PERSONALITY_FILE_BYTES) {
        sendJson(res, 400, {
          ok: false,
          error: "Ukuran file melebihi batas maksimal 128 KB.",
        });
        return;
      }

      fs.mkdirSync(resolved.workspaceDir, { recursive: true });
      const tmpPath = `${resolved.filePath}.tmp`;
      fs.writeFileSync(tmpPath, content, "utf-8");
      fs.renameSync(tmpPath, resolved.filePath);
      const st = fs.statSync(resolved.filePath);

      sendJson(res, 200, {
        ok: true,
        scope,
        name: resolved.meta.name,
        workspaceDir: resolved.workspaceDir,
        sizeBytes: st.size,
        updatedAt: st.mtimeMs,
        message: `${resolved.meta.name} (${scope}) berhasil disimpan.`,
      });
      return;
    }

    // Configuration GET / PUT
    if (method === "GET" && pathname === "/api/config") {
      sendJson(res, 200, {
        ok: true,
        config: this.controller.getConfig(),
        configFilePath: this.controller.configFilePath ?? null,
      });
      return;
    }

    if (method === "PUT" && pathname === "/api/config") {
      const body = (await readJsonBody(req)) as PartialAccountConfig;
      const updated = await this.controller.updateConfig(body);
      const { restartRequired } = this.applyWebConfig(updated.webUi);
      sendJson(res, 200, {
        ok: true,
        config: updated,
        restartRequired,
        message: restartRequired
          ? "Konfigurasi disimpan. Perubahan host/port/status Web UI membutuhkan restart layanan."
          : "Konfigurasi disimpan dan diterapkan.",
      });
      return;
    }

    // SQLite Database endpoints (strictly scoped to client.accountId)
    if (method === "GET" && pathname === "/api/db/stats") {
      sendJson(res, 200, {
        ok: true,
        stats: client.chatStore.getStats(client.accountId),
      });
      return;
    }

    if (method === "GET" && pathname === "/api/db/chats") {
      const limit = Number(url.searchParams.get("limit") ?? 100) || 100;
      sendJson(res, 200, {
        ok: true,
        chats: client.chatStore.listChats(limit, client.accountId),
      });
      return;
    }

    if (method === "GET" && pathname === "/api/db/messages") {
      const chatJidParam = url.searchParams.get("chatJid")?.trim();
      const senderPhone = url.searchParams.get("senderPhone")?.trim() || undefined;
      const directionParam = url.searchParams.get("direction")?.trim();
      const search = url.searchParams.get("search")?.trim() || undefined;
      const limit = Number(url.searchParams.get("limit") ?? 50) || 50;
      const offset = Number(url.searchParams.get("offset") ?? 0) || 0;
      const beforeIdRaw = url.searchParams.get("beforeId");
      const afterIdRaw = url.searchParams.get("afterId");
      const beforeId = beforeIdRaw ? Number(beforeIdRaw) : undefined;
      const afterId = afterIdRaw ? Number(afterIdRaw) : undefined;
      const skipCount = url.searchParams.get("skipCount") === "1";

      const filter = {
        accountId: client.accountId,
        chatJid: chatJidParam ? toWhatsAppJid(chatJidParam) : undefined,
        senderPhone,
        direction: directionParam
          ? (directionParam as ChatDirection)
          : undefined,
        search,
        beforeId: Number.isFinite(beforeId) ? beforeId : undefined,
        afterId: Number.isFinite(afterId) ? afterId : undefined,
        limit,
        offset,
      };

      const page = client.chatStore.getHistoryPage(filter);
      const total = skipCount
        ? undefined
        : client.chatStore.countHistory(filter);

      sendJson(res, 200, {
        ok: true,
        total,
        limit,
        offset,
        hasNext: page.hasNext,
        hasPrev: page.hasPrev,
        nextCursor: page.nextCursor,
        prevCursor: page.prevCursor,
        queryMs: page.queryMs,
        messages: page.messages,
      });
      return;
    }

    if (method === "POST" && pathname === "/api/db/query") {
      const body = await readJsonBody(req);
      const preset = String(body.preset ?? "") as
        | "recent_messages"
        | "top_chats"
        | "handover_triggers"
        | "direction_summary"
        | "recent_logs"
        | "error_logs";
      const limit = typeof body.limit === "number" ? body.limit : 50;
      try {
        const result = client.chatStore.runInspectionPreset(
          preset,
          client.accountId,
          limit,
        );
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    if (method === "GET" && pathname === "/api/db/export") {
      const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
      const chatJidParam = url.searchParams.get("chatJid")?.trim();
      const limit = Number(url.searchParams.get("limit") ?? 5000) || 5000;
      const filter = {
        accountId: client.accountId,
        chatJid: chatJidParam ? toWhatsAppJid(chatJidParam) : undefined,
        limit,
      };

      const stamp = new Date().toISOString().slice(0, 10);
      if (format === "json") {
        const data = client.chatStore.getHistory(filter);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="wa-guard-chats-${stamp}.json"`,
        });
        res.end(JSON.stringify(data, null, 2));
        return;
      }

      const csv = client.chatStore.exportCsv(filter);
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="wa-guard-chats-${stamp}.csv"`,
      });
      res.end(csv);
      return;
    }

    sendJson(res, 404, { ok: false, error: `Unknown API route: ${method} ${pathname}` });
  }
}

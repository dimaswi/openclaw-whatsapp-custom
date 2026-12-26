import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

interface StoredAuthUser {
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

interface StoredAuthFile {
  version: 1;
  user: StoredAuthUser;
}

interface ActiveSession {
  username: string;
  createdAt: number;
  expiresAt: number;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, "hex");
  const b = Buffer.from(bHex, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export class WebAuthManager {
  private readonly filePath: string;
  private user: StoredAuthUser | null = null;
  private bootstrapCode: string | null = null;
  private readonly sessions = new Map<string, ActiveSession>();

  constructor(filePath = "./data/web-auth.json") {
    this.filePath = filePath;
    this.load();
    if (!this.user) {
      this.bootstrapCode = crypto.randomBytes(12).toString("hex");
    }
  }

  getBootstrapCode(): string | null {
    return this.user ? null : this.bootstrapCode;
  }

  verifyBootstrapCode(candidate: string | null | undefined): boolean {
    if (this.user || !this.bootstrapCode || !candidate) return false;
    const trimmed = candidate.trim();
    const a = Buffer.from(trimmed, "utf-8");
    const b = Buffer.from(this.bootstrapCode, "utf-8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private load(): void {
    if (!this.filePath || this.filePath === ":memory:") return;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<StoredAuthFile>;
      if (
        parsed.user &&
        typeof parsed.user.username === "string" &&
        typeof parsed.user.salt === "string" &&
        typeof parsed.user.passwordHash === "string"
      ) {
        this.user = parsed.user;
      }
    } catch {
      this.user = null;
    }
  }

  private save(): void {
    if (!this.filePath || this.filePath === ":memory:" || !this.user) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payload: StoredAuthFile = {
      version: 1,
      user: this.user,
    };
    fs.writeFileSync(this.filePath, `${JSON.stringify(payload, null, 2)}\n`, {
      encoding: "utf-8",
      mode: 0o600,
    });
  }

  hasAccount(): boolean {
    return this.user !== null;
  }

  setupAccount(
    usernameInput: string,
    password: string,
  ): { username: string; token: string } {
    if (this.user) {
      throw new Error("Akun admin sudah terdaftar.");
    }

    const username = usernameInput.trim();
    if (username.length < 3 || username.length > 48) {
      throw new Error("Username harus 3–48 karakter.");
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
      throw new Error(
        "Username hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung.",
      );
    }
    if (password.length < 6) {
      throw new Error("Password minimal 6 karakter.");
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(password, salt);
    this.user = {
      username,
      salt,
      passwordHash,
      createdAt: Date.now(),
    };
    this.bootstrapCode = null;
    this.save();

    const token = this.createSession(username);
    return { username, token };
  }

  login(
    usernameInput: string,
    password: string,
  ): { username: string; token: string } | null {
    if (!this.user) return null;
    const username = usernameInput.trim();
    if (username.toLowerCase() !== this.user.username.toLowerCase()) {
      return null;
    }
    const candidateHash = hashPassword(password, this.user.salt);
    if (!timingSafeEqualHex(candidateHash, this.user.passwordHash)) {
      return null;
    }
    const token = this.createSession(this.user.username);
    return { username: this.user.username, token };
  }

  verifySession(token: string | null | undefined): { username: string } | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      this.sessions.delete(token);
      return null;
    }
    return { username: session.username };
  }

  logout(token: string | null | undefined): void {
    if (token) {
      this.sessions.delete(token);
    }
  }

  private createSession(username: string): string {
    // Prune expired sessions
    const now = Date.now();
    for (const [k, s] of this.sessions.entries()) {
      if (now > s.expiresAt) this.sessions.delete(k);
    }
    const token = crypto.randomBytes(32).toString("hex");
    this.sessions.set(token, {
      username,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    return token;
  }
}

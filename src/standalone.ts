import fs from "node:fs";
import path from "node:path";
import { resolveAccountConfig } from "./config.js";
import type { PartialAccountConfig } from "./types.js";
import { WhatsAppGuardClient } from "./whatsapp-client.js";

/**
 * Standalone runner for local testing & QR pairing without needing OpenClaw Gateway.
 * Reads optional `./config.local.json` if present, otherwise uses safe defaults.
 */
async function main(): Promise<void> {
  const localConfigPath = path.resolve(process.cwd(), "config.local.json");
  let rawConfig: PartialAccountConfig | undefined;

  if (fs.existsSync(localConfigPath)) {
    const content = fs.readFileSync(localConfigPath, "utf-8");
    rawConfig = JSON.parse(content) as PartialAccountConfig;
    console.log(`[wa-guard] Memuat konfigurasi dari ${localConfigPath}`);
  } else {
    console.log(
      "[wa-guard] Menggunakan konfigurasi default (buat config.local.json untuk kustomisasi).",
    );
  }

  const config = resolveAccountConfig(rawConfig);
  const client = new WhatsAppGuardClient({
    accountId: "default",
    config,
  });

  const shutdown = async () => {
    console.log("\n[wa-guard] Menghentikan layanan...");
    await client.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await client.start();
}

main().catch((err) => {
  console.error("[wa-guard] Fatal error:", err);
  process.exit(1);
});

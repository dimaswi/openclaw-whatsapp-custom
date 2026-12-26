import fs from "node:fs";
import path from "node:path";
import { resolveAccountConfig } from "./config.js";
import type { PartialAccountConfig, WhatsAppGuardAccountConfig } from "./types.js";
import { WebDashboardServer } from "./web-server.js";
import { WhatsAppGuardClient } from "./whatsapp-client.js";

/**
 * Standalone runner for local testing, QR pairing, and built-in Web Control Panel
 * without needing OpenClaw Gateway.
 * Reads optional `./config.local.json` if present, otherwise uses safe defaults.
 */
async function main(): Promise<void> {
  const localConfigPath = path.resolve(
    process.cwd(),
    process.env.WA_GUARD_CONFIG_PATH || "config.local.json",
  );
  let rawConfig: PartialAccountConfig = {};

  if (fs.existsSync(localConfigPath)) {
    const content = fs.readFileSync(localConfigPath, "utf-8");
    rawConfig = JSON.parse(content) as PartialAccountConfig;
    console.log(`[wa-guard] Memuat konfigurasi dari ${localConfigPath}`);
  } else {
    console.log(
      "[wa-guard] Menggunakan konfigurasi default (buat config.local.json atau atur lewat Web UI).",
    );
  }

  // Enable Web UI by default in standalone mode unless explicitly disabled
  const initialRaw: PartialAccountConfig = {
    ...rawConfig,
    webUi: {
      enabled: true,
      configFilePath: localConfigPath,
      ...(rawConfig.webUi ?? {}),
    },
  };

  let activeConfig: WhatsAppGuardAccountConfig = resolveAccountConfig(initialRaw);
  let client = new WhatsAppGuardClient({
    accountId: "default",
    config: activeConfig,
  });

  let webServer: WebDashboardServer | null = null;
  if (activeConfig.webUi.enabled) {
    webServer = new WebDashboardServer({
      webConfig: activeConfig.webUi,
      controller: {
        getClient: () => client,
        getConfig: () => activeConfig,
        configFilePath: localConfigPath,
        updateConfig: async (partial: PartialAccountConfig) => {
          const merged = resolveAccountConfig({
            ...activeConfig,
            ...partial,
            group: { ...activeConfig.group, ...(partial.group ?? {}) },
            chatStore: { ...activeConfig.chatStore, ...(partial.chatStore ?? {}) },
            webUi: { ...activeConfig.webUi, ...(partial.webUi ?? {}) },
            openclawGateway: {
              ...activeConfig.openclawGateway,
              ...(partial.openclawGateway ?? {}),
            },
            handover: { ...activeConfig.handover, ...(partial.handover ?? {}) },
            antiSpam: { ...activeConfig.antiSpam, ...(partial.antiSpam ?? {}) },
            autoReply: { ...activeConfig.autoReply, ...(partial.autoReply ?? {}) },
          });

          fs.mkdirSync(path.dirname(localConfigPath), { recursive: true });
          fs.writeFileSync(
            localConfigPath,
            `${JSON.stringify(merged, null, 2)}\n`,
            "utf-8",
          );

          const prevClient = client;
          activeConfig = merged;
          await prevClient.stop();

          client = new WhatsAppGuardClient({
            accountId: "default",
            config: activeConfig,
          });
          if (activeConfig.enabled) {
            void client.start().catch((err) => {
              console.error("[wa-guard] Gagal start ulang client:", err);
            });
          }
          return activeConfig;
        },
      },
    });
    const url = await webServer.start();
    console.log(`[wa-guard] Buka Web Control Panel di: ${url}`);
  }

  const shutdown = async () => {
    console.log("\n[wa-guard] Menghentikan layanan...");
    if (webServer) {
      await webServer.stop();
    }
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

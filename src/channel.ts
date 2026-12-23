import { resolveAccountConfig } from "./config.js";
import type {
  InboundMessageContext,
  OpenClawConfig,
  OpenClawPluginApi,
  PartialAccountConfig,
  ReplyGenerator,
} from "./types.js";
import { WhatsAppGuardClient } from "./whatsapp-client.js";

export const CHANNEL_ID = "whatsapp-guard";

export class ChannelManager {
  private readonly clients = new Map<string, WhatsAppGuardClient>();
  private readonly api: OpenClawPluginApi;

  constructor(api: OpenClawPluginApi) {
    this.api = api;
  }

  listAccountIds(cfg?: OpenClawConfig): string[] {
    const section = cfg?.channels?.[CHANNEL_ID] as
      | { accounts?: Record<string, unknown> }
      | undefined;
    if (section?.accounts && Object.keys(section.accounts).length > 0) {
      return Object.keys(section.accounts);
    }
    return ["default"];
  }

  resolveAccount(cfg: OpenClawConfig | undefined, accountId?: string) {
    const section = (cfg?.channels?.[CHANNEL_ID] ?? {}) as PartialAccountConfig & {
      defaultAccount?: string;
      accounts?: Record<string, PartialAccountConfig>;
    };
    const resolvedId = accountId || section.defaultAccount || "default";
    const accountRaw = section.accounts?.[resolvedId] ?? section;
    return {
      accountId: resolvedId,
      config: resolveAccountConfig(accountRaw),
    };
  }

  getClient(accountId = "default"): WhatsAppGuardClient | undefined {
    return this.clients.get(accountId);
  }

  getAllClients(): WhatsAppGuardClient[] {
    return Array.from(this.clients.values());
  }

  async startAccount(
    cfg: OpenClawConfig | undefined,
    accountId = "default",
  ): Promise<WhatsAppGuardClient> {
    const existing = this.clients.get(accountId);
    if (existing) return existing;

    const resolved = this.resolveAccount(cfg, accountId);

    const openClawDispatcher: ReplyGenerator | undefined =
      this.api.runtime?.dispatchInbound
        ? async (ctx: InboundMessageContext) => {
            const response = (await this.api.runtime!.dispatchInbound!({
              channel: CHANNEL_ID,
              accountId: ctx.accountId,
              from: ctx.jid,
              senderId: ctx.senderPhone,
              senderName: ctx.pushName,
              text: ctx.text,
              isGroup: ctx.isGroup,
            })) as { text?: string; reply?: string } | string | null | undefined;

            if (typeof response === "string") return response;
            return response?.text ?? response?.reply ?? null;
          }
        : undefined;

    const client = new WhatsAppGuardClient({
      accountId: resolved.accountId,
      config: resolved.config,
      logger: this.api.logger,
      openClawDispatcher,
    });

    this.clients.set(resolved.accountId, client);
    await client.start();
    return client;
  }

  async stopAccount(accountId = "default"): Promise<void> {
    const client = this.clients.get(accountId);
    if (!client) return;
    await client.stop();
    this.clients.delete(accountId);
  }
}

export function createWhatsAppGuardChannel(
  api: OpenClawPluginApi,
  manager: ChannelManager,
): Record<string, unknown> {
  return {
    id: CHANNEL_ID,
    meta: {
      id: CHANNEL_ID,
      label: "WhatsApp Guard",
      selectionLabel: "WhatsApp Guard (Auto-Reply + Handover + Anti-Spam)",
      docsPath: "/channels/whatsapp-guard",
      blurb:
        "WhatsApp Web via Baileys dengan stop otomatis saat petugas membalas & proteksi anti-ban.",
    },
    capabilities: {
      chatTypes: ["direct", "group"],
      text: true,
      typing: true,
      readReceipts: true,
    },
    config: {
      listAccountIds: (cfg?: OpenClawConfig) => manager.listAccountIds(cfg),
      resolveAccount: (cfg?: OpenClawConfig, accountId?: string) =>
        manager.resolveAccount(cfg, accountId),
    },
    gateway: {
      startAccount: async (ctx: { cfg?: OpenClawConfig; accountId?: string }) => {
        await manager.startAccount(ctx.cfg ?? api.config, ctx.accountId);
      },
      stopAccount: async (ctx: { accountId?: string }) => {
        await manager.stopAccount(ctx.accountId);
      },
    },
    outbound: {
      deliveryMode: "queue",
      sendText: async (params: {
        to: string;
        text: string;
        accountId?: string;
        cfg?: OpenClawConfig;
      }) => {
        const accountId = params.accountId || "default";
        let client = manager.getClient(accountId);
        if (!client) {
          client = await manager.startAccount(params.cfg ?? api.config, accountId);
        }

        const result = await client.sendGuardedText(params.to, params.text);
        if (!result.ok) {
          return {
            ok: false,
            error: `Blocked by WhatsApp Guard (${result.skippedReason ?? "unknown"})`,
          };
        }
        return {
          ok: true,
          messageId: result.messageId ?? "",
        };
      },
    },
  };
}

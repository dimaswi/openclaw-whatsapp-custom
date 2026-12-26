import {
  CHANNEL_ID,
  ChannelManager,
  createWhatsAppGuardChannel,
} from "./channel.js";
import { toWhatsAppJid } from "./config.js";
import type { ChatDirection, OpenClawPluginApi } from "./types.js";

export { AntiSpamEngine } from "./anti-spam.js";
export { AutoReplyEngine } from "./auto-reply.js";
export {
  CHANNEL_ID,
  ChannelManager,
  createWhatsAppGuardChannel,
} from "./channel.js";
export { ChatStore } from "./chat-store.js";
export {
  DEFAULT_ACCOUNT_CONFIG,
  normalizePhone,
  resolveAccountConfig,
  toWhatsAppJid,
} from "./config.js";
export { HandoverManager } from "./handover.js";
export { OpenClawGatewayBridge } from "./openclaw-bridge.js";
export { WebAuthManager } from "./web-auth.js";
export { WebDashboardServer } from "./web-server.js";
export { renderDashboardHtml } from "./web-ui.js";
export {
  WhatsAppGuardClient,
  extractMessageContextInfo,
  extractMessageText,
  shouldTriggerGroupReply,
  stripMentionTags,
} from "./whatsapp-client.js";
export type * from "./types.js";

/**
 * OpenClaw Plugin Entry Point.
 * Registers the `whatsapp-guard` channel, Gateway RPC methods for staff handover
 * & chat history, and a `message_sending` safety hook.
 */
export default function register(api: OpenClawPluginApi): void {
  const manager = new ChannelManager(api);
  const channelPlugin = createWhatsAppGuardChannel(api, manager);

  api.registerChannel({ plugin: channelPlugin });

  // Safety hook: if OpenClaw tries to send an outbound message to a chat that
  // is currently being handled by human staff, cancel it automatically.
  api.on?.("message_sending", async (event) => {
    const channel = String(event.channel ?? "");
    if (channel && channel !== CHANNEL_ID) return;

    const accountId = String(event.accountId ?? "default");
    const target = String(event.to ?? event.recipientId ?? "");
    if (!target) return;

    const client = manager.getClient(accountId);
    if (!client) return;

    const jid = toWhatsAppJid(target);
    if (client.handover.isPaused(jid)) {
      api.logger?.info(
        `Hook message_sending membatalkan balasan ke ${jid} karena sedang ditangani petugas.`,
      );
      return { cancel: true };
    }
    return;
  });

  // Gateway RPC: inspect status & anti-spam metrics
  api.registerGatewayMethod?.("whatsappGuard.status", async ({ params }) => {
    const accountId = String(params?.accountId ?? "default");
    const client = manager.getClient(accountId);
    if (!client) {
      return { ok: false, error: `Account '${accountId}' is not running` };
    }
    return { ok: true, status: client.getStatus() };
  });

  // Gateway RPC: list all chats currently paused for human staff
  api.registerGatewayMethod?.("whatsappGuard.listPaused", async ({ params }) => {
    const accountId = String(params?.accountId ?? "default");
    const client = manager.getClient(accountId);
    if (!client) {
      return { ok: false, error: `Account '${accountId}' is not running` };
    }
    return { ok: true, pausedChats: client.handover.listPaused() };
  });

  // Gateway RPC: manually pause bot for a chat
  api.registerGatewayMethod?.("whatsappGuard.pauseChat", async ({ params }) => {
    const accountId = String(params?.accountId ?? "default");
    const target = String(params?.to ?? params?.jid ?? "");
    const durationMinutes =
      typeof params?.durationMinutes === "number"
        ? params.durationMinutes
        : undefined;
    const permanent = Boolean(params?.permanent);

    const client = manager.getClient(accountId);
    if (!client || !target) {
      return { ok: false, error: "Invalid accountId or target" };
    }

    const entry = client.handover.pauseChat(toWhatsAppJid(target), {
      reason: "api",
      permanent,
      durationMinutes,
    });
    return { ok: true, entry };
  });

  // Gateway RPC: manually resume bot for a chat
  api.registerGatewayMethod?.("whatsappGuard.resumeChat", async ({ params }) => {
    const accountId = String(params?.accountId ?? "default");
    const target = String(params?.to ?? params?.jid ?? "");

    const client = manager.getClient(accountId);
    if (!client || !target) {
      return { ok: false, error: "Invalid accountId or target" };
    }

    const resumed = client.handover.resumeChat(toWhatsAppJid(target));
    return { ok: true, resumed };
  });

  // Gateway RPC: query saved chat history from SQLite
  api.registerGatewayMethod?.(
    "whatsappGuard.getChatHistory",
    async ({ params }) => {
      const accountId = String(params?.accountId ?? "default");
      const client = manager.getClient(accountId);
      if (!client) {
        return { ok: false, error: `Account '${accountId}' is not running` };
      }

      const chatJid = params?.chatJid
        ? toWhatsAppJid(String(params.chatJid))
        : undefined;
      const messages = client.chatStore.getHistory({
        accountId: client.accountId,
        chatJid,
        senderPhone: params?.senderPhone
          ? String(params.senderPhone)
          : undefined,
        direction: params?.direction as ChatDirection | undefined,
        search: params?.search ? String(params.search) : undefined,
        since: typeof params?.since === "number" ? params.since : undefined,
        until: typeof params?.until === "number" ? params.until : undefined,
        limit: typeof params?.limit === "number" ? params.limit : 100,
        offset: typeof params?.offset === "number" ? params.offset : 0,
      });

      return { ok: true, count: messages.length, messages };
    },
  );

  // Gateway RPC: list recent chats stored in SQLite
  api.registerGatewayMethod?.("whatsappGuard.listChats", async ({ params }) => {
    const accountId = String(params?.accountId ?? "default");
    const client = manager.getClient(accountId);
    if (!client) {
      return { ok: false, error: `Account '${accountId}' is not running` };
    }

    const limit = typeof params?.limit === "number" ? params.limit : 50;
    const chats = client.chatStore.listChats(limit, client.accountId);
    return { ok: true, count: chats.length, chats };
  });

  // Gateway RPC: export chat history as CSV or JSON
  api.registerGatewayMethod?.(
    "whatsappGuard.exportChats",
    async ({ params }) => {
      const accountId = String(params?.accountId ?? "default");
      const client = manager.getClient(accountId);
      if (!client) {
        return { ok: false, error: `Account '${accountId}' is not running` };
      }

      const format = String(params?.format ?? "json").toLowerCase();
      const filter = {
        accountId: client.accountId,
        chatJid: params?.chatJid
          ? toWhatsAppJid(String(params.chatJid))
          : undefined,
        since: typeof params?.since === "number" ? params.since : undefined,
        until: typeof params?.until === "number" ? params.until : undefined,
        limit: typeof params?.limit === "number" ? params.limit : 1000,
      };

      if (format === "csv") {
        return { ok: true, format: "csv", data: client.chatStore.exportCsv(filter) };
      }
      return {
        ok: true,
        format: "json",
        data: client.chatStore.getHistory(filter),
      };
    },
  );
}

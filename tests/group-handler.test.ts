import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_ACCOUNT_CONFIG } from "../src/config.js";
import {
  extractMessageText,
  isUserAuthoredMessage,
  shouldTriggerGroupReply,
  stripMentionTags,
} from "../src/whatsapp-client.js";

describe("Group Handler (@tag / mention)", () => {
  const groupJid = "120363111111111@g.us";
  const botPhone = "6281234567890";

  it("triggers when bot number is tagged via mentionedJids", () => {
    const ok = shouldTriggerGroupReply({
      groupJid,
      text: "@6281234567890 jadwal dokter hari ini?",
      mentionedJids: ["6281234567890@s.whatsapp.net"],
      botPhone,
      groupConfig: DEFAULT_ACCOUNT_CONFIG.group,
    });
    assert.equal(ok, true);
  });

  it("does not trigger when nobody tagged the bot in group", () => {
    const ok = shouldTriggerGroupReply({
      groupJid,
      text: "Obrolan biasa antar anggota grup",
      mentionedJids: [],
      botPhone,
      groupConfig: DEFAULT_ACCOUNT_CONFIG.group,
    });
    assert.equal(ok, false);
  });

  it("triggers when a custom phone in triggerOnMentionPhones is tagged", () => {
    const ok = shouldTriggerGroupReply({
      groupJid,
      text: "@628999888777 mohon bantuannya",
      mentionedJids: ["628999888777@s.whatsapp.net"],
      botPhone,
      groupConfig: {
        ...DEFAULT_ACCOUNT_CONFIG.group,
        triggerOnMentionPhones: ["0899-9888-777"],
      },
    });
    assert.equal(ok, true);
  });

  it("triggers when user replies to bot message if replyOnQuoteBot is true", () => {
    const ok = shouldTriggerGroupReply({
      groupJid,
      text: "Terima kasih, kalau besok buka jam berapa?",
      mentionedJids: [],
      quotedParticipant: "6281234567890@s.whatsapp.net",
      botPhone,
      groupConfig: DEFAULT_ACCOUNT_CONFIG.group,
    });
    assert.equal(ok, true);
  });

  it("respects allowedGroups and blockedGroups", () => {
    const blocked = shouldTriggerGroupReply({
      groupJid,
      text: "@6281234567890 halo",
      mentionedJids: ["6281234567890@s.whatsapp.net"],
      botPhone,
      groupConfig: {
        ...DEFAULT_ACCOUNT_CONFIG.group,
        blockedGroups: [groupJid],
      },
    });
    assert.equal(blocked, false);

    const notAllowed = shouldTriggerGroupReply({
      groupJid,
      text: "@6281234567890 halo",
      mentionedJids: ["6281234567890@s.whatsapp.net"],
      botPhone,
      groupConfig: {
        ...DEFAULT_ACCOUNT_CONFIG.group,
        allowedGroups: ["999999@g.us"],
      },
    });
    assert.equal(notAllowed, false);
  });

  it("strips @mention tags cleanly from group message text", () => {
    const cleaned = stripMentionTags("@6281234567890   halo dok mau tanya", [
      "6281234567890@s.whatsapp.net",
    ]);
    assert.equal(cleaned, "halo dok mau tanya");
  });

  it("triggers when bot LID (@lid) is mentioned in group", () => {
    const ok = shouldTriggerGroupReply({
      groupJid,
      text: "@26324575997970 halo dok",
      mentionedJids: ["26324575997970@lid"],
      botPhone,
      botLid: "26324575997970",
      groupConfig: DEFAULT_ACCOUNT_CONFIG.group,
    });
    assert.equal(ok, true);
  });

  it("unwraps ephemeralMessage and deviceSentMessage text and ignores empty protocol messages", () => {
    const ephemeral = {
      key: { remoteJid: "628111@s.whatsapp.net" },
      message: {
        ephemeralMessage: {
          message: {
            extendedTextMessage: { text: "Halo dari pesan sementara" },
          },
        },
      },
    } as never;
    assert.equal(extractMessageText(ephemeral), "Halo dari pesan sementara");
    assert.equal(isUserAuthoredMessage(ephemeral), true);

    const protocolOnly = {
      key: { remoteJid: "26324575997970@lid", fromMe: true },
      message: {
        protocolMessage: { type: 0 },
      },
    } as never;
    assert.equal(extractMessageText(protocolOnly), "");
    assert.equal(isUserAuthoredMessage(protocolOnly), false);
  });
});

# OpenClaw WhatsApp Guard Plugin (`whatsapp-guard`)

Custom WhatsApp Channel Plugin untuk **OpenClaw** berbasis **Baileys** dengan 5 fitur utama:

1. **Auto-Reply Fleksibel** — Mendukung aturan keyword/regex instan, integrasi langsung ke OpenClaw Agent, serta pesan fallback.
2. **Handler Chat Group Berbasis `@tag`** — Di dalam grup, bot hanya membalas jika nomor bot (atau nomor di `triggerOnMentionPhones`) di-tag `@mention` atau pesan bot di-reply, serta otomatis me-quote pesan pengirim.
3. **Human Handover Otomatis + Auto-Resume Saat Pasien Chat Lagi** — Saat petugas membalas (dari HP/WA Web nomor bot, maupun dari nomor WA petugas yang terdaftar di `staffPhones`), auto-reply langsung **berhenti**. Ketika pasien/pelanggan mengirim chat baru setelah jeda `minStaffSilenceMinutes`, bot otomatis **menyala lagi** — lalu berhenti lagi begitu petugas membalas kembali.
4. **Simpan Riwayat Chat (SQLite + JSONL Opsional)** — Seluruh pesan masuk, balasan bot, dan balasan petugas (DM & Grup) otomatis tersimpan di SQLite (`data/chats.sqlite`) menggunakan `node:sqlite` bawaan Node.js, lengkap dengan pencarian & export CSV/JSON via OpenClaw Gateway RPC.
5. **Proteksi Anti-Spam & Anti-Ban WhatsApp** — Debounce/batching, simulasi mengetik natural, antrean FIFO berurutan, flood mute, rate limit per kontak & global, serta duplicate guard.

---

## Cara Kerja Handler Group (`@tag`)

- Konfigurasi di bagian `group`:
  - `enabled: true` — Mengaktifkan penanganan grup.
  - `requireMention: true` — Bot hanya merespons jika nomor bot di-tag (`@nomor_bot`) di grup.
  - `triggerOnMentionPhones: ["0812xxx"]` — Opsional: tambahkan nomor lain yang jika di-tag di grup juga memicu bot.
  - `replyOnQuoteBot: true` — Bot juga merespons jika seseorang me-reply pesan bot di grup.
  - `allowedGroups` / `blockedGroups` — Batasi grup tertentu berdasarkan JID (`120363xxxx@g.us`).
  - `quoteReply: true` — Balasan bot otomatis me-quote pesan pengirim agar jelas.

---

## Cara Kerja Human Handover & Auto-Resume Pasien

1. **Petugas membalas** dari HP/WA Web nomor bot (atau dari nomor di `handover.staffPhones` di dalam grup) → bot langsung **berhenti membalas** chat tersebut.
2. **Pasien mengirim chat baru** setelah petugas diam minimal `minStaffSilenceMinutes` (default `10` menit; bisa diset `0` jika ingin langsung menyala pada chat pasien berikutnya) → bot **otomatis menyala lagi** dan membalas.
3. **Petugas membalas lagi** → bot **berhenti lagi**.
4. **Perintah cepat untuk petugas** (ketik langsung di chat):
   - `/bot off` — Hentikan bot **permanen** untuk chat ini (tidak akan menyala walau pasien chat lagi, sampai petugas ketik `/bot on`).
   - `/bot on` — Aktifkan kembali bot **sekarang juga**.
   - `/bot status` — Cek status handover di log server.

---

## Penyimpanan Riwayat Chat (SQLite & JSONL)

- Secara default semua pesan disimpan ke `./data/chats.sqlite` (tabel `chat_messages`).
- Aktifkan `chatStore.enableJsonlMirror: true` jika ingin juga menyimpan salinan `.jsonl` per chat di `./data/chats/`.
- Gateway RPC yang tersedia di OpenClaw:
  - `whatsappGuard.listChats` — Daftar chat terakhir beserta jumlah pesan.
  - `whatsappGuard.getChatHistory` — Cari & filter riwayat chat (by `chatJid`, `senderPhone`, `direction`, `search`, `since`, `until`, `limit`).
  - `whatsappGuard.exportChats` — Export riwayat chat dalam format `json` atau `csv`.

---

## Instalasi, Build & Tes

```bash
npm install
npm run build
npm test
```

Untuk mencoba langsung (scan QR standalone tanpa OpenClaw):

```bash
npm run dev
```

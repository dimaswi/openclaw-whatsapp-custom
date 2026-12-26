# OpenClaw WhatsApp Guard (`openclaw-whatsapp-guard`)

Custom WhatsApp Channel Plugin untuk **OpenClaw** berbasis **Baileys** dengan **Web Control Panel** bawaan, auto-reply AI, handler grup `@tag`, human handover otomatis, penyimpanan SQLite, dan proteksi anti-ban WhatsApp.

---

## Fitur Utama

1. **Web Control Panel Bawaan** — Dashboard web terintegrasi (`http://127.0.0.1:3456`) dengan:
   - **Setup & Login Akun Admin Pertama Kali** (password di-hash `scrypt` + salt acak, cookie sesi `HttpOnly`).
   - **QR Code Pairing via Modal** langsung dari browser (tidak memenuhi terminal).
   - **Live Inbox & Monitor** — percakapan terpisah per pasien, auto-refresh real-time, kirim pesan uji (`Enter` kirim / `Shift+Enter` baris baru), kontrol koneksi (`Sambungkan`, `Reconnect`, `Putuskan`, `QR Baru`), panel kanan Handover & Activity Log yang bisa disembunyikan.
   - **Database SQLite Viewer** — keyset pagination (tetap cepat untuk ratusan ribu baris), pencarian & filter, Row Inspector, **Export CSV** (aman dari formula injection) / **JSON**, dan **Read-Only SQL Query Explorer**.
   - **Editor Konfigurasi Web** — mode Form lengkap & mode JSON mentah yang langsung menyimpan dan menerapkan perubahan tanpa restart manual.
2. **Integrasi AI OpenClaw (Native & HTTP Bridge)** — Langsung terhubung ke OpenClaw Agent saat dipasang sebagai plugin di OpenClaw Gateway, atau via HTTP `/v1/chat/completions` jika dijalankan terpisah.
3. **Handler Chat Grup Berbasis `@tag`** — Di dalam grup, bot hanya merespons jika nomor bot (atau nomor di `triggerOnMentionPhones`) di-`@mention` atau pesan bot di-reply, dengan quote reply otomatis.
4. **Human Handover Otomatis + Auto-Resume** — Saat petugas membalas manual (dari HP/WA Web atau nomor di `staffPhones`), bot langsung berhenti membalas. Bot otomatis menyala kembali saat pasien chat lagi setelah jeda `minStaffSilenceMinutes` (kecuali pada **Pause Permanen** via `/bot off` atau tombol **Pause Permanen**).
5. **Riwayat Chat SQLite + Isolasi Multi-Akun** — Seluruh pesan sah tersimpan per `account_id` di SQLite (`node:sqlite` bawaan Node.js >= 20), lengkap dengan opsi mirror JSONL dan retensi otomatis.
6. **Proteksi Anti-Spam & Anti-Ban** — Debounce/batching pesan beruntun, simulasi mengetik natural, read receipt bertahap, antrean FIFO, flood mute (sebelum tulis ke DB), rate limit per kontak & global, serta duplicate guard.

---

## Cara Penggunaan 1: Pasang di Server / VPS OpenClaw (Direkomendasikan)

### 1. Install dari ClawHub
```bash
openclaw plugins install clawhub:openclaw-whatsapp-guard
openclaw plugins enable whatsapp-guard
```

### 2. Tambahkan Konfigurasi di `openclaw.json`
```json
{
  "channels": {
    "whatsapp-guard": {
      "enabled": true,
      "authDir": "./data/wa-auth",
      "stateFile": "./data/handover-state.json",
      "chatStore": {
        "enabled": true,
        "sqlitePath": "./data/chats.sqlite"
      },
      "webUi": {
        "enabled": true,
        "host": "127.0.0.1",
        "port": 3456,
        "authFilePath": "./data/web-auth.json",
        "configFilePath": "./data/wa-guard-config.json"
      },
      "handover": {
        "enabled": true,
        "pauseDurationMinutes": 60,
        "minStaffSilenceMinutes": 10,
        "resumeOnCustomerMessage": true,
        "staffPhones": ["081234567890"]
      },
      "autoReply": {
        "enabled": true,
        "useOpenClawAgent": true,
        "preferAgentOverRules": true
      }
    }
  }
}
```

> **Tips akses Web UI di VPS:**
> - Untuk akses aman tanpa membuka port publik, biarkan `"host": "127.0.0.1"` lalu gunakan SSH tunnel:
>   `ssh -L 3456:127.0.0.1:3456 user@ip-vps` → buka `http://127.0.0.1:3456` di browser lokal Anda.
> - Atau pasang reverse proxy HTTPS (Nginx/Caddy) yang meneruskan ke `127.0.0.1:3456`. Jika ingin langsung diakses dari IP publik, ubah `"host": "0.0.0.0"`.

### 3. Restart OpenClaw & Tautkan WhatsApp
1. Restart OpenClaw Gateway di VPS Anda.
2. Buka Web Dashboard di browser (`http://127.0.0.1:3456` atau domain HTTPS Anda).
3. **Pertama kali dibuka**: salin **Kode Setup sekali pakai** yang muncul di log terminal OpenClaw / `npm run dev`, lalu buat **Username & Password** akun admin.
4. Modal **Tautkan WhatsApp (QR Code)** akan muncul otomatis (atau klik tombol **Scan QR** / **QR Baru** di bar atas) → scan lewat WhatsApp di HP (**Perangkat Tertaut → Tautkan Perangkat**).
5. Selesai! Pesan WhatsApp masuk akan otomatis diproses oleh **OpenClaw Agent**.

---

## Cara Penggunaan 2: Mode Standalone (+ Bridge ke OpenClaw VPS)

Cocok untuk menjalankan WhatsApp Guard di komputer lokal / server terpisah lalu menyambungkannya ke OpenClaw Gateway via HTTP.

### 1. Instalasi & Jalankan
```bash
npm install
npm run build
npm run dev
```
Web Dashboard otomatis aktif di **http://127.0.0.1:3456**.

### 2. Sambungkan ke OpenClaw Gateway
1. Pastikan endpoint HTTP Chat Completions aktif di `openclaw.json` server OpenClaw:
   ```json
   {
     "gateway": {
       "http": {
         "endpoints": {
           "chatCompletions": { "enabled": true }
         }
       }
     }
   }
   ```
2. Buka tab **Konfigurasi** di Web Dashboard → bagian **OpenClaw & SQLite**:
   - Centang **Aktifkan bridge ke VPS/URL OpenClaw**.
   - Isi **Gateway URL** (mis. `http://127.0.0.1:18789` atau `https://openclaw.domainanda.com`), **Gateway Token**, **Agent ID** (`main`), dan **Model** (`openclaw`).
3. Di bagian **Auto-Reply & Rules**, centang **Auto-Reply**, **OpenClaw Agent**, dan **Prioritaskan Agent**.
4. Klik **Simpan & Terapkan**.

---

## Cara Kerja Fitur Inti

### Handler Group (`@tag`)
- `group.enabled: true` — Mengaktifkan penanganan grup.
- `group.requireMention: true` — Bot hanya merespons jika nomor bot (atau nomor di `triggerOnMentionPhones`) di-`@mention`.
- `group.replyOnQuoteBot: true` — Bot juga merespons jika pesan bot di-reply di grup.
- `group.allowedGroups` / `blockedGroups` — Batasi grup tertentu berdasarkan JID (`120363xxxx@g.us`).
- `group.quoteReply: true` — Balasan bot otomatis me-quote pesan pengirim.

### Human Handover & Auto-Resume
1. **Petugas membalas** dari HP/WA Web nomor bot (atau dari `handover.staffPhones` di grup) → bot langsung **pause** untuk chat tersebut.
2. **Auto-Resume**: jika pasien mengirim chat baru setelah petugas diam minimal `minStaffSilenceMinutes` (default `10` menit), bot otomatis **aktif lagi** — lalu berhenti lagi saat petugas membalas kembali.
3. **Pause Permanen**: ketik `/bot off` di chat atau klik **Pause Permanen** di Web Dashboard → bot tetap berhenti **permanen** dan tidak akan menyala meski pasien chat lagi, sampai petugas ketik `/bot on` atau klik **Resume Bot**.
4. **Perintah cepat di chat**:
   - `/bot off` — Matikan bot permanen untuk chat ini.
   - `/bot on` — Aktifkan kembali bot sekarang juga.
   - `/bot status` — Cek status handover di log.

### Environment Variables Opsional
| Variabel | Fungsi |
| :--- | :--- |
| `WA_GUARD_WEB_HOST` | Override host Web UI (default `127.0.0.1`) |
| `WA_GUARD_WEB_PORT` | Override port Web UI (default `3456`) |
| `WA_GUARD_WEB_TOKEN` | Token API statis tambahan untuk akses `/api/*` |
| `OPENCLAW_GATEWAY_URL` | Override URL OpenClaw Gateway Bridge |
| `OPENCLAW_GATEWAY_TOKEN` | Override token OpenClaw Gateway Bridge |

---

## Gateway RPC Methods (OpenClaw)

Seluruh RPC otomatis terisolasi per `accountId`:
- `whatsappGuard.status` — Status koneksi, nomor bot, dan metrik anti-spam.
- `whatsappGuard.listPaused` / `pauseChat` / `resumeChat` — Kelola status handover.
- `whatsappGuard.listChats` — Daftar percakapan terakhir per akun.
- `whatsappGuard.getChatHistory` — Cari & filter riwayat chat dari SQLite.
- `whatsappGuard.exportChats` — Export riwayat chat dalam format `json` atau `csv`.

---

## Development, Build & Tes

```bash
npm run typecheck
npm run build
npm test
```

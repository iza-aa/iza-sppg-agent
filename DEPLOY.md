> **Catatan 2026-12-19 - alamat VPS tidak lagi disimpan di repo.**
> `scripts/deploy.sh` sekarang membaca setelan deploy dari `scripts/deploy.env`:
> salin `scripts/deploy.env.example` menjadi `scripts/deploy.env` lalu isi `VPS_HOST`, `VPS_USER`,
> `KEY_PATH`, `REMOTE_DIR`, `PM2_NAME` (file itu diabaikan oleh git).
> Sebelum deploy versi ini, tambahkan dulu `PRIMARY_SUPER_ADMIN_ID=<ID Telegram pemilik>` ke `.env`
> di server: bot menolak start tanpa itu.
> Bagian di bawah catatan ini yang masih menyebut alamat server atau ID tertulis angka sudah tidak berlaku.

# 🚀 Panduan Deployment Produksi (Dedicated Linux VPS)

Dokumen ini adalah **satu-satunya rujukan resmi deployment** untuk sistem **MBG Assistant (Badan Gizi Nasional)**.

> [!CAUTION]
> **PERINGATAN KERAS UNTUK SEMUA AI AGENT & DEVELOPER:**
> **JANGAN PERNAH MENGGUNAKAN ATAU MENYARANKAN RENDER.COM!**
> Sistem ini **100% berjalan di Linux VPS dedicated** (Biznet GIO). Semua perintah deploy dilakukan langsung ke VPS via SSH & PM2.

---

## 🖥️ Spesifikasi Server & Infrastruktur Produksi

| Parameter | Konfigurasi Produksi |
| :--- | :--- |
| **Server Host / IP** | `<VPS_IP>` |
| **SSH User** | `heizaaa` |
| **SSH Private Key (Mac)** | `~/Downloads/vps-key.pem` |
| **Remote Directory** | `/home/<user>/mbg-assistant` |
| **Process Manager** | **PM2** |
| **PM2 Process Name** | `mbg-assistant` |
| **Entrypoint Script** | `dist/supervisor.js` |
| **Node.js Memory Limit** | `--max-old-space-size=350` |
| **Health Server Port** | `8080` (HTTP Health & Keep-Warm) |
| **Direct Git Remote** | `vps` (`ssh://heizaaa@<VPS_IP>/home/<user>/mbg-assistant`) |

---

> [!WARNING]
> **ATURAN MUTLAK BUILD: JANGAN RUN `npm run build` DI VPS!**
> RAM VPS hanya 956 MB dan sudah menjalankan service aktif. Menjalankan `npm run build` (`tsc`) di VPS akan menyebabkan **Out-Of-Memory (OOM Heap Error)** dan proses terhenti.
> **Selalu jalankan `npm run build` di Mac lokal**, lalu sync folder `dist/` ke VPS!

---

## ⚡ Prosedur Deploy Cepat (One-Liner dari Mac)

Untuk mendeploy kode terbaru dari Mac ke VPS produksi:

```bash
# Cara 1: Jalankan script otomatis satu perintah
npm run deploy

# Atau Cara 2: Manual step-by-step
# 1. Build TypeScript secara lokal di Mac
npm run build

# 2. Push commit source code ke repo VPS
GIT_SSH_COMMAND="ssh -i ~/Downloads/vps-key.pem" git push vps main

# 3. Sinkronkan folder /dist hasil build lokal ke VPS
rsync -avz -e "ssh -i ~/Downloads/vps-key.pem" dist/ heizaaa@<VPS_IP>:/home/<user>/mbg-assistant/dist/

# 4. Restart proses PM2 di VPS
ssh -i ~/Downloads/vps-key.pem heizaaa@<VPS_IP> "pm2 restart mbg-assistant"
```

---

## 🔍 Monitoring & Pemeliharaan Server

### 1. Periksa Status PM2
```bash
ssh -i ~/Downloads/vps-key.pem heizaaa@<VPS_IP> "pm2 status"
```

### 2. Memeriksa Live Log Bot
```bash
# Cek 50 baris terakhir log bot tanpa stream:
ssh -i ~/Downloads/vps-key.pem heizaaa@<VPS_IP> "pm2 logs mbg-assistant --lines 50 --nostream"

# Follow log real-time:
ssh -i ~/Downloads/vps-key.pem heizaaa@<VPS_IP> "pm2 logs mbg-assistant"
```

### 3. Cek Health Check Endpoint Langsung
```bash
curl http://<VPS_IP>:8080/health
```

Contoh respon normal:
```json
{
  "status": "ok",
  "service": "mbg-assistant",
  "mode": "single",
  "active_units": ["sppg_patila", "sppg_unit2", "sppg_unit3"],
  "uptime_seconds": 120,
  "memory": {
    "rss_mb": 70.3,
    "heap_used_mb": 42.1
  }
}
```

---

## 📁 File Rahasia di Server (DO NOT DELETE)

File-file berikut berada di direktori server `/home/<user>/mbg-assistant/` dan tidak boleh ditimpa sembarangan:
1. `.env`: Berisi token Telegram bot, kredensial Supabase (`SUPABASE_SERVICE_ROLE_KEY`), Google Sheet IDs, Gemini API Keys.
2. `service-account.json`: Kredensial Google Cloud Service Account untuk akses Google Drive & Google Sheets API.

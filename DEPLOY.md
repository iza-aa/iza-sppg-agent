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
| **Server Host / IP** | `103.150.191.121` |
| **SSH User** | `heizaaa` |
| **SSH Private Key (Mac)** | `~/Downloads/iza-key.pem` |
| **Remote Directory** | `/home/heizaaa/mbg-assistant` |
| **Process Manager** | **PM2** |
| **PM2 Process Name** | `mbg-assistant` |
| **Entrypoint Script** | `dist/supervisor.js` |
| **Node.js Memory Limit** | `--max-old-space-size=350` |
| **Health Server Port** | `8080` (HTTP Health & Keep-Warm) |
| **Direct Git Remote** | `vps` (`ssh://heizaaa@103.150.191.121/home/heizaaa/mbg-assistant`) |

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
GIT_SSH_COMMAND="ssh -i ~/Downloads/iza-key.pem" git push vps main

# 3. Sinkronkan folder /dist hasil build lokal ke VPS
rsync -avz -e "ssh -i ~/Downloads/iza-key.pem" dist/ heizaaa@103.150.191.121:/home/heizaaa/mbg-assistant/dist/

# 4. Restart proses PM2 di VPS
ssh -i ~/Downloads/iza-key.pem heizaaa@103.150.191.121 "pm2 restart mbg-assistant"
```

---

## 🔍 Monitoring & Pemeliharaan Server

### 1. Periksa Status PM2
```bash
ssh -i ~/Downloads/iza-key.pem heizaaa@103.150.191.121 "pm2 status"
```

### 2. Memeriksa Live Log Bot
```bash
# Cek 50 baris terakhir log bot tanpa stream:
ssh -i ~/Downloads/iza-key.pem heizaaa@103.150.191.121 "pm2 logs mbg-assistant --lines 50 --nostream"

# Follow log real-time:
ssh -i ~/Downloads/iza-key.pem heizaaa@103.150.191.121 "pm2 logs mbg-assistant"
```

### 3. Cek Health Check Endpoint Langsung
```bash
curl http://103.150.191.121:8080/health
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

File-file berikut berada di direktori server `/home/heizaaa/mbg-assistant/` dan tidak boleh ditimpa sembarangan:
1. `.env`: Berisi token Telegram bot, kredensial Supabase (`SUPABASE_SERVICE_ROLE_KEY`), Google Sheet IDs, Gemini API Keys.
2. `service-account.json`: Kredensial Google Cloud Service Account untuk akses Google Drive & Google Sheets API.

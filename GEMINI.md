# MBG Assistant — Gemini / Antigravity Project Context

## ⚠️ ABSOLUTE DEPLOYMENT TARGET: LINUX VPS (103.150.191.121)

> [!CAUTION]
> **DO NOT USE OR SUGGEST RENDER.COM!**
> This repository is deployed and hosted on a **dedicated Linux VPS (Biznet GIO)** at IP `103.150.191.121`.

### Production Server Coordinates:
- **Host / IP:** `103.150.191.121`
- **SSH User:** `heizaaa`
- **SSH Private Key (Mac):** `~/Downloads/iza-key.pem`
- **Remote App Directory:** `/home/heizaaa/mbg-assistant`
- **Process Manager:** **PM2** (Process name: `mbg-assistant`, ID: 3)
- **Direct Git Remote on Local:** `vps` (`ssh://heizaaa@103.150.191.121/home/heizaaa/mbg-assistant`)

### One-Step Deployment Command:
```bash
# Push directly to the VPS repository
GIT_SSH_COMMAND="ssh -i ~/Downloads/iza-key.pem" git push vps main

# Build TypeScript and restart PM2 on the VPS
ssh -i ~/Downloads/iza-key.pem heizaaa@103.150.191.121 "cd /home/heizaaa/mbg-assistant && npm run build && pm2 restart mbg-assistant"
```

---

## 👥 Role-Based Access Control (RBAC) Architecture
- **Admin (Ayah / Owner):** Full access to all features (input, delete, edit, Excel/PDF export, `/hapusanggota`, `/invite_member`).
- **Member (Field Staff):** Restricted access:
  - Can input drafts (SPPG Order, Belanja).
  - Data saves directly to Google Sheets.
  - Automatically notifies Ayah via Telegram with interactive `[✏️ Edit]` and `[🗑️ Hapus]` buttons.
  - Can view their own daily submissions via `[🕒 Input Saya Hari Ini]`.
  - Can request corrections from Ayah via interactive ticket button.
  - Restricted from: viewing full financial recaps, downloading PDFs, deleting rows directly, or inviting members.

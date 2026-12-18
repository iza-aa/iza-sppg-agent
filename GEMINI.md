> **Catatan 2026-12-19:** `PRIMARY_SUPER_ADMIN_ID` kini dibaca dari environment
> (`src/config/env.ts`), bukan konstanta di `user.repository.ts`. Migrasi tidak lagi men-seed Super Admin
> utama. Setelan deploy VPS ada di `scripts/deploy.env` (lihat `scripts/deploy.env.example`).

# MBG Assistant — Gemini / Antigravity Project Context

## ⚠️ ABSOLUTE DEPLOYMENT TARGET: LINUX VPS (<VPS_IP>)

> [!CAUTION]
> **DO NOT USE OR SUGGEST RENDER.COM!**
> This repository is deployed and hosted on a **dedicated Linux VPS (Biznet GIO)** at IP `<VPS_IP>`.

### Production Server Coordinates:
- **Host / IP:** `<VPS_IP>`
- **SSH User:** `heizaaa`
- **SSH Private Key (Mac):** `~/Downloads/vps-key.pem`
- **Remote App Directory:** `/home/<user>/mbg-assistant`
- **Process Manager:** **PM2** (Process name: `mbg-assistant`, ID: 3)
- **Direct Git Remote on Local:** `vps` (`ssh://heizaaa@<VPS_IP>/home/<user>/mbg-assistant`)

### ⚠️ MANDATORY BUILD RULE:
> [!CAUTION]
> **JANGAN RUN `npm run build` DI VPS!**
> RAM VPS hanya 956 MB, sehingga `tsc` akan crash karena **JavaScript heap out of memory (OOM)**.
> **WAJIB build di Mac lokal (`npm run build`) lalu sinkronkan folder `dist/` ke VPS!**

### One-Step Deployment Command:
```bash
# Otomatis:
npm run deploy

# Atau manual:
npm run build
GIT_SSH_COMMAND="ssh -i ~/Downloads/vps-key.pem" git push vps main
rsync -avz -e "ssh -i ~/Downloads/vps-key.pem" dist/ heizaaa@<VPS_IP>:/home/<user>/mbg-assistant/dist/
ssh -i ~/Downloads/vps-key.pem heizaaa@<VPS_IP> "pm2 restart mbg-assistant"
```

---

## 👥 Role-Based Access Control (RBAC) Architecture
- **Super Admin (Heizaaa / ID: 100000001):**
  - Full system owner with global multi-unit access.
  - Can view all users across all units (`/users`, `/daftarpengguna`).
  - Can change user roles between Admin and Member via interactive 1-tap buttons (`[ 🔄 Jadi Member ]` / `[ ⬆️ Jadi Admin ]`) or command (`/ubahperan <telegram_id> <admin|member>`).
  - Can revoke access for any Admin or Member (`/hapusanggota`, `/kelolaanggota`).
  - Super Admin accounts are strictly protected from role alteration or deletion.
- **Admin (Operational Head / Unit Operator):**
  - Full operational access for assigned SPPG unit (input, edit, delete, Excel/PDF export, `/rekap`, `/pagu`, `/sheets`).
  - Can invite Members/Admins to their unit (`/invite`).
  - Can revoke Member (staf belanja) access in their unit.
  - Cannot alter Admin roles or revoke other Admins.
- **Member (Field Staff / Staf Belanja Dapur):**
  - Restricted access specialized for kitchen expense reporting:
    - Input drafts via natural text, photo receipt (OCR), or voice note.
    - Data saves directly to Google Sheets with real-time Telegram notification to Admin.
    - View daily submissions via `[🕒 Input Saya Hari Ini]`.
    - Request corrections from Admin via interactive ticket button `[ 💬 Ajukan Koreksi ]`.
    - Consultation for nutritional guidelines and MBG portion standards.
    - Restricted from: financial margin recaps, PDF SPJ export, spreadsheet direct access, deleting rows, or managing users.


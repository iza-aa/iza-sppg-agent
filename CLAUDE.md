> **Catatan 2026-12-19:** `PRIMARY_SUPER_ADMIN_ID` kini dibaca dari environment
> (`src/config/env.ts`), bukan konstanta di `user.repository.ts`. Migrasi tidak lagi men-seed Super Admin
> utama. Setelan deploy VPS ada di `scripts/deploy.env` (lihat `scripts/deploy.env.example`).

# MBG Assistant — AI Assistant Guide & System Directives

## ⚠️ ABSOLUTE DEPLOYMENT PROTOCOL (CRITICAL)

**DO NOT USE RENDER.COM UNDER ANY CIRCUMSTANCES.**
The user has repeatedly stated and mandated: Render.com is **NOT USED**.
All production workloads run on a **dedicated Linux VPS (Biznet GIO)**.

### Production Server Coordinates:
- **Host / IP:** `<VPS_IP>`
- **SSH User:** `heizaaa`
- **SSH Key Path (Mac):** `~/Downloads/vps-key.pem`
- **Remote App Directory:** `/home/<user>/mbg-assistant`
- **Process Manager:** **PM2** (`mbg-assistant`, ID: 3)
- **Direct Git Remote on Local:** `vps` (`ssh://heizaaa@<VPS_IP>/home/<user>/mbg-assistant`)

### How to Deploy (MANDATORY WORKFLOW):
> [!CAUTION]
> **NEVER RUN `npm run build` ON THE VPS!**
> The VPS has ~956 MB RAM. Running `tsc` on the VPS triggers fatal `JavaScript heap out of memory (OOM)`.
> **ALWAYS build locally on Mac (`npm run build`) and sync `dist/` to the VPS!**

```bash
# Option A: One-command deploy via npm script
npm run deploy

# Option B: Manual step-by-step
# 1. Verify build locally on Mac
npm test
npm run build

# 2. Push git commits to server
GIT_SSH_COMMAND="ssh -i ~/Downloads/vps-key.pem" git push vps main

# 3. Sync compiled dist/ directly to VPS
rsync -avz -e "ssh -i ~/Downloads/vps-key.pem" dist/ heizaaa@<VPS_IP>:/home/<user>/mbg-assistant/dist/

# 4. Restart PM2 on VPS
ssh -i ~/Downloads/vps-key.pem heizaaa@<VPS_IP> "pm2 restart mbg-assistant"

# 5. Verify logs
ssh -i ~/Downloads/vps-key.pem heizaaa@<VPS_IP> "pm2 logs mbg-assistant --lines 30 --nostream"
```

---

## 🏛️ System Architecture Summary

1. **SPPG Units:**
   - Unit 1: SPPG Patila (`@sppg1bot`)
   - Unit 2: SPPG Buangin (`@sppg2bot`)
   - Unit 3: SPPG Unit 3 (`@sppg3bot`)
2. **Core Modules:**
   - `src/supervisor.ts`: Single-process multi-bot supervisor with HTTP health server on port 8080.
   - `src/core/security/rbac-guard.service.ts`: Role-Based Access Control enforcing field `member` vs remote `admin`.
   - `src/core/telegram/services/admin-notifier.service.ts`: Real-time alerts to Ayah (Admins) with 1-tap `[✏️ Edit]` & `[🗑️ Hapus]`.
   - `src/core/telegram/handlers/member-history.handler.ts`: Member self-history & correction requests.
   - `src/core/telegram/handlers/member-revocation.handler.ts`: Admin command `/hapusanggota` for member revocation.
   - `src/core/google/services/`: Google Sheets 5-tab & 6-tab engine (Pagu, Belanja, Margin, Dashboard).
   - `src/core/db/repositories/`: Supabase PostgreSQL data access layer.

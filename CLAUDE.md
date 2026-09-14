# MBG Assistant — AI Assistant Guide & System Directives

## ⚠️ ABSOLUTE DEPLOYMENT PROTOCOL (CRITICAL)

**DO NOT USE RENDER.COM UNDER ANY CIRCUMSTANCES.**
The user has repeatedly stated and mandated: Render.com is **NOT USED**.
All production workloads run on a **dedicated Linux VPS (Biznet GIO)**.

### Production Server Coordinates:
- **Host / IP:** `103.150.191.121`
- **SSH User:** `heizaaa`
- **SSH Key Path (Mac):** `~/Downloads/iza-key.pem`
- **Remote App Directory:** `/home/heizaaa/mbg-assistant`
- **Process Manager:** **PM2** (`mbg-assistant`, ID: 3)
- **Direct Git Remote on Local:** `vps` (`ssh://heizaaa@103.150.191.121/home/heizaaa/mbg-assistant`)

### How to Deploy:
```bash
# 1. Verify build & tests locally
npm test
npm run build

# 2. Push to server git repository
GIT_SSH_COMMAND="ssh -i ~/Downloads/iza-key.pem" git push vps main

# 3. Build & restart on server
ssh -i ~/Downloads/iza-key.pem heizaaa@103.150.191.121 "cd /home/heizaaa/mbg-assistant && npm run build && pm2 restart mbg-assistant"

# 4. Verify logs
ssh -i ~/Downloads/iza-key.pem heizaaa@103.150.191.121 "pm2 logs mbg-assistant --lines 30 --nostream"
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

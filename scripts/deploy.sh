#!/bin/bash
set -e

# ==============================================================================
# MBG Assistant - VPS Production Deployment Script
# Target: Linux VPS (RAM 956MB)
# NOTE: DO NOT run 'npm run build' on the VPS (RAM 956MB causes OOM).
# Build must ALWAYS run locally, and dist/ is synced via rsync.
#
# Alamat VPS, user, path kunci SSH, dan folder remote TIDAK disimpan di repo.
# Salin scripts/deploy.env.example menjadi scripts/deploy.env lalu isi
# (scripts/deploy.env diabaikan oleh git). Lokasi lain bisa dipakai lewat
# DEPLOY_ENV=/path/ke/file.
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${DEPLOY_ENV:-$SCRIPT_DIR/deploy.env}"

if [ ! -f "$ENV_FILE" ]; then
  echo "❌ Error: $ENV_FILE tidak ditemukan."
  echo "   Salin scripts/deploy.env.example menjadi scripts/deploy.env, lalu isi VPS_HOST, VPS_USER, KEY_PATH, REMOTE_DIR, PM2_NAME."
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

: "${VPS_HOST:?VPS_HOST belum diisi di $ENV_FILE}"
: "${VPS_USER:?VPS_USER belum diisi di $ENV_FILE}"
: "${KEY_PATH:?KEY_PATH belum diisi di $ENV_FILE}"
: "${REMOTE_DIR:?REMOTE_DIR belum diisi di $ENV_FILE}"
: "${PM2_NAME:=mbg-assistant}"

# Sebelum deploy: bot menolak start tanpa PRIMARY_SUPER_ADMIN_ID di .env server.
echo "🚀 [Deploy] Memulai proses deployment ke VPS ($VPS_HOST)..."

# 1. Cek Kunci SSH
if [ ! -f "$KEY_PATH" ]; then
  echo "❌ Error: Kunci SSH tidak ditemukan di $KEY_PATH"
  exit 1
fi
chmod 600 "$KEY_PATH"

# 2. Build Lokal di Mac
echo "📦 [1/4] Mengompilasi TypeScript secara lokal di Mac..."
npm run build
echo "✅ Build lokal selesai (folder dist/ siap)."

# 3. Git Push ke VPS (Source code & Docs)
echo "📤 [2/4] Mengirim commit git ke repo VPS..."
GIT_SSH_COMMAND="ssh -i $KEY_PATH -o StrictHostKeyChecking=accept-new" git push vps main
echo "✅ Git push ke VPS berhasil."

# 4. Sync dist/ ke VPS via rsync
echo "🔄 [3/4] Melakukan sinkronisasi folder dist/ ke VPS via rsync..."
rsync -avz --delete -e "ssh -i $KEY_PATH -o StrictHostKeyChecking=accept-new" dist/ "${VPS_USER}@${VPS_HOST}:${REMOTE_DIR}/dist/"
echo "✅ Sinkronisasi dist/ selesai."

# 5. Restart PM2 di VPS
echo "⚡ [4/4] Me-restart proses PM2 ($PM2_NAME) di VPS..."
ssh -i "$KEY_PATH" -o StrictHostKeyChecking=accept-new "${VPS_USER}@${VPS_HOST}" "pm2 restart $PM2_NAME"

echo ""
echo "🎉 DEPLOYMENT SUKSES!"
echo "Server VPS: $VPS_HOST | PM2: $PM2_NAME online"
echo "Health Check: curl http://${VPS_HOST}:8080/health"

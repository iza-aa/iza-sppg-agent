#!/bin/bash
set -euo pipefail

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
#
# Opsional di deploy.env: APP_PORT (8080), HEALTH_ATTEMPTS (12), HEALTH_DELAY
# dalam detik (5) untuk pengecekan /health setelah restart.
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${DEPLOY_ENV:-$SCRIPT_DIR/deploy.env}"

if [ ! -f "$ENV_FILE" ]; then
  echo "❌ Error: $ENV_FILE tidak ditemukan." >&2
  echo "   Salin scripts/deploy.env.example menjadi scripts/deploy.env, lalu isi VPS_HOST, VPS_USER, KEY_PATH, REMOTE_DIR, PM2_NAME." >&2
  exit 1
fi

# shellcheck disable=SC1090
source "$ENV_FILE"

: "${VPS_HOST:?VPS_HOST belum diisi di $ENV_FILE}"
: "${VPS_USER:?VPS_USER belum diisi di $ENV_FILE}"
: "${KEY_PATH:?KEY_PATH belum diisi di $ENV_FILE}"
: "${REMOTE_DIR:?REMOTE_DIR belum diisi di $ENV_FILE}"
: "${PM2_NAME:=mbg-assistant}"

for option in APP_PORT HEALTH_ATTEMPTS HEALTH_DELAY; do
  value="${!option:-}"
  if [ -n "$value" ] && ! echo "$value" | grep -Eq '^[0-9]+$'; then
    echo "❌ Error: $option harus berupa angka (sekarang: $value)." >&2
    exit 1
  fi
done
APP_PORT="${APP_PORT:-8080}"
HEALTH_ATTEMPTS="${HEALTH_ATTEMPTS:-12}"
HEALTH_DELAY="${HEALTH_DELAY:-5}"

# Hanya deploy apa yang sudah ada di branch main: script ini membangun working tree
# sekarang lalu mendorong main ke VPS, jadi branch lain atau perubahan yang belum
# di-commit membuat source di VPS berbeda dari yang berjalan.
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [ "$BRANCH" != "main" ] || [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "❌ Error: deploy hanya dari branch main tanpa perubahan yang belum di-commit (branch sekarang: $BRANCH)." >&2
  exit 1
fi

echo "🚀 [Deploy] Memulai proses deployment ke VPS ($VPS_HOST)..."

# 1. Cek Kunci SSH
if [ ! -f "$KEY_PATH" ]; then
  echo "❌ Error: Kunci SSH tidak ditemukan di $KEY_PATH" >&2
  exit 1
fi
# ssh menolak kunci yang bisa dibaca group/lain; perbaiki izinnya hanya bila perlu.
KEY_MODE="$(stat -f '%Lp' "$KEY_PATH" 2>/dev/null || stat -c '%a' "$KEY_PATH" 2>/dev/null || true)"
if [ $(( 0$KEY_MODE & 077 )) -ne 0 ]; then
  chmod 600 "$KEY_PATH"
fi

# 2. Build Lokal di Mac
echo "📦 [1/4] Mengompilasi TypeScript secara lokal di Mac..."
npm run build
echo "✅ Build lokal selesai (folder dist/ siap)."

# 3. Git Push ke VPS (Source code & Docs)
echo "📤 [2/4] Mengirim commit git ke repo VPS..."
GIT_SSH_COMMAND="ssh -i \"$KEY_PATH\" -o StrictHostKeyChecking=accept-new" git push vps main
echo "✅ Git push ke VPS berhasil."

# 4. Sync dist/ ke VPS via rsync
echo "🔄 [3/4] Melakukan sinkronisasi folder dist/ ke VPS via rsync..."
rsync -avz --delete -e "ssh -i \"$KEY_PATH\" -o StrictHostKeyChecking=accept-new" dist/ "${VPS_USER}@${VPS_HOST}:${REMOTE_DIR}/dist/"
echo "✅ Sinkronisasi dist/ selesai."

# 5. Restart PM2 di VPS
echo "⚡ [4/4] Me-restart proses PM2 ($PM2_NAME) di VPS..."
ssh -i "$KEY_PATH" -o StrictHostKeyChecking=accept-new "${VPS_USER}@${VPS_HOST}" "pm2 restart \"$PM2_NAME\""

# "pm2 restart" sukses walau aplikasi mati segera setelah start, dan dist/ lama sudah
# diganti, jadi deploy baru dianggap berhasil kalau aplikasi sendiri menjawab /health.
echo "🩺 [4/4] Menunggu /health di port $APP_PORT..."
if ! ssh -i "$KEY_PATH" -o StrictHostKeyChecking=accept-new "${VPS_USER}@${VPS_HOST}" \
  "APP_PORT='$APP_PORT' HEALTH_ATTEMPTS='$HEALTH_ATTEMPTS' HEALTH_DELAY='$HEALTH_DELAY' PM2_NAME='$PM2_NAME' bash -s" \
  < "$SCRIPT_DIR/remote-health-check.sh"; then
  echo "❌ DEPLOY GAGAL: proses sudah di-restart, tetapi aplikasi tidak lolos health check." >&2
  echo "   dist/ di server sudah yang baru. Periksa di VPS: pm2 describe $PM2_NAME && pm2 logs $PM2_NAME --lines 50" >&2
  exit 1
fi

echo ""
echo "🎉 DEPLOYMENT SUKSES!"
echo "Server VPS: $VPS_HOST | PM2: $PM2_NAME online dan sehat"
echo "Health Check: curl http://${VPS_HOST}:${APP_PORT}/health"

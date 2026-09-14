#!/bin/bash
set -e

# ==============================================================================
# MBG Assistant - VPS Production Deployment Script
# Target: Linux VPS 103.150.191.121 (Biznet GIO)
# NOTE: DO NOT run 'npm run build' on the VPS (RAM 956MB causes OOM).
# Build must ALWAYS run locally, and dist/ is synced via rsync.
# ==============================================================================

VPS_HOST="103.150.191.121"
VPS_USER="heizaaa"
KEY_PATH="$HOME/Downloads/iza-key.pem"
REMOTE_DIR="/home/heizaaa/mbg-assistant"
PM2_NAME="mbg-assistant"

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

#!/usr/bin/env bash
# Dijalankan DI VPS oleh scripts/deploy.sh (lewat "bash -s"), bukan di mesin lokal.
#
# "pm2 restart" selalu berakhir sukses walau aplikasi mati segera setelah start,
# sedangkan dist/ lama sudah diganti oleh rsync --delete. Jadi keberhasilan deploy
# ditentukan oleh aplikasi sendiri: /health harus menjawab 200.
#
# Environment: APP_PORT (8080), HEALTH_ATTEMPTS (12), HEALTH_DELAY dalam detik (5),
# PM2_NAME (untuk menampilkan status saat gagal).
# Exit: 0 sehat, 1 tidak sehat, 2 pengecekan tidak bisa dijalankan.
set -u

PORT="${APP_PORT:-8080}"
ATTEMPTS="${HEALTH_ATTEMPTS:-12}"
DELAY="${HEALTH_DELAY:-5}"
URL="http://127.0.0.1:${PORT}/health"

probe() {
  if command -v node >/dev/null 2>&1; then
    node -e '
      const http = require("node:http");
      const request = http.get(process.argv[1], (response) => {
        response.resume();
        process.exit(response.statusCode === 200 ? 0 : 1);
      });
      request.on("error", () => process.exit(1));
      request.setTimeout(5000, () => { request.destroy(); process.exit(1); });
    ' "$URL"
  elif command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 5 "$URL" >/dev/null
  else
    return 2
  fi
}

for ((attempt = 1; attempt <= ATTEMPTS; attempt++)); do
  probe
  result=$?
  if [ "$result" -eq 0 ]; then
    echo "✅ /health menjawab 200 (percobaan $attempt dari $ATTEMPTS)."
    exit 0
  fi
  if [ "$result" -eq 2 ]; then
    echo "❌ Node dan curl tidak ditemukan di PATH, /health tidak bisa dicek." >&2
    exit 2
  fi
  [ "$attempt" -lt "$ATTEMPTS" ] && sleep "$DELAY"
done

echo "❌ Aplikasi tidak menjawab /health ($URL) setelah $ATTEMPTS percobaan." >&2
if [ -n "${PM2_NAME:-}" ] && command -v pm2 >/dev/null 2>&1; then
  pm2 describe "$PM2_NAME" >&2
fi
exit 1

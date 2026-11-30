#!/bin/bash
# E2E用サーバー（一時フォルダのデータベースを使う。実データには触れない）
set -e
cd "$(dirname "$0")/.."
DIR=/tmp/atf-e2e
rm -rf "$DIR" && mkdir -p "$DIR"
export DATABASE_URL="file:$DIR/atf.db" ATF_DATA_DIR="$DIR/data" ATF_DISABLE_AUTO_BACKUP=1 NEXT_TELEMETRY_DISABLED=1
npx prisma migrate deploy >/dev/null
exec npx next start -H 127.0.0.1 -p 3331

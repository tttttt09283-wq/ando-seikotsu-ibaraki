#!/bin/bash
# デモ版（練習用）。実データとは別のデータベース（data/demo.db）を使います。
cd "$(dirname "$0")"
PORT=3339
export ATF_DEMO=1 DATABASE_URL="file:../data/demo.db" ATF_DISABLE_AUTO_BACKUP=1 NEXT_TELEMETRY_DISABLED=1
mkdir -p data
npx prisma migrate deploy >/dev/null || exit 1
npx tsx scripts/seed-demo.ts
echo "▶ デモ版を起動しています（http://localhost:$PORT）。実データには影響しません。"
( for i in $(seq 1 60); do sleep 1; if curl -sf -o /dev/null "http://localhost:$PORT/setup"; then open "http://localhost:$PORT"; break; fi; done ) &
exec npx next start -H 127.0.0.1 -p $PORT

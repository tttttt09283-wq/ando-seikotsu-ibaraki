#!/bin/bash
# E2E 用：専用DB（atf_e2e）を作り直し、デモデータとモックの現場シートを用意してサーバーを起動する
set -e
cd "$(dirname "$0")/.."
export DATABASE_URL="postgres://postgres@127.0.0.1:54322/atf_e2e" AUTH_MODE=local ALLOW_LOCAL_AUTH_IN_PRODUCTION=1 SESSION_SECRET=e2e-session-secret-0123456789abcdef0123 \
  SHEETS_MODE=mock SYNC_SCHEDULER=off CRON_SECRET=e2e-cron-secret-0123456789abcdef0123456 PDF_STORAGE=local NEXT_TELEMETRY_DISABLED=1
psql -h 127.0.0.1 -p 54322 -U postgres -q -c "drop database if exists atf_e2e with (force)" -c "create database atf_e2e" >/dev/null
npx tsx scripts/migrate.ts >/dev/null
npx tsx scripts/seed-demo.ts >/dev/null
npx tsx scripts/create-admin.ts admin@example.com e2e-password-123 "本部 管理者" >/dev/null
rm -rf data/storage data/mock-sheet.json
mkdir -p data
cat > data/mock-sheet.json <<'JSON'
{"ホーム":[["ATF FIELD 現場管理"]],
 "作業日報":[["作業日","氏名","現場名","工種","人工数","残業時間","作業内容","備考","レコードID","作成日時","更新日時"],
  ["2026/11/10","山田 太郎","松原現場","配管","1","2","配管工事","","r-001","",""],
  ["2026/11/10","佐藤 次郎","松原現場","配管","1","","配管工事","","r-002","",""],
  ["2026/11/16","山田 太郎","松原現場","配管","1","","配管工事","","","",""],
  ["2026/11/17","山田 太郎","松原現場","配管","1","","","","r-004","",""],
  ["2026/11/18","知らない人","松原現場","配管","1","","","","r-005","",""]],
 "経費入力":[["利用日","氏名","現場名","経費科目","支払先","金額（税込）","支払方法","領収書URL","備考","レコードID","作成日時","更新日時"],
  ["2026/11/10","山田 太郎","松原現場","高速代","NEXCO","1,015","スタッフ立替","","","e-001","",""]],
 "現場予定":[["作業日","現場名","集合時間","現場住所","担当スタッフ","作業内容","注意事項","レコードID"]],
 "月間実績":[["対象月"]],
 "補助マスタ":[["スタッフ名","現場名","工種","経費科目","支払方法","人工数"]]}
JSON
exec npx next start -H 127.0.0.1 -p 3401

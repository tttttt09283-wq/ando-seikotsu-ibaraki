#!/bin/bash
# ATF Invoice Manager 起動（ダブルクリックでサーバーを起動し、ブラウザで開きます）
# データベースは初期化しません。このウィンドウを閉じるか Ctrl+C で停止します。
cd "$(dirname "$0")"
PORT=3330
URL="http://localhost:$PORT"
if [ ! -d node_modules ] || [ ! -d .next ]; then
  echo "初回セットアップがまだです。「初回セットアップ.command」を先に実行してください。"
  read -p "Enterキーで閉じます"; exit 1
fi
if curl -sf -o /dev/null "$URL/setup"; then
  echo "すでに起動しています。ブラウザで開きます。"; open "$URL"; exit 0
fi
[ -f .env ] || cp .env.example .env
echo "▶ データベースの更新を確認しています（データは消しません）..."
npx prisma migrate deploy >/dev/null || { echo "データベースの確認に失敗しました。"; read -p "Enterキーで閉じます"; exit 1; }
echo "▶ ATF Invoice Manager を起動しています... ($URL)"
echo "   停止するには、このウィンドウで Ctrl+C を押すか、ウィンドウを閉じてください。"
echo "   ※ 停止している間は、自動バックアップと通知は動きません。"
( for i in $(seq 1 60); do sleep 1; if curl -sf -o /dev/null "$URL/setup"; then open "$URL"; break; fi; done ) &
NEXT_TELEMETRY_DISABLED=1 exec npx next start -H 127.0.0.1 -p $PORT

#!/bin/bash
# アプリを起動していなくても手動バックアップを取ります（データベースとファイルをZIPに保存）
cd "$(dirname "$0")"
[ -f .env ] || cp .env.example .env
npx tsx scripts/backup-now.ts
read -p "Enterキーで閉じます"

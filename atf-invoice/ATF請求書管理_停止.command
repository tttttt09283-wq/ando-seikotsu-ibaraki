#!/bin/bash
# 起動中の ATF Invoice Manager を停止します（データは消えません）
pkill -f "next start -H 127.0.0.1 -p 3330" && echo "停止しました。" || echo "起動していませんでした。"
pkill -f "next start -H 127.0.0.1 -p 3339" >/dev/null 2>&1
read -p "Enterキーで閉じます"

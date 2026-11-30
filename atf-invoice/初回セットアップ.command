#!/bin/bash
# ATF Invoice Manager 初回セットアップ（最初に1回だけダブルクリック）
cd "$(dirname "$0")"
echo "=============================================="
echo " ATF Invoice Manager 初回セットアップ"
echo "=============================================="
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js が見つかりません。https://nodejs.org/ja から「LTS版（22以上）」をインストールしてから、もう一度ダブルクリックしてください。"
  read -p "Enterキーで閉じます"; exit 1
fi
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
NODE_MINOR=$(node -p "process.versions.node.split('.')[1]")
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 13 ]; }; then
  echo "Node.js のバージョンが古いです（$(node -v)）。22.13 以上をインストールしてください。"
  read -p "Enterキーで閉じます"; exit 1
fi
case "$(pwd)" in
  *CloudStorage*|*"Google Drive"*|*iCloud*|*"Mobile Documents"*|*OneDrive*|*Dropbox*)
    echo "【注意】このフォルダはクラウド同期フォルダの中にあります。"
    echo "データベースが壊れるおそれがあるため、アプリのフォルダは同期されない場所（例：書類フォルダ直下ではなく ~/ATF_App）に置いてください。"
    read -p "それでも続ける場合は y を入力してEnter: " yn; [ "$yn" = "y" ] || exit 1;;
esac
[ -f .env ] || cp .env.example .env
mkdir -p data
echo "▶ 必要な部品をインストールしています（数分かかります）..."
npm ci || npm install || { echo "インストールに失敗しました。インターネット接続を確認してください。"; read -p "Enterキーで閉じます"; exit 1; }
echo "▶ PDF作成用のブラウザ部品（Chromium）をインストールしています..."
npx playwright install chromium || { echo "Chromium のインストールに失敗しました。"; read -p "Enterキーで閉じます"; exit 1; }
echo "▶ データベースを準備しています（既存のデータは消しません）..."
npx prisma migrate deploy || { echo "データベースの準備に失敗しました。"; read -p "Enterキーで閉じます"; exit 1; }
echo "▶ アプリをビルドしています..."
NEXT_TELEMETRY_DISABLED=1 npx next build || { echo "ビルドに失敗しました。"; read -p "Enterキーで閉じます"; exit 1; }
chmod +x ./*.command 2>/dev/null
echo ""
echo "✅ セットアップが完了しました。"
echo "   次からは「ATF請求書管理_起動.command」をダブルクリックして起動してください。"
read -p "Enterキーで閉じます"

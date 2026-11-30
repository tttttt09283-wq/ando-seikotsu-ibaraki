@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ATF Invoice Manager 初回セットアップ（Windows）
where node >nul 2>nul || (echo Node.js 22.13 以上をインストールしてください https://nodejs.org/ja & pause & exit /b 1)
if not exist .env copy .env.example .env >nul
if not exist data mkdir data
call npm ci || call npm install || (echo インストールに失敗しました & pause & exit /b 1)
call npx playwright install chromium || (echo Chromiumのインストールに失敗しました & pause & exit /b 1)
call npx prisma migrate deploy || (echo データベースの準備に失敗しました & pause & exit /b 1)
set NEXT_TELEMETRY_DISABLED=1
call npx next build || (echo ビルドに失敗しました & pause & exit /b 1)
echo セットアップが完了しました。次から「ATF請求書管理_起動.bat」で起動してください。
pause

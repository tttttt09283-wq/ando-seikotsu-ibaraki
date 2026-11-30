@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist .next (echo 先に「初回セットアップ.bat」を実行してください & pause & exit /b 1)
if not exist .env copy .env.example .env >nul
call npx prisma migrate deploy >nul || (echo データベースの確認に失敗しました & pause & exit /b 1)
echo ATF Invoice Manager を起動します http://localhost:3330 （停止はこの画面を閉じる）
start "" cmd /c "timeout /t 8 >nul & start http://localhost:3330"
set NEXT_TELEMETRY_DISABLED=1
call npx next start -H 127.0.0.1 -p 3330

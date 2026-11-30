# ATF OFFICE ― 本部 業務・経営管理システム（＋ ATF FIELD 現場スプレッドシート）

現場スタッフは Google スプレッドシート「ATF FIELD 現場管理」に日報・経費を入力するだけ。
本部はこの Web アプリで、日報・経費の確認、人件費、売上、請求書、入金、経営分析（PL）、資金繰り、月締めまで管理します。

```
現場スタッフ ──入力──▶ ATF FIELD（Googleスプレッドシート）
                              │  5分ごとに自動取得（Google Sheets API）
                              ▼
本部担当者 ──操作──▶ ATF OFFICE（このアプリ）──▶ PostgreSQL（Supabase）
                              │  スタッフ名・現場名・工種・経費科目・現場予定だけを書き戻す
                              └──────────────▶ ATF FIELD（給与・単価・利益は書かない）
```

関連文書：[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)／[TASKS.md](TASKS.md)（完成・未完成の一覧）／[DECISIONS.md](DECISIONS.md)／[TEST_REPORT.md](TEST_REPORT.md)
設定手順：[Supabase](docs/01_Supabase設定手順.md)／[Google Cloud](docs/02_GoogleCloud設定手順.md)／[現場スプレッドシート](docs/03_現場スプレッドシート設定手順.md)／[公開（デプロイ）](docs/04_デプロイ手順.md)
マニュアル：[本部操作](docs/05_本部操作マニュアル.md)／[現場操作](docs/06_現場操作マニュアル.md)／[バックアップ・復元](docs/07_バックアップ・復元手順.md)

## このパソコンで動かす（開発・試用）

必要なもの：Node.js 20.9 以上、PostgreSQL 15 以上（Supabase でも可）

```bash
cp .env.example .env.local
```
```bash
npm ci
```
```bash
npx playwright install chromium
```
```bash
npm run db:migrate
```
```bash
npx tsx scripts/create-admin.ts あなたのメール パスワード10文字以上 "本部 管理者"
```
```bash
npm run build
```
```bash
npm start
```

- ローカルURL：**http://127.0.0.1:3400**（開発モードは `npm run dev`）
- `.env.local` の `AUTH_MODE=local` はこのパソコンでの試用・テスト用のログイン方式です。インターネットに公開するときは `AUTH_MODE=supabase` にします。
- `SHEETS_MODE=mock` のときは本物の Google ではなく `data/mock-sheet.json` を現場シートとして使います（Google の設定前に動きを確認できます）。
- 練習用のデータが必要なら（データベース名に dev/demo/test/e2e を含む場合だけ）：`npm run db:seed-demo`

## 主なコマンド

| 目的 | コマンド |
|---|---|
| 型チェック | `npm run typecheck` |
| Lint | `npm run lint` |
| 単体・結合テスト（ローカルの PostgreSQL が必要） | `npm test` |
| 画面のテスト（E2E） | `npm run test:e2e` |
| 本番ビルド | `npm run build` |
| マイグレーション（既存データは消さない） | `npm run db:migrate` |

## フォルダ構成

```
supabase/migrations/   データベース（テーブル・制約・RLS・月締め保護のトリガー）
supabase/cron-setup.sql  Supabase Cron で5分ごとの自動同期を設定するSQL
apps-script/Code.gs    現場スプレッドシートを自動構築する Google Apps Script（setupATFField）
src/lib/sheets/        Google Sheets 連携（列定義・API・モック・検証・同期・本部→現場の反映）
src/lib/calc/          計算（金額・税・日付・人件費・売上・PL）
src/lib/server/        DB接続（利用者ごとに RLS を適用）・ログイン・業務処理
src/app/(office)/      本部の画面
tests/                 単体・結合・E2E テスト
```

## 必要な費用（目安。契約前に各社の最新の料金ページで確認してください）

| サービス | 用途 | 費用の目安 |
|---|---|---|
| Google スプレッドシート・Apps Script・Sheets API | 現場シート・自動取得 | 無料（通常の利用回数の範囲） |
| Supabase | データベース・ログイン・PDF保存・自動同期の時計 | 無料プランあり。業務で毎日使うなら有料プラン（Pro：月25ドル程度〜）を推奨（無料プランは一時停止・容量の制限あり） |
| アプリの置き場所 | 本部画面の公開 | 選択肢は [デプロイ手順](docs/04_デプロイ手順.md)。Vercel は商用利用に有料プラン（Pro）が必要。PDF作成（Chromium）を動かせる常時起動型のサーバー（月5〜10ドル程度〜）でも可 |

有料契約・本番公開は、あなたの承認なしには行っていません。

## 運用開始前に必要な作業（チェックリスト）

1. Supabase のプロジェクト作成・マイグレーション適用・管理者の作成（docs/01）
2. Google Cloud のサービスアカウント作成と鍵の設定（docs/02）
3. 現場スプレッドシートの作成と Apps Script の実行、サービスアカウントへの共有（docs/03）
4. 本部画面の「スプレッドシート連携」で URL 登録 →「接続テスト」→「現場シートに反映」→「今すぐ更新」
5. 会社情報（登録番号・振込先）、スタッフと支給単価、取引先、現場と請求単価の登録
6. 公開（docs/04）と自動同期（Supabase Cron）の設定、HTTPS・`COOKIE_SECURE=1`
7. 権限の確認：経理担当に給与が見えないこと、ログインしていない人が見られないこと
8. バックアップの確認（docs/07）：Supabase のバックアップ設定と、CSV の定期出力

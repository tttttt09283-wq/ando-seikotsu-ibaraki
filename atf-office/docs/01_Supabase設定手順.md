# Supabase の設定手順（データベース・ログイン・PDF保存）

※ Supabase の画面の名前は変わることがあります。見つからないときは、似た名前のメニューを探してください。

## 1. プロジェクトを作る
1. https://supabase.com を開き、右上の **「Sign in」** からログイン（Google アカウントで可）。
2. **「New project」** を押す。
3. 入力：
   - **Name**：`atf-office`
   - **Database Password**：**「Generate a password」** を押して作り、メモ帳などに必ず保存（あとで使います）
   - **Region**：`Northeast Asia (Tokyo)`
4. **「Create new project」** を押し、数分待ちます。
   - プランの選択画面が出た場合、試用は Free、業務で使い始めるときは有料プランを検討してください（契約はご自身の判断で行ってください）。

## 2. データベースの接続文字列（DATABASE_URL）
1. プロジェクトの画面上部の **「Connect」** を押す。
2. **「Connection string」** の **「Session pooler」**（または Direct connection）の URI をコピー。
3. `[YOUR-PASSWORD]` の部分を、手順1で保存したパスワードに置き換える。
4. これを環境変数 **`DATABASE_URL`** に設定します。

## 3. テーブルを作る（マイグレーション）
パソコンのターミナルで、`atf-office` フォルダの中で：
```bash
DATABASE_URL='（手順2の文字列）' npm run db:migrate
```
- 「マイグレーション完了」と出れば成功です。何度実行しても、既存のデータは消えません。

## 4. ログイン（Auth）の設定
1. 左メニュー **「Authentication」** → **「Sign In / Providers」**（または Providers）→ **Email** が有効になっていることを確認。
2. **「Allow new users to sign up」（新規登録を許可）を OFF** にします（利用者は管理者だけが追加します）。
3. 左メニュー **「Project Settings」** → **「API Keys」**（または API）を開き、次をコピー：
   - **Project URL** → 環境変数 `NEXT_PUBLIC_SUPABASE_URL`
   - **anon / publishable key** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role / secret key** → `SUPABASE_SERVICE_ROLE_KEY`（**絶対に他人に見せない・ブラウザに出さない**）
4. 環境変数 `AUTH_MODE=supabase` にします。

## 5. 最初の管理者を作る
```bash
AUTH_MODE=supabase npx tsx scripts/create-admin.ts あなたのメール パスワード10文字以上 "本部 管理者"
```
2人目以降は、本部画面の **「設定」→「利用者と権限」** から追加します。

## 6. PDF の保存場所（Storage）
1. 左メニュー **「Storage」** → **「New bucket」**。
2. 名前：`atf-private`、**「Public bucket」は OFF（非公開）** のまま作成。
3. 環境変数 `PDF_STORAGE=supabase`、`SUPABASE_STORAGE_BUCKET=atf-private` を設定。

## 7. 自動同期（5分ごと）
アプリを公開したあと（docs/04）、左メニュー **「SQL Editor」** で `supabase/cron-setup.sql` の中身を貼り付け、
`YOUR-APP-URL` と `YOUR-CRON-SECRET`（環境変数 `CRON_SECRET` と同じ）を書き換えて **「Run」**。
- 確認：`select * from cron.job_run_details order by start_time desc limit 20;`

## 8. バックアップ
**「Project Settings」→「Database」→「Backups」** で自動バックアップの状況を確認できます（プランにより保存期間が違います）。詳細は docs/07。

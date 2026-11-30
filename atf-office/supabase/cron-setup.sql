-- 自動同期（5分ごと）を Supabase Cron で動かす設定。Supabase の「SQL Editor」で、URL と合言葉を書き換えてから1回だけ実行します。
-- ・YOUR-APP-URL：公開したアプリのURL（例：https://atf-office.example.com）
-- ・YOUR-CRON-SECRET：環境変数 CRON_SECRET と同じ文字列
-- 合言葉は Vault に保存し、SQL に直接残さないようにしています。
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret('YOUR-CRON-SECRET', 'atf_cron_secret');
select cron.schedule(
  'atf-sheet-sync',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://YOUR-APP-URL/api/cron/sync',
       headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'atf_cron_secret'))
     ) $$
);
-- 止めるとき：select cron.unschedule('atf-sheet-sync');
-- 実行結果の確認：select * from cron.job_run_details order by start_time desc limit 20;

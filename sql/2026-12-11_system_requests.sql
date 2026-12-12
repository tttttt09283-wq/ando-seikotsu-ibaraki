-- システムの改善リクエスト（適用済み 2026-12-11）
-- 管理画面「システム改善リクエスト」から、スタッフが「こう変えてほしい」を書く。
-- 定期的に動く AI（Claude Code の自動実行）が受け付けたリクエストを読み、変更を作って PR を出し、status を「確認待ち」にする。
-- 院長（管理者）が画面で中身を確認して「承認して公開」を押すと「承認」になり、次の自動実行で公開（main にマージ）→「公開済み」。
-- データベースの変更・お金・個人情報・権限に関わるものは自動で進めず「相談」にして、人と相談してから進める。
-- status：受付 → 対応中 → 確認待ち → 承認 → 公開済み ／ 相談・見送り・取り下げ
create table if not exists public.system_requests(
  id bigserial primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by integer,
  created_by_name text,
  store_id integer,
  category text not null default '改善' check (category in ('改善','不具合','新しい機能','設定','その他')),
  title text not null check (length(title) between 1 and 200),
  body text not null check (length(body) between 1 and 5000),
  urgency text not null default 'ふつう' check (urgency in ('急ぎ','ふつう','いつでも')),
  status text not null default '受付' check (status in ('受付','対応中','確認待ち','承認','公開済み','相談','見送り','取り下げ')),
  ai_summary text,          -- AI が作った変更の説明（何をどう変えたか・確かめたこと）
  ai_question text,         -- AI からの質問・相談（status=相談 のとき）
  answer text,              -- 質問への答え（院長が書く）
  pr_url text,
  approved_by_name text,
  approved_at timestamptz,
  published_at timestamptz,
  note text
);
create index if not exists system_requests_status_idx on public.system_requests(status, created_at);
alter table public.system_requests enable row level security;
create policy system_requests_staff on public.system_requests for all to authenticated using (is_staff()) with check (is_staff());
grant select, insert, update on public.system_requests to authenticated;
grant usage, select on sequence public.system_requests_id_seq to authenticated;
-- 承認・見送りは管理者だけ（データベースでも止める）
create or replace function public.system_requests_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare admin boolean;
begin
  new.updated_at := now();
  -- サーバー（service_role）と、ログインなしの直接操作（AI の自動実行が使うデータベース接続）は通す
  -- （security definer の中では current_user が持ち主になるので、current_user では判定しない）
  if auth.role() = 'service_role' or auth.uid() is null then return new; end if;
  select exists(select 1 from public.clinic_staff where auth_uid = auth.uid() and role in ('admin','manager')) into admin;
  if new.status is distinct from old.status and new.status in ('承認','見送り') and not coalesce(admin,false) then
    raise exception '承認・見送りは管理者だけができます';
  end if;
  return new;
end $$;
drop trigger if exists trg_system_requests_guard on public.system_requests;
create trigger trg_system_requests_guard before update on public.system_requests for each row execute function public.system_requests_guard();

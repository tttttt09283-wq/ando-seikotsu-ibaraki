-- イベント企画：データ取りを細かくする
--  1) campaign_visits … ページを開いた人（同じ端末・同じ院・同じ企画は1行。開いた回数と最初/最後の時刻、最初の経路）
--     袋をあけなかった人も数えられるので「開いた→あけた→決めた→LINE→来院」の流れが経路ごとに見える
--  2) campaign_draws.ref_code … お友達に教えた人の確認コード（だれの紹介で来たか）
-- 既存の表・行はそのまま。読めるのはログイン中のスタッフ（is_staff）だけ。患者様のページは関数経由でしか書けない。

create table if not exists public.campaign_visits (
  id           bigserial primary key,
  campaign_id  text not null references public.campaigns(id),
  clinic       text not null check (clinic ~ '^[a-z0-9_-]{2,30}$'),
  visitor_id   text not null check (visitor_id ~ '^[A-Za-z0-9-]{8,64}$'),
  via          text check (via is null or via ~ '^[a-z0-9_-]{1,20}$'),
  ref_code     text check (ref_code is null or ref_code ~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  visits       integer not null default 1,
  first_at     timestamptz not null default now(),
  last_at      timestamptz not null default now(),
  unique (campaign_id, clinic, visitor_id)
);
create index if not exists campaign_visits_campaign_clinic on public.campaign_visits (campaign_id, clinic);

alter table public.campaign_visits enable row level security;
drop policy if exists campaign_visits_staff_select on public.campaign_visits;
create policy campaign_visits_staff_select on public.campaign_visits for select to authenticated using (public.is_staff());
revoke all on public.campaign_visits from anon;
revoke insert, update, delete, truncate on public.campaign_visits from authenticated;
grant select on public.campaign_visits to authenticated;

alter table public.campaign_draws add column if not exists ref_code text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'campaign_draws_ref_code_check') then
    alter table public.campaign_draws add constraint campaign_draws_ref_code_check check (ref_code is null or ref_code ~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$');
  end if;
end $$;

-- 患者様のページから：ページを開いた
create or replace function public.record_campaign_visit(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  cid text := p->>'campaign';
  cl  text := p->>'clinic';
  vid text := p->>'visitor_id';
  vi  text := nullif(lower(p->>'via'), '');
  rf  text := nullif(upper(p->>'ref'), '');
begin
  if not exists (select 1 from campaigns where id = cid and is_active) then return false; end if;
  if cl is null or cl !~ '^[a-z0-9_-]{2,30}$' then return false; end if;
  if vid is null or vid !~ '^[A-Za-z0-9-]{8,64}$' then return false; end if;
  if vi is not null and vi !~ '^[a-z0-9_-]{1,20}$' then vi := null; end if;
  if rf is not null and rf !~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$' then rf := null; end if;
  insert into campaign_visits (campaign_id, clinic, visitor_id, via, ref_code)
  values (cid, cl, vid, vi, rf)
  on conflict (campaign_id, clinic, visitor_id) do update
    set visits = least(campaign_visits.visits + 1, 100000), last_at = now();
  return true;
exception when others then
  return false;
end;
$$;

-- 袋をあけた／選んだ：経路（via）と紹介元（ref）も最初の1回だけ残す。自分のコードは紹介元にしない
create or replace function public.record_campaign_draw(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  cid text := p->>'campaign';
  cl  text := p->>'clinic';
  vid text := p->>'visitor_id';
  cd  text := p->>'code';
  off text[];
  ch  text := nullif(p->>'chosen', '');
  vi  text := nullif(lower(p->>'via'), '');
  rf  text := nullif(upper(p->>'ref'), '');
begin
  if not exists (select 1 from campaigns where id = cid and is_active) then return false; end if;
  if cl is null or cl !~ '^[a-z0-9_-]{2,30}$' then return false; end if;
  if vid is null or vid !~ '^[A-Za-z0-9-]{8,64}$' then return false; end if;
  if cd is null or cd !~ '^[A-Z0-9-]{6,16}$' then return false; end if;
  if vi is not null and vi !~ '^[a-z0-9_-]{1,20}$' then vi := null; end if;
  if rf is not null and (rf !~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$' or rf = cd) then rf := null; end if;
  select coalesce(array_agg(left(x, 20)), '{}') into off
    from (select jsonb_array_elements_text(coalesce(p->'offered', '[]'::jsonb)) x limit 6) s
    where x ~ '^[a-z0-9_-]{1,20}$';
  if ch is not null and not (ch = any(off)) then return false; end if;

  insert into campaign_draws (campaign_id, clinic, visitor_id, code, offered, chosen, chosen_at, via, ref_code)
  values (cid, cl, vid, cd, off, ch, case when ch is not null then now() end, vi, rf)
  on conflict (campaign_id, clinic, visitor_id) do update
    set chosen = coalesce(campaign_draws.chosen, excluded.chosen),
        chosen_at = coalesce(campaign_draws.chosen_at, excluded.chosen_at)
    where campaign_draws.code = excluded.code and excluded.chosen = any(campaign_draws.offered);
  return true;
exception when others then
  return false;
end;
$$;

revoke all on function public.record_campaign_visit(jsonb) from public;
grant execute on function public.record_campaign_visit(jsonb) to anon, authenticated;

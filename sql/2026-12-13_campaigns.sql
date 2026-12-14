-- イベント企画（クリスマスプレゼントなど、患者様向けの特典企画）の記録
-- ・campaigns：実施した企画の一覧（企画の数を数える・期間やメモを残す）。スタッフが追加・編集できる。
-- ・campaign_draws：患者様が袋をあけた1回ごとの記録。院・出た特典3つ・選んだ特典・押したボタン・来院で使ったか。
--   個人情報は入れない（端末ごとの匿名IDと、特典の確認コードだけ）。
-- 書き込み：患者様のページからは record_campaign_draw() / record_campaign_action() だけ（anon は表を直接さわれない）。
--           来院で使ったことの記録は redeem_campaign_code()（ログイン中のスタッフだけ）。
-- 読めるのはログイン中のスタッフ（is_staff）だけ。既存の表は変更しない。

create table if not exists public.campaigns (
  id          text primary key check (id ~ '^[a-z0-9_-]{2,40}$'),
  name        text not null,
  start_date  date,
  end_date    date,
  page_path   text,
  notes       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.campaign_draws (
  id           bigserial primary key,
  campaign_id  text not null references public.campaigns(id),
  clinic       text not null check (clinic ~ '^[a-z0-9_-]{2,30}$'),
  visitor_id   text not null check (visitor_id ~ '^[A-Za-z0-9-]{8,64}$'),
  code         text not null unique check (code ~ '^[A-Z0-9-]{6,16}$'),
  offered      text[] not null default '{}',
  chosen       text,
  created_at   timestamptz not null default now(),
  chosen_at    timestamptz,
  line_at      timestamptz,
  booking_at   timestamptz,
  redeemed_at  timestamptz,
  redeemed_by  uuid,
  unique (campaign_id, clinic, visitor_id)
);
create index if not exists campaign_draws_campaign_clinic on public.campaign_draws (campaign_id, clinic);

alter table public.campaigns enable row level security;
alter table public.campaign_draws enable row level security;

drop policy if exists campaigns_staff_select on public.campaigns;
create policy campaigns_staff_select on public.campaigns for select to authenticated using (public.is_staff());
drop policy if exists campaigns_staff_insert on public.campaigns;
create policy campaigns_staff_insert on public.campaigns for insert to authenticated with check (public.is_staff());
drop policy if exists campaigns_staff_update on public.campaigns;
create policy campaigns_staff_update on public.campaigns for update to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists campaign_draws_staff_select on public.campaign_draws;
create policy campaign_draws_staff_select on public.campaign_draws for select to authenticated using (public.is_staff());

revoke all on public.campaigns from anon;
revoke all on public.campaign_draws from anon;
revoke delete, truncate on public.campaigns from authenticated;
revoke insert, update, delete, truncate on public.campaign_draws from authenticated;
grant select, insert, update on public.campaigns to authenticated;
grant select on public.campaign_draws to authenticated;

-- 最初の企画
insert into public.campaigns (id, name, start_date, end_date, page_path, notes)
values ('xmas2026', '2026 クリスマスプレゼント', '2026-12-14', '2027-01-31', '/christmas',
        'サンタの袋から特典が3つ出て、1つ選ぶ。LINEで予約へ誘導。')
on conflict (id) do nothing;

-- 患者様のページから：袋をあけた（offered）／特典を選んだ（chosen）を記録する
-- 同じ端末・同じ院・同じ企画は1行だけ。選んだ特典はあとから変えられない。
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
begin
  if not exists (select 1 from campaigns where id = cid and is_active) then return false; end if;
  if cl is null or cl !~ '^[a-z0-9_-]{2,30}$' then return false; end if;
  if vid is null or vid !~ '^[A-Za-z0-9-]{8,64}$' then return false; end if;
  if cd is null or cd !~ '^[A-Z0-9-]{6,16}$' then return false; end if;
  select coalesce(array_agg(left(x, 20)), '{}') into off
    from (select jsonb_array_elements_text(coalesce(p->'offered', '[]'::jsonb)) x limit 6) s
    where x ~ '^[a-z0-9_-]{1,20}$';
  if ch is not null and not (ch = any(off)) then return false; end if;

  insert into campaign_draws (campaign_id, clinic, visitor_id, code, offered, chosen, chosen_at)
  values (cid, cl, vid, cd, off, ch, case when ch is not null then now() end)
  on conflict (campaign_id, clinic, visitor_id) do update
    set chosen = coalesce(campaign_draws.chosen, excluded.chosen),
        chosen_at = coalesce(campaign_draws.chosen_at, excluded.chosen_at)
    where campaign_draws.code = excluded.code and excluded.chosen = any(campaign_draws.offered);
  return true;
exception when others then
  return false;
end;
$$;

-- 患者様のページから：LINEボタン・予約ページボタンを押した（最初の1回の時刻だけ残す）
create or replace function public.record_campaign_action(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  cd  text := p->>'code';
  vid text := p->>'visitor_id';
  act text := p->>'action';
begin
  if act = 'line' then
    update campaign_draws set line_at = coalesce(line_at, now()) where code = cd and visitor_id = vid;
  elsif act = 'booking' then
    update campaign_draws set booking_at = coalesce(booking_at, now()) where code = cd and visitor_id = vid;
  else
    return false;
  end if;
  return true;
exception when others then
  return false;
end;
$$;

-- スタッフ：受付で確認コードを入れて「来院で使った」を記録する（undo=true で取り消し）
create or replace function public.redeem_campaign_code(p_code text, p_undo boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r campaign_draws;
begin
  if not public.is_staff() then raise exception 'スタッフとしてログインしてください'; end if;
  select * into r from campaign_draws where code = upper(trim(p_code));
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if r.chosen is null then return jsonb_build_object('ok', false, 'reason', 'not_chosen', 'clinic', r.clinic); end if;
  if p_undo then
    update campaign_draws set redeemed_at = null, redeemed_by = null where id = r.id;
  elsif r.redeemed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already', 'clinic', r.clinic, 'chosen', r.chosen, 'redeemed_at', r.redeemed_at, 'campaign', r.campaign_id);
  else
    update campaign_draws set redeemed_at = now(), redeemed_by = auth.uid() where id = r.id;
  end if;
  return jsonb_build_object('ok', true, 'clinic', r.clinic, 'chosen', r.chosen, 'campaign', r.campaign_id, 'undo', p_undo);
end;
$$;

revoke all on function public.record_campaign_draw(jsonb) from public;
revoke all on function public.record_campaign_action(jsonb) from public;
revoke all on function public.redeem_campaign_code(text, boolean) from public;
-- Supabase は新しい関数を anon にも既定で許可するので、明示的に外す（関数の中でもスタッフ以外は止めている）
revoke execute on function public.redeem_campaign_code(text, boolean) from anon;
grant execute on function public.record_campaign_draw(jsonb) to anon, authenticated;
grant execute on function public.record_campaign_action(jsonb) to anon, authenticated;
grant execute on function public.redeem_campaign_code(text, boolean) to authenticated;
notify pgrst, 'reload schema';

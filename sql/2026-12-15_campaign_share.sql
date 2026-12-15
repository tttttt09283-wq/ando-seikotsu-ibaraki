-- イベント企画：「お友達に教える」と「どこから来たか」を記録できるようにする
-- campaign_draws に列を2つ足すだけ（既存の行・列はそのまま）。
--   via       … ページを開いたURLの ?via=（share＝お友達からの共有、threads など）。最初に袋をあけたときだけ入る
--   shared_at … 「お友達に教える」を押した最初の時刻
alter table public.campaign_draws add column if not exists via text;
alter table public.campaign_draws add column if not exists shared_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'campaign_draws_via_check') then
    alter table public.campaign_draws add constraint campaign_draws_via_check check (via is null or via ~ '^[a-z0-9_-]{1,20}$');
  end if;
end $$;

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
begin
  if not exists (select 1 from campaigns where id = cid and is_active) then return false; end if;
  if cl is null or cl !~ '^[a-z0-9_-]{2,30}$' then return false; end if;
  if vid is null or vid !~ '^[A-Za-z0-9-]{8,64}$' then return false; end if;
  if cd is null or cd !~ '^[A-Z0-9-]{6,16}$' then return false; end if;
  if vi is not null and vi !~ '^[a-z0-9_-]{1,20}$' then vi := null; end if;
  select coalesce(array_agg(left(x, 20)), '{}') into off
    from (select jsonb_array_elements_text(coalesce(p->'offered', '[]'::jsonb)) x limit 6) s
    where x ~ '^[a-z0-9_-]{1,20}$';
  if ch is not null and not (ch = any(off)) then return false; end if;

  insert into campaign_draws (campaign_id, clinic, visitor_id, code, offered, chosen, chosen_at, via)
  values (cid, cl, vid, cd, off, ch, case when ch is not null then now() end, vi)
  on conflict (campaign_id, clinic, visitor_id) do update
    set chosen = coalesce(campaign_draws.chosen, excluded.chosen),
        chosen_at = coalesce(campaign_draws.chosen_at, excluded.chosen_at)
    where campaign_draws.code = excluded.code and excluded.chosen = any(campaign_draws.offered);
  return true;
exception when others then
  return false;
end;
$$;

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
  elsif act = 'share' then
    update campaign_draws set shared_at = coalesce(shared_at, now()) where code = cd and visitor_id = vid;
  else
    return false;
  end if;
  return true;
exception when others then
  return false;
end;
$$;

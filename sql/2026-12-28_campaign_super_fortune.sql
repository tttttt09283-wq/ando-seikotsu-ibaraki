-- お正月の運だめし：超大吉（1%）。院ごとに1人だけ当たる。当たりはサーバーで決める（画面をいじっても当たらない）。
-- campaign_super_winners：院ごとの当たった人（1院1行）。campaign_super_tries：1つのスマホ（visitor_id）につき1回だけ抽選。
create table if not exists public.campaign_super_winners (
  campaign_id text not null references public.campaigns(id),
  clinic      text not null,
  visitor_id  text not null,
  code        text not null,
  won_at      timestamptz not null default now(),
  primary key (campaign_id, clinic)
);
create table if not exists public.campaign_super_tries (
  campaign_id text not null references public.campaigns(id),
  visitor_id  text not null,
  clinic      text not null,
  won         boolean not null default false,
  tried_at    timestamptz not null default now(),
  primary key (campaign_id, visitor_id)
);
alter table public.campaign_super_winners enable row level security;
alter table public.campaign_super_tries enable row level security;
drop policy if exists campaign_super_winners_staff_read on public.campaign_super_winners;
create policy campaign_super_winners_staff_read on public.campaign_super_winners for select to authenticated using (is_staff());
drop policy if exists campaign_super_tries_staff_read on public.campaign_super_tries;
create policy campaign_super_tries_staff_read on public.campaign_super_tries for select to authenticated using (is_staff());
revoke all on public.campaign_super_winners, public.campaign_super_tries from anon;

-- 患者様のページから：ルーレットを回すときに1回だけ呼ぶ。当たったら true
create or replace function public.try_super_fortune(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  cid  text := p->>'campaign';
  cl   text := lower(coalesce(p->>'clinic', ''));
  vid  text := p->>'visitor_id';
  cd   text := upper(coalesce(p->>'code', ''));
  ok   boolean;
  n    integer;
begin
  if cid is null or vid is null or length(vid) not between 8 and 80
     or cl !~ '^[a-z0-9_-]{2,20}$' or cd !~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$' then return false; end if;
  select c.is_active into ok from campaigns c where c.id = cid;
  if not coalesce(ok, false) then return false; end if;
  -- 1つのスマホにつき1回だけ
  insert into campaign_super_tries (campaign_id, visitor_id, clinic) values (cid, vid, cl) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  -- その院でもう出ていたら外れ
  if exists (select 1 from campaign_super_winners w where w.campaign_id = cid and w.clinic = cl) then return false; end if;
  if random() >= 0.01 then return false; end if;
  insert into campaign_super_winners (campaign_id, clinic, visitor_id, code) values (cid, cl, vid, cd) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if; -- 同時に当たったときは先の1人だけ
  update campaign_super_tries set won = true where campaign_id = cid and visitor_id = vid;
  return true;
exception when others then
  return false;
end;
$$;
revoke all on function public.try_super_fortune(jsonb) from public;
grant execute on function public.try_super_fortune(jsonb) to anon, authenticated;

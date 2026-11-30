-- 患者様の LINE 連動を使いやすくする（適用済み 2026-12-01）
-- ① 窓口・電話でスタッフが入れた予約にも、LINE とつながっている方なら自動で LINE を付ける（予約確認・前日のお知らせが届く）
-- ② 名前・電話番号での連携を、名前の空白のありなしに関係なく一致させる。連携したら今後の予約の前日のお知らせを ON
-- ③ QR で連携：スタッフが出した QR を患者様が LINE で読むだけで連携（入力なし）
-- ④ 来院後のフォロー：来院の翌日のお声かけ／回数券の残りが少ない／フリーパスの期限が近い。送るかどうかは管理画面の設定（最初は OFF）
--    同じ内容を二度送らないよう line_followups に記録する

create or replace function public.norm_name(t text) returns text language sql immutable as
$$ select replace(replace(coalesce(t,''),' ',''),'　','') $$;
create or replace function public.phone_digits(t text) returns text language sql immutable as
$$ select regexp_replace(coalesce(t,''),'[^0-9]','','g') $$;

-- ① 予約を入れたとき：同じ名前・同じ電話番号で LINE とつながっている予約があれば、その LINE を付ける
create or replace function public.bookings_fill_line_user() returns trigger
language plpgsql security definer set search_path=public as $$
declare v text; d text := public.phone_digits(new.phone);
begin
  if new.line_user_id is null and not coalesce(new.is_training,false) and length(d)>=10 then
    select b.line_user_id into v from public.bookings b
     where b.line_user_id is not null
       and public.phone_digits(b.phone)=d
       and public.norm_name(b.patient_name)=public.norm_name(new.patient_name)
     order by b.date desc limit 1;
    if v is not null then
      new.line_user_id := v;
      new.line_notify := true;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_bookings_fill_line_user on public.bookings;
create trigger trg_bookings_fill_line_user before insert on public.bookings
  for each row execute function public.bookings_fill_line_user();

-- これまでの予約にも付ける（同じ名前・同じ電話番号で、LINE が1つに決まるものだけ）
with src as (
  select public.norm_name(patient_name) k, public.phone_digits(phone) d, min(line_user_id) uid
  from public.bookings where line_user_id is not null and length(public.phone_digits(phone))>=10
  group by 1,2 having count(distinct line_user_id)=1
)
update public.bookings b set line_user_id=src.uid, line_notify = (b.line_notify or b.date>=current_date)
from src where b.line_user_id is null and not coalesce(b.is_training,false)
  and public.norm_name(b.patient_name)=src.k and public.phone_digits(b.phone)=src.d;

-- ② 名前・電話番号での連携（マイページ）
create or replace function public.link_patient_account(p_phone text, p_name text, p_uid text, p_commit boolean default false)
 returns json language plpgsql security definer set search_path to 'public' as $function$
declare
  v_digits text := public.phone_digits(p_phone);
  v_name text := public.norm_name(trim(coalesce(p_name,'')));
  v_match record;
  v_masked text;
begin
  -- 入力が短すぎる場合は即座に不一致扱い（総当たり対策）
  if length(v_digits) < 10 or length(v_name) < 1 then
    insert into public.link_attempts(phone_masked,name_hint,matched,committed)
      values ('***'||right(v_digits,4), p_name, false, false);
    return json_build_object('matched', false);
  end if;

  -- 電話番号（ハイフン有無どちらでも）+ 名前部分一致（空白のありなしは問わない）、かつ未連携の予約のみ対象
  select b.patient_name into v_match
  from public.bookings b
  where public.phone_digits(b.phone) = v_digits
    and public.norm_name(b.patient_name) ilike '%'||v_name||'%'
    and (b.line_user_id is null or b.line_user_id = p_uid)
  order by b.date desc
  limit 1;

  if v_match is null then
    insert into public.link_attempts(phone_masked,name_hint,matched,committed)
      values ('***'||right(v_digits,4), p_name, false, false);
    return json_build_object('matched', false);
  end if;

  v_masked := left(v_match.patient_name,1) || repeat('◯', greatest(length(v_match.patient_name)-1,1));

  if not p_commit then
    insert into public.link_attempts(phone_masked,name_hint,matched,committed,patient_name_result)
      values ('***'||right(v_digits,4), p_name, true, false, v_match.patient_name);
    return json_build_object('matched', true, 'masked_name', v_masked);
  end if;

  -- 実際の連携（未連携の行のみ。今後の予約は前日のお知らせを ON）
  update public.bookings
  set line_user_id = p_uid, line_notify = (line_notify or date >= current_date)
  where public.phone_digits(phone) = v_digits
    and public.norm_name(patient_name) ilike '%'||v_name||'%'
    and line_user_id is null;

  insert into public.link_attempts(phone_masked,name_hint,matched,committed,patient_name_result,line_user_id)
    values ('***'||right(v_digits,4), p_name, true, true, v_match.patient_name, p_uid);

  return json_build_object('matched', true, 'masked_name', v_masked, 'committed', true);
end;
$function$;

-- ③ QR で連携
create table if not exists public.line_link_tokens(
  token text primary key check (length(token)>=16),
  patient_name text not null,
  phone text,
  store_id integer,
  created_by integer,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '30 days',
  used_at timestamptz,
  used_uid text
);
alter table public.line_link_tokens enable row level security;
create policy line_link_tokens_staff on public.line_link_tokens for all using (is_staff()) with check (is_staff());
grant select, insert, update, delete on public.line_link_tokens to authenticated;

create or replace function public.claim_line_link(p_token text, p_uid text, p_commit boolean default false)
 returns json language plpgsql security definer set search_path to 'public' as $$
declare t public.line_link_tokens; v_masked text; n int;
begin
  if p_uid is null or p_uid !~ '^U[0-9a-f]{32}$' then
    return json_build_object('matched', false, 'reason', 'uid');
  end if;
  select * into t from public.line_link_tokens
   where token = p_token and used_at is null and expires_at > now();
  if t.token is null then
    return json_build_object('matched', false, 'reason', 'token');
  end if;
  v_masked := left(t.patient_name,1) || repeat('◯', greatest(length(public.norm_name(t.patient_name))-1,1));
  if not p_commit then
    return json_build_object('matched', true, 'masked_name', v_masked);
  end if;
  update public.bookings
     set line_user_id = p_uid, line_notify = (line_notify or date >= current_date)
   where line_user_id is null and not coalesce(is_training,false)
     and public.norm_name(patient_name) = public.norm_name(t.patient_name)
     and (length(public.phone_digits(t.phone)) < 10 or public.phone_digits(phone) = public.phone_digits(t.phone));
  get diagnostics n = row_count;
  update public.line_link_tokens set used_at = now(), used_uid = p_uid where token = t.token;
  insert into public.link_attempts(phone_masked,name_hint,matched,committed,patient_name_result,line_user_id)
    values ('QR', 'QR連携', true, true, t.patient_name, p_uid);
  return json_build_object('matched', true, 'committed', true, 'masked_name', v_masked, 'bookings', n);
end $$;
revoke all on function public.claim_line_link(text,text,boolean) from public;
grant execute on function public.claim_line_link(text,text,boolean) to anon, authenticated;

-- ④ 来院後のフォロー
create table if not exists public.line_followups(
  id bigserial primary key,
  kind text not null check (kind in ('after_visit','pass_low','pass_expiry')),
  ref text not null,
  line_user_id text not null,
  store_id integer,
  payload jsonb,
  status text not null default 'claimed' check (status in ('claimed','sent','failed')),
  error text,
  created_at timestamptz not null default now(),
  unique(kind, ref)
);
alter table public.line_followups enable row level security;
create policy line_followups_staff_read on public.line_followups for select using (is_staff());
grant select on public.line_followups to authenticated;

-- 送る相手を選んで記録し、まだ送っていないものだけ返す（毎日の自動送信 /api/send-reminders から呼ぶ）
-- 設定：app_settings の line_followup = {"afterVisit":true,"passLow":true,"passRemain":2,"passExpiry":true,"expiryDays":7}
create or replace function public.line_followup_claim()
 returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  s jsonb := coalesce((select value::jsonb from public.app_settings where key='line_followup'), '{}'::jsonb);
  today date := (now() at time zone 'Asia/Tokyo')::date;
  remain int := greatest(1, least(5, coalesce((s->>'passRemain')::int, 2)));
  days int := greatest(1, least(30, coalesce((s->>'expiryDays')::int, 7)));
  out jsonb;
begin
  with
  linked as ( -- 名前（＋電話）ごとの LINE（最新の予約のもの）
    select distinct on (public.norm_name(patient_name)) public.norm_name(patient_name) k, public.phone_digits(phone) d, line_user_id uid, store_id
    from public.bookings where line_user_id is not null and not cancelled and not coalesce(is_training,false)
    order by public.norm_name(patient_name), date desc
  ),
  visit as (
    select distinct on (y.line_user_id) 'after_visit'::text kind, 'visit:'||y.line_user_id||':'||y.date ref, y.line_user_id uid, y.store_id,
           jsonb_build_object('date', y.date) payload
    from public.bookings y
    where coalesce((s->>'afterVisit')::boolean, false)
      and y.date = today - 1 and not y.cancelled and not coalesce(y.is_training,false) and y.line_user_id is not null
      and (y.checked_in_at is not null or exists (select 1 from public.payments p where p.booking_id = y.id))
      and not exists (select 1 from public.bookings f where f.line_user_id = y.line_user_id and f.date >= today and not f.cancelled)
      and not exists (select 1 from public.line_followups o where o.kind='after_visit' and o.line_user_id = y.line_user_id and o.created_at > now() - interval '14 days')
    order by y.line_user_id, y.time
  ),
  low as (
    select 'pass_low'::text, 'low:'||p.id, l.uid, l.store_id,
           jsonb_build_object('passType', p.pass_type, 'remaining', p.remaining_count)
    from public.passes p join linked l on l.k = public.norm_name(p.patient_name)
      and (length(public.phone_digits(p.phone)) < 10 or l.d = public.phone_digits(p.phone))
    where coalesce((s->>'passLow')::boolean, false)
      and coalesce(p.active,true) and not coalesce(p.is_training,false)
      and p.pass_type not like '%フリーパス%' and p.remaining_count between 1 and remain
      and (p.expiry_date is null or p.expiry_date >= today)
  ),
  exp as (
    select 'pass_expiry'::text, 'exp:'||p.id||':'||p.expiry_date, l.uid, l.store_id,
           jsonb_build_object('passType', p.pass_type, 'expiry', p.expiry_date)
    from public.passes p join linked l on l.k = public.norm_name(p.patient_name)
      and (length(public.phone_digits(p.phone)) < 10 or l.d = public.phone_digits(p.phone))
    where coalesce((s->>'passExpiry')::boolean, false)
      and coalesce(p.active,true) and not coalesce(p.is_training,false)
      and p.pass_type like '%フリーパス%' and p.expiry_date between today and today + days
  ),
  ins as (
    insert into public.line_followups(kind, ref, line_user_id, store_id, payload)
    select * from (select * from visit union all select * from low union all select * from exp) x
    on conflict (kind, ref) do nothing
    returning id, kind, line_user_id, store_id, payload
  )
  select coalesce(jsonb_agg(to_jsonb(ins)), '[]'::jsonb) into out from ins;
  return out;
end $$;
revoke all on function public.line_followup_claim() from public;
grant execute on function public.line_followup_claim() to anon, authenticated;

create or replace function public.line_followup_result(p_id bigint, p_ok boolean, p_error text default null)
 returns void language sql security definer set search_path to 'public' as $$
  update public.line_followups set status = case when p_ok then 'sent' else 'failed' end, error = left(p_error, 500)
   where id = p_id and status = 'claimed';
$$;
revoke all on function public.line_followup_result(bigint,boolean,text) from public;
grant execute on function public.line_followup_result(bigint,boolean,text) to anon, authenticated;

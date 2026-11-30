-- 個人情報の守りを強くする（適用済み 2026-12-01）
-- これまで、ログインしていない人（anon）でも予約の表の名前・電話・住所・症状、施術計画書・姿勢の記録・紹介などが読めた。
-- ・予約（bookings）：anon に見せるのは空き状況に必要な列だけ（日時・担当・メニュー）。名前などは見えない
-- ・anon の予約の更新は「作ってから15分以内の自分の予約を取り消す」だけ（かぶりの自動取り消し用）
-- ・患者様ご本人の情報は、LINE（マイページ・ネット予約）か「電話番号＋お名前」が合ったときだけ、下の関数で返す
-- ・施術計画書・姿勢の記録・体のチェック・紹介・レシートの希望・勤怠などはスタッフ（ログイン）だけ
-- ・前日のお知らせなどのサーバー（anon キー）は名前の要らない関数を使う。service_role で呼んだときだけ名前を返す

-- 適用の順番：① 関数（この下の前半）→ 画面を公開 → ② 権限をしぼる（後半）。画面が古いまま②をすると予約ページが動かないため

-- ===== ① 関数 =====
-- ===== 患者様ご本人の情報を返す関数 =====
-- ネット予約：以前のご予約の内容（名前・電話・住所・年齢・性別）を入力欄に入れるため
-- LINE（p_uid）で、または電話番号＋お名前（空白を除いて同じ、または前方一致）で探す
create or replace function public.public_patient_profile(p_uid text default null, p_phone text default null, p_name text default null)
returns json language plpgsql security definer set search_path to 'public' as $$
declare b record; d text := public.phone_digits(p_phone); n text := public.norm_name(p_name);
begin
  if p_uid is not null and p_uid ~ '^U[0-9a-f]{32}$' then
    select patient_name, patient_kana, phone, address, age, gender into b from public.bookings
     where line_user_id = p_uid and not coalesce(is_training,false) order by date desc limit 1;
  elsif length(d) >= 10 and length(n) >= 1 then
    select patient_name, patient_kana, phone, address, age, gender into b from public.bookings
     where public.phone_digits(phone) = d and public.norm_name(patient_name) like n || '%' and not coalesce(is_training,false)
     order by date desc limit 1;
    insert into public.link_attempts(phone_masked, name_hint, matched, committed, patient_name_result)
      values ('***'||right(d,4), '予約ページ:'||left(coalesce(p_name,''),20), b.patient_name is not null, false, b.patient_name);
  end if;
  if b.patient_name is null then return null; end if;
  return json_build_object('patient_name', b.patient_name, 'patient_kana', b.patient_kana, 'phone', b.phone,
                           'address', b.address, 'age', b.age, 'gender', b.gender);
end $$;

-- 紹介 URL のコードから紹介者（名前・電話）を引く
create or replace function public.public_referrer_by_code(p_code text)
returns json language sql security definer set search_path to 'public' as $$
  select json_build_object('name', patient_name, 'phone', phone) from public.patient_referral_codes
   where code = p_code and length(coalesce(p_code,'')) >= 6 limit 1;
$$;

-- レシートの発行頻度の希望（電話番号ごと）
create or replace function public.public_save_receipt_pref(p_phone text, p_name text, p_freq text)
returns void language sql security definer set search_path to 'public' as $$
  insert into public.patient_preferences(phone, patient_name, receipt_frequency, updated_at)
  select p_phone, p_name, p_freq, now() where length(public.phone_digits(p_phone)) >= 10 and coalesce(p_freq,'') <> ''
  on conflict (phone) do update set patient_name = excluded.patient_name, receipt_frequency = excluded.receipt_frequency, updated_at = now();
$$;

-- マイページ：ご本人（LINE）の予約・回数券・施術計画書・姿勢の記録・紹介コード・紹介実績
create or replace function public.mypage_data(p_uid text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare bk json; ph text; nm text; code text; chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if p_uid is null or p_uid !~ '^U[0-9a-f]{32}$' then return null; end if;
  select json_agg(to_jsonb(b) - 'line_user_id' order by b.date, b.time) into bk from public.bookings b
   where b.line_user_id = p_uid and not coalesce(b.is_training,false);
  if bk is null then return json_build_object('bookings', '[]'::json); end if;
  select phone, patient_name into ph, nm from public.bookings where line_user_id = p_uid and not coalesce(is_training,false)
   order by date desc limit 1;
  -- 紹介コード（無ければ作る）
  if length(public.phone_digits(ph)) >= 10 then
    select c.code into code from public.patient_referral_codes c where public.phone_digits(c.phone) = public.phone_digits(ph) limit 1;
    if code is null then
      code := '';
      for i in 1..6 loop code := code || substr(chars, 1 + floor(random()*length(chars))::int, 1); end loop;
      insert into public.patient_referral_codes(phone, patient_name, code) values (ph, nm, code);
    end if;
  end if;
  return json_build_object(
    'bookings', bk,
    'passes', coalesce((select json_agg(to_jsonb(p) order by p.expiry_date) from public.passes p
                        where coalesce(p.active,true) and not coalesce(p.is_training,false)
                          and ((length(public.phone_digits(ph)) >= 10 and public.phone_digits(p.phone) = public.phone_digits(ph))
                               or (coalesce(p.phone,'') = '' and public.norm_name(p.patient_name) = public.norm_name(nm)))), '[]'::json),
    'plan', (select to_jsonb(t) from public.treatment_plans t where public.norm_name(t.patient_name) = public.norm_name(nm) order by created_at desc limit 1),
    'posture', (select to_jsonb(r) from public.posture_records r where public.norm_name(r.patient_name) = public.norm_name(nm) order by recorded_date desc, created_at desc limit 1),
    'referralCode', code,
    'referrals', coalesce((select json_agg(json_build_object('referred_patient_name', left(r.referred_patient_name,1)||'◯◯', 'visited_at', r.visited_at, 'reward_status', r.reward_status, 'created_at', r.created_at))
                           from public.referrals r where length(public.phone_digits(ph)) >= 10 and public.phone_digits(r.referrer_phone) = public.phone_digits(ph) and r.is_event_campaign), '[]'::json)
  );
end $$;

-- マイページ：予約の日時変更（ご本人の、これからの予約だけ）
create or replace function public.mypage_change_booking(p_uid text, p_id integer, p_date date, p_time text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  if p_uid is null or p_uid !~ '^U[0-9a-f]{32}$' or p_date < today or p_time !~ '^\d{1,2}:\d{2}' then return false; end if;
  update public.bookings set date = p_date, time = p_time, reminded = false
   where id = p_id and line_user_id = p_uid and not cancelled and date >= today;
  return found;
end $$;

-- マイページ：予約のキャンセル（ご本人の、これからの予約だけ）
create or replace function public.mypage_cancel_booking(p_uid text, p_id integer, p_reason text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  if p_uid is null or p_uid !~ '^U[0-9a-f]{32}$' then return false; end if;
  update public.bookings set cancelled = true, cancelled_at = now(), cancel_reason = left(p_reason, 200), cancelled_via_line = true
   where id = p_id and line_user_id = p_uid and not cancelled and date >= today;
  return found;
end $$;

-- ===== LINE の自動送信（サーバー）用 =====
-- service_role で呼んだときだけ名前を返す（anon キーのときは名前なし）
create or replace function public.line_is_service() returns boolean language sql stable as
$$ select coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') = 'service_role' $$;

create or replace function public.line_reminder_targets(p_date date)
returns json language sql security definer set search_path to 'public' as $$
  select coalesce(json_agg(json_build_object('id', id, 'line_user_id', line_user_id, 'date', date, 'time', time, 'menu', menu,
           'store_id', store_id, 'patient_name', case when public.line_is_service() then patient_name end) order by time), '[]'::json)
  from public.bookings
  where date = p_date and not reminded and line_notify and not cancelled and not coalesce(is_training,false) and line_user_id is not null;
$$;
create or replace function public.line_mark_reminded(p_ids integer[])
returns void language sql security definer set search_path to 'public' as $$
  update public.bookings set reminded = true where id = any(p_ids) and line_user_id is not null;
$$;
create or replace function public.line_booking_info(p_id integer)
returns json language sql security definer set search_path to 'public' as $$
  select json_build_object('id', id, 'line_user_id', line_user_id, 'date', date, 'time', time, 'menu', menu, 'store_id', store_id,
           'cancelled', cancelled, 'is_training', coalesce(is_training,false),
           'patient_name', case when public.line_is_service() then patient_name end)
  from public.bookings where id = p_id;
$$;

do $$
declare f text;
begin
  foreach f in array array['public_patient_profile(text,text,text)','public_referrer_by_code(text)','public_save_receipt_pref(text,text,text)',
    'mypage_data(text)','mypage_change_booking(text,integer,date,text)','mypage_cancel_booking(text,integer,text)',
    'line_reminder_targets(date)','line_mark_reminded(integer[])','line_booking_info(integer)'] loop
    execute format('revoke all on function public.%s from public;', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role;', f);
  end loop;
end $$;

-- ===== ② 権限をしぼる =====
-- ===== 予約 =====
revoke select, update on public.bookings from anon;
grant select (id, date, time, duration, menu, menus, staff_id, acu_staff_id, acu_duration, acu_order, store_id, cancelled, is_training, created_at, updated_at) on public.bookings to anon;
grant update (cancelled, cancel_reason) on public.bookings to anon;
drop policy if exists "allow update" on public.bookings;
create policy anon_cancel_own_new_booking on public.bookings for update to anon
  using (created_at > now() - interval '15 minutes' and not cancelled)
  with check (cancelled);

-- 休みの枠：理由（仮枠の患者名が入ることがある）は見せない
revoke select on public.staff_breaks from anon;
grant select (id, staff_id, date, time, duration, store_id) on public.staff_breaks to anon;

-- ===== スタッフだけにする表 =====
do $$
declare t text;
begin
  foreach t in array array['treatment_plans','posture_records','body_assessments','referrals','patient_referral_codes',
                           'patient_preferences','meal_logs','churn_alert_exclusions','admin_view_state','event_stats_snapshots',
                           'attendance_records','staff_date_overrides','menus'] loop
    execute (select coalesce(string_agg(format('drop policy if exists %I on public.%I;', policyname, t), ' '), 'select 1')
             from pg_policies where schemaname='public' and tablename=t and coalesce(qual,'') not like '%is_staff()%'
               and coalesce(with_check,'') not like '%is_staff()%');
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||'_staff_all') then
      execute format('create policy %I on public.%I for all to authenticated using (is_staff()) with check (is_staff());', t||'_staff_all', t);
    end if;
    execute format('revoke insert, update, delete on public.%I from anon;', t);
  end loop;
end $$;
-- 体のチェックの「スタッフの更新・削除」は上の staff_all に含まれる
drop policy if exists "body_assessments staff delete" on public.body_assessments;
drop policy if exists "body_assessments staff update" on public.body_assessments;
revoke select on public.treatment_plans, public.posture_records, public.body_assessments, public.referrals, public.patient_referral_codes,
  public.patient_preferences, public.meal_logs, public.churn_alert_exclusions, public.admin_view_state, public.event_stats_snapshots,
  public.attendance_records, public.staff_date_overrides from anon;
-- メニューの一覧は予約ページで見る（書き換えはスタッフだけ）
create policy menus_public_read on public.menus for select to anon using (true);
grant select on public.menus to anon;
-- 紹介はネット予約から記録する（読むのはスタッフだけ）
create policy referrals_anon_insert on public.referrals for insert to anon with check (true);
grant insert on public.referrals to anon;
grant usage, select on sequence public.referrals_id_seq to anon;


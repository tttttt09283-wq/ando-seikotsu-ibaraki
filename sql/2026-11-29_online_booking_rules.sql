-- ネット予約（LINE・WEB）の担当ルール（適用済み）
-- app_settings の online_booking_rules（スタッフのみ読み書き）：
--   {"capacity":{"5":2}, "exclude":{"5":["伊勢あゆみ","市川","竹下"]}}
--   capacity：ネット予約で同じ時間に受けられる人数（書いていないスタッフは1）
--   exclude：その名前（空白を除いて前から一致）の患者様のネット予約は、そのスタッフに入れない
-- 予約ページ（ログインなし）には capacity だけを public_booking_config で渡す。
-- 名前の一覧は外に出さず、public_booking_excluded_staff(名前) が「担当にしないスタッフID」だけを返す。

create or replace function public.public_booking_excluded_staff(p_name text)
returns integer[] language sql stable security definer set search_path to 'public' as $$
  with r as (select case when a.value ~ '^\s*\{' then a.value::jsonb else '{}'::jsonb end as v from app_settings a where a.key='online_booking_rules'),
  nm as (select regexp_replace(coalesce(p_name,''),'[\s　]','','g') as n)
  select coalesce(array_agg(distinct e.key::int),'{}')
  from r cross join nm cross join lateral jsonb_each(coalesce(r.v->'exclude','{}'::jsonb)) e
  cross join lateral jsonb_array_elements_text(case when jsonb_typeof(e.value)='array' then e.value else '[]'::jsonb end) x
  where e.key ~ '^\d+$' and length(nm.n)>0 and length(regexp_replace(x,'[\s　]','','g'))>0
    and left(nm.n, length(regexp_replace(x,'[\s　]','','g'))) = regexp_replace(x,'[\s　]','','g');
$$;
grant execute on function public.public_booking_excluded_staff(text) to anon, authenticated;

create or replace function public.public_booking_config(p_store_id integer default 1)
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  -- 患者様向け予約ページ（ログインなし）が空き枠の判定に使う情報だけを返す。
  -- 個人情報・休みの理由などは返さない（出勤しているかどうか・勤務時間・予約受付の設定・美容メニューの設定・ネット予約で同時に受けられる人数のみ）。
  -- シフト表の「午前出勤」「午後出勤」は is_working=true ＋ half='am'/'pm'（時間帯は half_times）。
  -- その日だけ時間を変えた出勤・半日出勤は times=["開始","終了"]（app_settings「shifthalf_YYYY-MM」）
  select jsonb_build_object(
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id',s.id) order by s.id) from clinic_staff s
        where s.id between 1 and 99 and coalesce(s.event_only,false)=false and s.name not like '（未使用）%'
          and (s.store_ids is null or cardinality(s.store_ids)=0 or p_store_id::text = any(s.store_ids::text[]))),'[]'::jsonb),
    'weekly_shifts', coalesce((select jsonb_agg(jsonb_build_object('staff_id',w.staff_id,'day_of_week',w.day_of_week,'is_working',w.is_working,'start_time',w.start_time,'end_time',w.end_time)) from staff_weekly_shifts w),'[]'::jsonb),
    'date_overrides', coalesce((select jsonb_agg(jsonb_build_object('staff_id',o.staff_id,'date',o.date,'is_working',o.is_working)) from staff_date_overrides o where o.date>=current_date-1),'[]'::jsonb),
    'monthly_shifts', coalesce((select jsonb_agg(jsonb_build_object('staff_id',split_part(e.key,'_',1)::int,'date',split_part(e.key,'_',2),
          'is_working',e.value in ('出勤','午前出勤','午後出勤'),
          'half',case e.value when '午前出勤' then 'am' when '午後出勤' then 'pm' else null end,
          'times',case when e.value in ('出勤','午前出勤','午後出勤') then (
              select case when jsonb_typeof(x)='array' and jsonb_array_length(x)=2 then x else null end
              from (select (case when c.value ~ '^\s*\{' then c.value::jsonb else '{}'::jsonb end)->e.key as x
                    from app_settings c where c.key='shifthalf_'||substr(split_part(e.key,'_',2),1,7)) q)
            else null end))
        from app_settings a cross join lateral jsonb_each_text(case when a.value ~ '^\s*\{' then a.value::jsonb else '{}'::jsonb end) e
        where a.key like 'shifts\_%' and a.key >= 'shifts_'||to_char(current_date,'YYYY-MM') and e.key ~ '^\d+_\d{4}-\d{2}-\d{2}$' and split_part(e.key,'_',2) >= to_char(current_date-1,'YYYY-MM-DD')),'[]'::jsonb),
    'half_times', (select case when a.value ~ '^\s*\{' then a.value::jsonb else null end from app_settings a where a.key='shift_half_times'),
    'settings', (select jsonb_build_object('slot_unit',ss.slot_unit,'hours_before',ss.hours_before,'days_ahead',ss.days_ahead,'max_per_slot',ss.max_per_slot,'allow_same_day',ss.allow_same_day,'booking_min_date',ss.booking_min_date)
        from store_settings ss where ss.store_id=p_store_id order by ss.updated_at desc nulls last, ss.id desc limit 1),
    'beauty_staff', (select case when a.value ~ '^\s*\{' then a.value::jsonb else null end from app_settings a where a.key='beauty_menu_staff'),
    'beauty_menus', (select case when a.value ~ '^\s*\{' then a.value::jsonb else null end from app_settings a where a.key='beauty_menu_config'),
    'online_capacity', (select case when a.value ~ '^\s*\{' then a.value::jsonb->'capacity' else null end from app_settings a where a.key='online_booking_rules')
  );
$function$;

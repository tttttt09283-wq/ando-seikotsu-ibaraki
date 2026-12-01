-- 患者様向けアンケート（1画面1問）とフリーパス判定（未適用：Supabase の SQL Editor で実行）
-- ・patient_surveys：アンケートの回答と、ルールで出した判定（result）、施術者が初回評価のあとに変えた内容（staff_plan）
-- ・患者様（ログインなし）は表を直接読めない・書けない。下の関数だけを使う
--     public_freepass_config()            … 料金（app_settings の freepass_pricing）だけを返す
--     public_submit_patient_survey(…)     … 回答を保存して、受付番号（code）と結果を見るための鍵（token）を返す
--     public_patient_survey(token)        … 鍵を知っている人（回答したご本人）にだけ、回答・判定・施術者の変更を返す
-- ・スタッフ（ログイン）は is_staff() で読み書き（survey-admin.html）
-- 既存の表は変更しない

create table if not exists public.patient_surveys(
  id bigserial primary key,
  code text not null unique,                 -- 受付番号（6文字。予約・受付で伝える）
  token text not null unique,                -- 結果を見るための鍵（患者様の端末だけが持つ）
  store_id integer not null default 1,
  answers jsonb not null,
  result jsonb not null,                     -- ルールでの判定（rulesVersion つき）
  rules_version text,
  status text,                               -- ok / hold / refer
  recommended text,                          -- m3 / m6 / m12 / per_visit / hold / refer
  line_user_id text,
  staff_plan jsonb,                          -- 施術者の変更（freepass-logic.js の applyStaffEdits の形）
  staff_name text,
  staff_updated_at timestamptz,
  booking_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists patient_surveys_created_idx on public.patient_surveys(created_at desc);
alter table public.patient_surveys enable row level security;
drop policy if exists patient_surveys_staff on public.patient_surveys;
create policy patient_surveys_staff on public.patient_surveys for all to authenticated using (is_staff()) with check (is_staff());
revoke all on public.patient_surveys from anon;
grant select, insert, update, delete on public.patient_surveys to authenticated;
grant usage, select on sequence public.patient_surveys_id_seq to authenticated;

-- 料金（患者様の画面用）。金額と「AIで説明文を作るか」だけを返す
create or replace function public.public_freepass_config()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce((
    select jsonb_build_object('m3', v->'m3', 'm6', v->'m6', 'm12', v->'m12', 'perVisit', v->'perVisit', 'aiExplain', coalesce(v->'aiExplain','false'::jsonb))
      from (select case when a.value ~ '^\s*\{' then a.value::jsonb else '{}'::jsonb end as v from app_settings a where a.key='freepass_pricing') s
  ), '{}'::jsonb);
$$;

create or replace function public.public_submit_patient_survey(p_answers jsonb, p_result jsonb, p_line_uid text default null, p_store_id integer default 1)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare c text; t text; chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int; tries int := 0; new_id bigint;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or p_result is null or jsonb_typeof(p_result) <> 'object' then return null; end if;
  if length(p_answers::text) > 8000 or length(p_result::text) > 60000 then return null; end if;
  loop
    c := ''; for i in 1..6 loop c := c || substr(chars, 1 + floor(random()*length(chars))::int, 1); end loop;
    exit when not exists (select 1 from patient_surveys where code = c);
    tries := tries + 1; if tries > 20 then return null; end if;
  end loop;
  t := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into patient_surveys(code, token, store_id, answers, result, rules_version, status, recommended, line_user_id)
  values (c, t, coalesce(p_store_id,1), p_answers, p_result, left(p_result->>'rulesVersion', 20), left(p_result->>'status', 10),
          left(p_result->'recommended'->>'id', 12), case when p_line_uid ~ '^U[0-9a-f]{32}$' then p_line_uid else null end)
  returning id into new_id;
  return jsonb_build_object('code', c, 'token', t);
end $$;

create or replace function public.public_patient_survey(p_token text)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('code', code, 'answers', answers, 'result', result, 'staff_plan', staff_plan, 'staff_updated_at', staff_updated_at, 'created_at', created_at)
    from patient_surveys where token = p_token and length(coalesce(p_token,'')) = 64 limit 1;
$$;

revoke all on function public.public_freepass_config() from public;
revoke all on function public.public_submit_patient_survey(jsonb, jsonb, text, integer) from public;
revoke all on function public.public_patient_survey(text) from public;
grant execute on function public.public_freepass_config() to anon, authenticated;
grant execute on function public.public_submit_patient_survey(jsonb, jsonb, text, integer) to anon, authenticated;
grant execute on function public.public_patient_survey(text) to anon, authenticated;

-- 料金の初期値（3ヶ月 38,000円・6ヶ月 72,600円。12ヶ月・都度払いは未設定）。すでにあれば上書きしない
insert into public.app_settings(key, value, updated_at)
values ('freepass_pricing', '{"m3":38000,"m6":72600,"m12":null,"perVisit":null,"aiExplain":false}', now())
on conflict (key) do nothing;

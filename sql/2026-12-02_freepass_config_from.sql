-- 事前アンケートの料金：都度払いの「〜円から」（perVisitFrom）も患者様の画面へ渡す（適用済み 2026-12-02）
-- 返すのは金額と表示の設定だけ（承認者などは返さない）。既存の表は変更しない
create or replace function public.public_freepass_config()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce((
    select jsonb_build_object('m3', v->'m3', 'm6', v->'m6', 'm12', v->'m12', 'perVisit', v->'perVisit',
                              'perVisitFrom', coalesce(v->'perVisitFrom','false'::jsonb), 'aiExplain', coalesce(v->'aiExplain','false'::jsonb))
      from (select case when a.value ~ '^\s*\{' then a.value::jsonb else '{}'::jsonb end as v from app_settings a where a.key='freepass_pricing') s
  ), '{}'::jsonb);
$$;
revoke all on function public.public_freepass_config() from public;
grant execute on function public.public_freepass_config() to anon, authenticated;

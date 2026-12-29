-- 患者様のスマホの「使用する」ボタン（受付でスタッフの前で押してもらう）
-- 引いた本人のスマホ（code と visitor_id が両方合うとき）だけが、自分の特典を使用済みにできる。
--   p = { code, visitor_id, which: 'main'（1つ目）| 'bonus'（2つ目） }
--   使用済みにできるのは、選んだ特典があって、まだ使っていないものだけ。取り消しはできない（取り消しは受付の管理画面から）。
--   患者様が押した記録は redeemed_by / bonus_redeemed_by が空（スタッフが押すとスタッフのIDが入る）。
create or replace function public.use_campaign_code(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r campaign_draws;
  w text := coalesce(nullif(lower(p->>'which'), ''), 'main');
begin
  if w not in ('main', 'bonus') then return jsonb_build_object('ok', false, 'reason', 'bad'); end if;
  select d.* into r from campaign_draws d
   where d.code = upper(coalesce(p->>'code', '')) and d.visitor_id = p->>'visitor_id' for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if w = 'main' then
    if r.chosen is null then return jsonb_build_object('ok', false, 'reason', 'not_chosen'); end if;
    if r.redeemed_at is null then
      update campaign_draws set redeemed_at = now(), redeemed_by = null where id = r.id returning * into r;
    end if;
  else
    if r.bonus_chosen is null then return jsonb_build_object('ok', false, 'reason', 'not_chosen'); end if;
    if r.bonus_redeemed_at is null then
      update campaign_draws set bonus_redeemed_at = now(), bonus_redeemed_by = null where id = r.id returning * into r;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'chosen', r.chosen, 'redeemed_at', r.redeemed_at,
                            'bonus', r.bonus_chosen, 'bonus_redeemed_at', r.bonus_redeemed_at);
exception when others then
  return jsonb_build_object('ok', false, 'reason', 'error');
end;
$$;
revoke all on function public.use_campaign_code(jsonb) from public;
grant execute on function public.use_campaign_code(jsonb) to anon, authenticated;

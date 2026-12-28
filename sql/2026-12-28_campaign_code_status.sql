-- 患者様のページから：自分の確認コードが来院で使われたか（使用済みスタンプを出すため）
-- 引いた本人のスマホ（code と visitor_id が両方合うとき）だけに、使った日時を返す。ほかの人のコードは見えない。
create or replace function public.campaign_code_status(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r campaign_draws;
begin
  select d.* into r from campaign_draws d where d.code = p->>'code' and d.visitor_id = p->>'visitor_id';
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'chosen', r.chosen, 'redeemed_at', r.redeemed_at,
                            'bonus', r.bonus_chosen, 'bonus_redeemed_at', r.bonus_redeemed_at);
exception when others then
  return jsonb_build_object('ok', false);
end;
$$;
revoke all on function public.campaign_code_status(jsonb) from public;
grant execute on function public.campaign_code_status(jsonb) to anon, authenticated;

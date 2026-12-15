-- イベント企画：2つ目の特典（SNSシェア）も「次回以降のご来院」で使える。1つ目と別の日に使えるよう、使用済みを特典ごとに記録する
--  campaign_draws.bonus_redeemed_at / bonus_redeemed_by … 2つ目を来院で使った時刻・記録したスタッフ
--  redeem_campaign_code に p_which（'main'＝1つ目／'bonus'＝2つ目）を足す。
--    2つあってどちらも未使用で p_which が無いときは reason='choose' を返して、受付でどちらか選んでもらう
-- 既存の行・列はそのまま。前の形（p_code, p_undo）で呼んでも動く。

alter table public.campaign_draws add column if not exists bonus_redeemed_at timestamptz;
alter table public.campaign_draws add column if not exists bonus_redeemed_by uuid;

drop function if exists public.redeem_campaign_code(text, boolean);
create or replace function public.redeem_campaign_code(p_code text, p_undo boolean default false, p_which text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r  campaign_draws;
  w  text := nullif(lower(p_which), '');
  st jsonb;
begin
  if not public.is_staff() then raise exception 'スタッフとしてログインしてください'; end if;
  select * into r from campaign_draws where code = upper(trim(p_code));
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if r.chosen is null then return jsonb_build_object('ok', false, 'reason', 'not_chosen', 'clinic', r.clinic); end if;
  if w is not null and w not in ('main', 'bonus') then return jsonb_build_object('ok', false, 'reason', 'bad_which'); end if;
  if w = 'bonus' and r.bonus_chosen is null then return jsonb_build_object('ok', false, 'reason', 'no_bonus', 'clinic', r.clinic, 'chosen', r.chosen, 'campaign', r.campaign_id); end if;

  if w is null then
    if r.bonus_chosen is null then w := 'main';
    elsif p_undo then return jsonb_build_object('ok', false, 'reason', 'bad_which');
    elsif r.redeemed_at is null and r.bonus_redeemed_at is null then w := null;  -- どちらを使うか受付で選んでもらう
    elsif r.redeemed_at is null then w := 'main';
    elsif r.bonus_redeemed_at is null then w := 'bonus';
    else w := 'main';  -- 2つとも使用済み → already を返す
    end if;
  end if;

  st := jsonb_build_object('clinic', r.clinic, 'chosen', r.chosen, 'bonus', r.bonus_chosen, 'campaign', r.campaign_id,
                           'redeemed_at', r.redeemed_at, 'bonus_redeemed_at', r.bonus_redeemed_at);
  if w is null then return st || jsonb_build_object('ok', false, 'reason', 'choose'); end if;

  if w = 'main' then
    if p_undo then
      update campaign_draws set redeemed_at = null, redeemed_by = null where id = r.id returning * into r;
    elsif r.redeemed_at is not null then
      return st || jsonb_build_object('ok', false, 'reason', 'already', 'which', w);
    else
      update campaign_draws set redeemed_at = now(), redeemed_by = auth.uid() where id = r.id returning * into r;
    end if;
  else
    if p_undo then
      update campaign_draws set bonus_redeemed_at = null, bonus_redeemed_by = null where id = r.id returning * into r;
    elsif r.bonus_redeemed_at is not null then
      return st || jsonb_build_object('ok', false, 'reason', 'already', 'which', w);
    else
      update campaign_draws set bonus_redeemed_at = now(), bonus_redeemed_by = auth.uid() where id = r.id returning * into r;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'which', w, 'undo', p_undo, 'clinic', r.clinic, 'chosen', r.chosen, 'bonus', r.bonus_chosen,
                            'campaign', r.campaign_id, 'redeemed_at', r.redeemed_at, 'bonus_redeemed_at', r.bonus_redeemed_at);
end;
$$;

revoke all on function public.redeem_campaign_code(text, boolean, text) from public;
revoke execute on function public.redeem_campaign_code(text, boolean, text) from anon;
grant execute on function public.redeem_campaign_code(text, boolean, text) to authenticated;

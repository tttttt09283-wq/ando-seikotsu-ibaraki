-- イベント企画：SNSでシェアした投稿のリンクから誰かが来たら、特典をもう1つ選べる（いまは香里園院のクリスマスだけ）
--  campaigns.bonus_clinics      … 2つ目が選べる院（空なら どこも選べない）
--  campaign_draws.bonus_chosen  … 2つ目に選んだ特典（候補に出たうち1つ目以外）
--  「リンクから誰かが来た」＝campaign_visits に ref_code＝その人の確認コード で、本人以外の端末の行がある
-- 既存の行・列はそのまま。患者様のページは関数経由でしか読めない・書けない。

alter table public.campaigns add column if not exists bonus_clinics text[] not null default '{}';
update public.campaigns set bonus_clinics = '{kourien}' where id = 'xmas2026';

alter table public.campaign_draws add column if not exists bonus_chosen text;
alter table public.campaign_draws add column if not exists bonus_at timestamptz;

-- 患者様のページから：2つ目が選べるようになったか（本人の確認コード＋端末IDが合うときだけ答える）
create or replace function public.campaign_bonus_status(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r   campaign_draws;
  ok  boolean;
  n   integer;
begin
  select d.* into r from campaign_draws d where d.code = p->>'code' and d.visitor_id = p->>'visitor_id';
  if not found then return jsonb_build_object('ok', false); end if;
  select (r.clinic = any(c.bonus_clinics)) and c.is_active into ok from campaigns c where c.id = r.campaign_id;
  if not coalesce(ok, false) then return jsonb_build_object('ok', true, 'eligible', false); end if;
  select count(*) into n from campaign_visits v
    where v.campaign_id = r.campaign_id and v.ref_code = r.code and v.visitor_id <> r.visitor_id;
  return jsonb_build_object('ok', true, 'eligible', true, 'unlocked', n > 0, 'friends', n, 'bonus', r.bonus_chosen);
exception when others then
  return jsonb_build_object('ok', false);
end;
$$;

-- 患者様のページから：2つ目を選ぶ（選べるようになっていて、まだ選んでいないときだけ。あとから変えられない）
create or replace function public.choose_campaign_bonus(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  r   campaign_draws;
  ok  boolean;
  g   text := p->>'gift';
begin
  select d.* into r from campaign_draws d where d.code = p->>'code' and d.visitor_id = p->>'visitor_id';
  if not found or r.chosen is null then return false; end if;
  if r.bonus_chosen is not null then return r.bonus_chosen = g; end if;
  select (r.clinic = any(c.bonus_clinics)) and c.is_active into ok from campaigns c where c.id = r.campaign_id;
  if not coalesce(ok, false) then return false; end if;
  if g is null or g = r.chosen or not (g = any(r.offered)) then return false; end if;
  if not exists (select 1 from campaign_visits v where v.campaign_id = r.campaign_id and v.ref_code = r.code and v.visitor_id <> r.visitor_id) then return false; end if;
  update campaign_draws set bonus_chosen = g, bonus_at = now() where id = r.id and bonus_chosen is null;
  return true;
exception when others then
  return false;
end;
$$;

-- スタッフ：受付の確認コード。2つ目の特典（bonus）も返す
create or replace function public.redeem_campaign_code(p_code text, p_undo boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r campaign_draws;
begin
  if not public.is_staff() then raise exception 'スタッフとしてログインしてください'; end if;
  select * into r from campaign_draws where code = upper(trim(p_code));
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if r.chosen is null then return jsonb_build_object('ok', false, 'reason', 'not_chosen', 'clinic', r.clinic); end if;
  if p_undo then
    update campaign_draws set redeemed_at = null, redeemed_by = null where id = r.id;
  elsif r.redeemed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already', 'clinic', r.clinic, 'chosen', r.chosen, 'bonus', r.bonus_chosen, 'redeemed_at', r.redeemed_at, 'campaign', r.campaign_id);
  else
    update campaign_draws set redeemed_at = now(), redeemed_by = auth.uid() where id = r.id;
  end if;
  return jsonb_build_object('ok', true, 'clinic', r.clinic, 'chosen', r.chosen, 'bonus', r.bonus_chosen, 'campaign', r.campaign_id, 'undo', p_undo);
end;
$$;

revoke all on function public.campaign_bonus_status(jsonb) from public;
revoke all on function public.choose_campaign_bonus(jsonb) from public;
grant execute on function public.campaign_bonus_status(jsonb) to anon, authenticated;
grant execute on function public.choose_campaign_bonus(jsonb) to anon, authenticated;

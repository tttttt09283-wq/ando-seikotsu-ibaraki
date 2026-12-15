-- EHMS：スペシャリストの売上連動給与（給与率・保障給）を、給与を見てよい人だけが読めるようにする
-- 設定 ehms_settings のうち key = 'productivity_pay' は、owner と can_view_pay の人（ehms_can_see_pay()）だけが読める。
-- クラス別の個人生産性の目標（key = 'productivity'）は、これまでどおり EHMS を使う人全員が読める。書けるのは owner だけ（変更なし）。
-- 何度流しても同じ結果になる。

drop policy if exists ehms_settings_read on public.ehms_settings;
create policy ehms_settings_read on public.ehms_settings for select to authenticated
  using (public.ehms_role() is not null and (key <> 'productivity_pay' or public.ehms_can_see_pay()));
notify pgrst, 'reload schema';

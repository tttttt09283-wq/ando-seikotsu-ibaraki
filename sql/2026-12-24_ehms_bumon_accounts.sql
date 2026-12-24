-- 会計事務所の「部門別推移」（院ごとの月次損益）を EHMS に入れるための科目。
-- 部門別推移は内訳のない合計（売上・給与手当など）で届くので、その形の科目を足す。既存の科目・データは変えない。何度流しても同じ。
insert into public.ehms_accounts (code, name, section, is_labor, is_fixed, hq_only, sort) values
  ('R00', '売上高（部門別推移・内訳なし）', 'revenue', false, false, false, 100),
  ('S00', '給与手当（部門別推移・内訳なし）', 'sga', true, true, false, 300),
  ('S25', '役員報酬', 'sga', true, true, true, 325),
  ('S26', '外注費', 'sga', false, false, false, 326),
  ('S27', '消耗品費', 'sga', false, true, false, 327)
on conflict (code) do nothing;

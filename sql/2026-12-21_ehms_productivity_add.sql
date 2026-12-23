-- EHMS：スタッフごとに「クラス別の個人生産性」の目標へ上乗せする金額（円）を入れられるようにする
-- 例：巻き爪をしている人は +300000（30万円）。目標 ＝ クラスの目標 × 常勤換算 ＋ 上乗せ（本部システムと月次評価の両方）
-- 空（null）なら上乗せなし。既存のデータは変えない。何度流しても同じ結果になる。
alter table public.ehms_employees add column if not exists productivity_add integer;
do $$ begin
  alter table public.ehms_employees add constraint ehms_employees_productivity_add_check
    check (productivity_add is null or (productivity_add >= 0 and productivity_add <= 10000000));
exception when duplicate_object then null; end $$;
notify pgrst, 'reload schema';

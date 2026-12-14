-- EHMS：スタッフごとに「クラス別の個人生産性」のクラスを指定できるようにする
-- productivity_class が入っている人は、台帳の等級・役職名より優先してそのクラスの目標を使う（本部システムと月次評価の両方）
-- 例：月給30万円以上のスタッフを副院長のクラス（目標130万円）にする。空（null）なら今までどおり自動で判定
-- 既存のデータは変えない。何度流しても同じ結果になる。
alter table public.ehms_employees add column if not exists productivity_class text;
do $$ begin
  alter table public.ehms_employees add constraint ehms_employees_productivity_class_check
    check (productivity_class is null or productivity_class in ('manager', 'sub_manager', 'staff', 'S1', 'S2', 'S3'));
exception when duplicate_object then null; end $$;
notify pgrst, 'reload schema';

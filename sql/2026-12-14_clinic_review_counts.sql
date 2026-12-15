-- 院別の口コミ件数（Googleマップの口コミの月末の累計件数）。院長・副院長の月次評価「自院口コミ獲得目標達成率」と、院別口コミ管理画面に使う
-- 当月の獲得件数 ＝ 当月末の累計 − 前月末の累計（同じ数を2つの画面で入力しない）
-- 院名は台帳と同じ短い名前（枚方・田口山・津田・交野・茨木・大和田・香里園）
-- 読み書きは評価のサーバー（/api/evaluation?__reviews=1）だけ。ブラウザのキーからは読めない（RLS あり・ポリシーなし）
-- 何度流しても同じ結果になる。既存のテーブルは変えない。
create table if not exists public.clinic_review_counts (
  id            bigint generated always as identity primary key,
  clinic        text not null check (clinic in ('枚方', '田口山', '津田', '交野', '茨木', '大和田', '香里園')),
  month         date not null check (extract(day from month) = 1),
  review_total  integer not null check (review_total >= 0),   -- その月の末の口コミ件数（累計）
  recorded_on   date,                                          -- 件数を見た日
  memo          text,
  created_by    text,
  updated_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (clinic, month)
);
alter table public.clinic_review_counts enable row level security;
revoke all on public.clinic_review_counts from anon, authenticated;

-- 香里園院のこれまでの記録（review_snapshots・自院）を、月ごとの最後の記録として移す
insert into public.clinic_review_counts (clinic, month, review_total, recorded_on, memo, created_by)
select '香里園', date_trunc('month', r.snapshot_date)::date, r.review_count, r.snapshot_date, '口コミの推移（review_snapshots）から移行', 'システム（移行）'
from (
  select distinct on (date_trunc('month', snapshot_date)) snapshot_date, review_count
  from public.review_snapshots where is_own and store_id = 1
  order by date_trunc('month', snapshot_date), snapshot_date desc, id desc
) r
on conflict (clinic, month) do nothing;
notify pgrst, 'reload schema';

-- 院ごとの月末のカルテ枚数。月次評価「院の対応人数」（目標 ＝ カルテ枚数 × 6回）と、院別の画面に使う
-- 院名は台帳と同じ短い名前（枚方・田口山・津田・交野・茨木・大和田・香里園）
-- 読み書きは評価のサーバー（/api/evaluation?__reviews=1）だけ。ブラウザのキーからは読めない（RLS あり・ポリシーなし）
-- 何度流しても同じ結果になる。既存のテーブルは変えない。
create table if not exists public.clinic_karte_counts (
  id           bigint generated always as identity primary key,
  clinic       text not null check (clinic in ('枚方', '田口山', '津田', '交野', '茨木', '大和田', '香里園')),
  month        date not null check (extract(day from month) = 1),
  karte_count  integer not null check (karte_count >= 0 and karte_count <= 100000),  -- その月のカルテ枚数
  memo         text,
  created_by   text,
  updated_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (clinic, month)
);
alter table public.clinic_karte_counts enable row level security;
revoke all on public.clinic_karte_counts from anon, authenticated;

-- ehms_employees.productivity_add は「院の予算への上乗せ（巻き爪など 30〜50万円）」として使う（その人の所属院の予算に足す）
comment on column public.ehms_employees.productivity_add is '院の予算への上乗せ（円）。巻き爪をする人など。所属院の予算（人件費×1.15×3）に足す';
notify pgrst, 'reload schema';

-- 在庫管理表（適用済み 2026-11-30）
-- inventory_items：商品（物販・施術用の消耗品）。売価・原価は整数円。pos_label はレジ（POS）の自費項目名（例「物販：インソール」）で、販売数の集計に使う
-- inventory_moves：入出庫の記録。kind='purchase'（仕入れ：qty＋、amount＝仕入れ額）／'use'（施術で使った・試供品など：qty−）／'adjust'（棚卸の差：qty±）
-- 販売（レジで売れた数）は payments.jifee_items から集計するのでここには保存しない（二重に数えない）
create table if not exists public.inventory_items(
  id bigserial primary key,
  store_id integer not null default 1,
  name text not null,
  category text not null default '物販' check (category in ('物販','消耗品')),
  price integer not null default 0 check (price>=0),
  cost integer not null default 0 check (cost>=0),
  pos_label text,
  show_in_pos boolean not null default true,
  reorder_point integer not null default 0,
  active boolean not null default true,
  sort_order integer not null default 0,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by integer
);
create table if not exists public.inventory_moves(
  id bigserial primary key,
  item_id bigint not null references public.inventory_items(id) on delete cascade,
  store_id integer not null default 1,
  date date not null,
  kind text not null check (kind in ('purchase','use','adjust')),
  qty integer not null,
  amount integer,
  supplier text,
  memo text,
  created_by integer,
  created_at timestamptz not null default now()
);
create index if not exists inventory_moves_item_date_idx on public.inventory_moves(item_id,date);
alter table public.inventory_items enable row level security;
alter table public.inventory_moves enable row level security;
create policy inventory_items_staff on public.inventory_items for all using (is_staff()) with check (is_staff());
create policy inventory_moves_staff on public.inventory_moves for all using (is_staff()) with check (is_staff());
grant select, insert, update, delete on public.inventory_items, public.inventory_moves to authenticated;
grant usage, select on sequence public.inventory_items_id_seq, public.inventory_moves_id_seq to authenticated;

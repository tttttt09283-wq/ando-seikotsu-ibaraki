-- ATF OFFICE 本部システム 初期スキーマ（Supabase PostgreSQL）
-- 金額はすべて bigint（整数の円）。人工数・時間は numeric（誤差のない10進数）。
-- 内部IDは uuid。行レベルセキュリティ（RLS）を全テーブルで有効にする。

create extension if not exists pgcrypto;
create schema if not exists app;
grant usage on schema app to authenticated, service_role;

-- 共通：更新日時
create or replace function app.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ===== 会社・利用者 =====
create table company_settings (
  id int primary key default 1 check (id = 1),
  company_name text not null default 'ATF',
  trade_name text not null default '',
  representative text not null default '',
  issuer_name text not null default '',
  postal_code text not null default '',
  address text not null default '',
  phone text not null default '',
  invoice_reg_no text not null default '' check (invoice_reg_no = '' or invoice_reg_no ~ '^T[0-9]{13}$'),
  bank_name text not null default '',
  bank_branch text not null default '',
  bank_account_type text not null default '普通',
  bank_account_number text not null default '',
  bank_account_holder text not null default '',
  tax_rounding text not null default 'ROUND' check (tax_rounding in ('ROUND','FLOOR','CEIL')),
  invoice_prefix text not null default '',
  management_start date not null default '2026-11-01',
  opening_cash bigint not null default 0,
  opening_cash_date date not null default '2026-11-01',
  updated_at timestamptz not null default now()
);
insert into company_settings (id) values (1) on conflict do nothing;

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role text not null check (role in ('admin','accountant')),
  can_view_salary boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 権限判定（security definer：profiles の RLS を経由せずに判定する）
create or replace function app.role() returns text language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active
$$;
create or replace function app.is_staff() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active)
$$;
create or replace function app.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'admin')
$$;
create or replace function app.can_view_salary() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and can_view_salary)
$$;
grant execute on function app.role(), app.is_staff(), app.is_admin(), app.can_view_salary() to authenticated;

-- ===== マスタ =====
create table employees (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kana text not null default '',
  employment_type text not null check (employment_type in ('monthly','daily','manday','outsource')),
  hire_date date,
  leave_date date,
  status text not null default 'active' check (status in ('active','inactive')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name)
);

-- 単価は適用開始日ごとに保存（過去の確定原価が変わらないように）
create table employee_rate_history (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  effective_from date not null,
  monthly_salary bigint check (monthly_salary >= 0),
  daily_wage bigint check (daily_wage >= 0),
  manday_rate bigint check (manday_rate >= 0),
  overtime_rate bigint check (overtime_rate >= 0),
  outsource_rate bigint check (outsource_rate >= 0),
  created_at timestamptz not null default now(),
  unique (employee_id, effective_from)
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kana text not null default '',
  honorific text not null default '御中',
  postal_code text not null default '',
  address text not null default '',
  closing_day int not null default 31 check (closing_day between 1 and 31),
  pay_months int not null default 1 check (pay_months between 0 and 6),
  pay_day int not null default 31 check (pay_day between 1 and 31),
  notes text not null default '',
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table trades (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort int not null default 0,
  active boolean not null default true
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  business_no text not null default '',
  name text not null,
  -- 現場シートに表示する名前（同名の現場を取引先名などで区別する。重複不可）
  sheet_label text not null unique,
  address text not null default '',
  trade_id uuid references trades(id),
  manager text not null default '',
  start_date date,
  end_planned_date date,
  completed_date date,
  contract_type text not null check (contract_type in ('manday','lump')),
  contract_amount bigint check (contract_amount >= 0),
  budget_cost bigint check (budget_cost >= 0),
  status text not null default 'active' check (status in ('planned','active','paused','done','billed')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on projects (client_id);

create table project_rate_history (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  effective_from date not null,
  bill_manday_rate bigint not null check (bill_manday_rate >= 0),
  bill_overtime_rate bigint not null default 0 check (bill_overtime_rate >= 0),
  unique (project_id, effective_from)
);

create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null check (kind in ('project_cost','sga')),
  cost_type text check (cost_type in ('material','outsource','highway','parking','transport','tools','other_direct')),
  sort int not null default 0,
  active boolean not null default true,
  sheet_visible boolean not null default true
);

-- ===== 現場予定・日報・経費 =====
create table work_schedules (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  project_id uuid not null references projects(id),
  meet_time text not null default '',
  address text not null default '',
  staff_names text not null default '',
  description text not null default '',
  caution text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on work_schedules (work_date);

create table daily_reports (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  employee_id uuid not null references employees(id),
  project_id uuid not null references projects(id),
  trade_id uuid references trades(id),
  man_days numeric(4,2) not null check (man_days > 0 and man_days <= 3),
  overtime_hours numeric(5,2) not null default 0 check (overtime_hours >= 0 and overtime_hours <= 24),
  description text not null default '',
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','returned')),
  return_reason text not null default '',
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  source text not null default 'sheet' check (source in ('sheet','office')),
  sheet_record_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on daily_reports (work_date);
create index on daily_reports (project_id, work_date);
create index on daily_reports (employee_id, work_date);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  used_on date not null,
  employee_id uuid references employees(id),
  project_id uuid references projects(id),
  category_id uuid not null references expense_categories(id),
  classification text not null check (classification in ('project_cost','sga')),
  payee text not null default '',
  amount_incl bigint not null check (amount_incl > 0),
  tax_rate int not null default 10 check (tax_rate in (0,8,10)),
  amount_excl bigint not null check (amount_excl >= 0),
  tax_amount bigint not null check (tax_amount >= 0),
  payment_method text not null check (payment_method in ('company_cash','company_card','bank_transfer','staff_advance','other')),
  receipt_url text not null default '',
  notes text not null default '',
  approval_status text not null default 'pending' check (approval_status in ('pending','approved','rejected')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid')),
  paid_on date,
  source text not null default 'sheet' check (source in ('sheet','office')),
  sheet_record_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (amount_excl + tax_amount = amount_incl),
  check (classification <> 'project_cost' or project_id is not null)
);
create index on expenses (used_on);

create table expense_approvals (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references expenses(id) on delete cascade,
  action text not null check (action in ('approve','reject','reopen')),
  actor uuid references profiles(id),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- 立替精算：1つの経費は1回しか精算できない（二重精算の防止）。
-- 経費（原価・販管費）は経費の行で1回だけ計上し、精算はお金の支払いとしてだけ扱う。
create table reimbursements (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  paid_on date not null,
  amount bigint not null check (amount > 0),
  status text not null default 'paid' check (status in ('paid','cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now()
);
create table reimbursement_items (
  id uuid primary key default gen_random_uuid(),
  reimbursement_id uuid not null references reimbursements(id) on delete cascade,
  expense_id uuid not null references expenses(id),
  amount bigint not null check (amount > 0),
  active_expense_id uuid unique  -- 有効な精算のときだけ expense_id を入れる（UNIQUE で二重精算を防止）
);

-- ===== 人件費（経営管理用の支給見込。正式な給与計算ではない） =====
create table payroll_records (
  id uuid primary key default gen_random_uuid(),
  month date not null check (extract(day from month) = 1),
  employee_id uuid not null references employees(id),
  status text not null default 'estimate' check (status in ('estimate','confirmed')),
  work_days int not null default 0,
  man_days numeric(6,2) not null default 0,
  overtime_hours numeric(6,2) not null default 0,
  base_amount bigint not null default 0,
  overtime_amount bigint not null default 0,
  adjustment bigint not null default 0,
  total bigint not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (month, employee_id),
  check (total = base_amount + overtime_amount + adjustment)
);
-- 人件費の配賦（project_id が null の行は本部負担）。合計は payroll_records.total と一致させる。
create table payroll_allocations (
  id uuid primary key default gen_random_uuid(),
  payroll_record_id uuid not null references payroll_records(id) on delete cascade,
  project_id uuid references projects(id),
  amount bigint not null,
  unique nulls not distinct (payroll_record_id, project_id)
);

-- ===== 売上・請求・入金 =====
create table revenue_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  recognized_on date not null,
  kind text not null check (kind in ('manday','overtime','lump_full','lump_progress','lump_installment','additional','reduction')),
  status text not null default 'estimate' check (status in ('estimate','confirmed')),
  description text not null default '',
  quantity numeric(8,2),
  unit_price bigint,
  amount bigint not null,  -- 税抜。減額は負の数
  tax_rate int not null default 10 check (tax_rate in (0,8,10)),
  invoice_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'reduction') = (amount < 0) or amount = 0)
);
create index on revenue_entries (project_id, recognized_on);

create table invoice_number_sequences (scope text primary key, last_number int not null default 0);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  version int not null default 0,
  client_id uuid not null references clients(id),
  billing_month date not null check (extract(day from billing_month) = 1),
  issue_date date not null,
  due_date date,
  subject text not null default '',
  status text not null default 'draft' check (status in ('draft','issued','cancelled')),
  subtotal bigint not null default 0,
  tax_total bigint not null default 0,
  total bigint not null default 0,
  breakdown jsonb not null default '[]',
  notes text not null default '',
  snapshot jsonb,
  pdf_path text,
  pdf_sha256 text,
  issued_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (subtotal + tax_total = total)
);
create index on invoices (client_id, billing_month);
alter table revenue_entries add constraint revenue_entries_invoice_fk foreign key (invoice_id) references invoices(id);

create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  sort int not null default 0,
  project_id uuid references projects(id),
  description text not null,
  quantity numeric(10,2) not null default 1,
  unit text not null default '式',
  unit_price bigint not null,
  amount bigint not null,
  tax_rate int not null default 10 check (tax_rate in (0,8,10))
);

-- 請求の元データ（日報・売上計上）と請求書の紐付け。発行済みのときだけ billed_* に値を入れ、UNIQUE で二重請求を防ぐ。
create table invoice_source_links (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  daily_report_id uuid references daily_reports(id),
  revenue_entry_id uuid references revenue_entries(id),
  billed_daily_report_id uuid unique,
  billed_revenue_entry_id uuid unique,
  check (num_nonnulls(daily_report_id, revenue_entry_id) = 1)
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  paid_on date not null,
  amount bigint not null check (amount > 0),
  fee bigint not null default 0 check (fee >= 0),
  status text not null default 'active' check (status in ('active','cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now()
);
create table payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references payments(id) on delete cascade,
  invoice_id uuid not null references invoices(id),
  amount bigint not null check (amount >= 0),
  fee_amount bigint not null default 0 check (fee_amount >= 0),
  adjustment bigint not null default 0 check (adjustment >= 0)
);
create index on payment_allocations (invoice_id);

-- 現預金の入出金（実績・予定）。売上と入金、費用と支払いは別に管理する。
create table cash_transactions (
  id uuid primary key default gen_random_uuid(),
  txn_date date not null,
  direction text not null check (direction in ('in','out')),
  kind text not null default 'actual' check (kind in ('actual','planned')),
  category text not null,
  amount bigint not null check (amount > 0),
  ref_type text,
  ref_id uuid,
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index on cash_transactions (txn_date);

create table budgets (
  id uuid primary key default gen_random_uuid(),
  month date not null check (extract(day from month) = 1),
  item text not null check (item in ('sales','project_cost','sga')),
  project_id uuid references projects(id),
  amount bigint not null,
  unique nulls not distinct (month, item, project_id)
);

create table monthly_closings (
  month date primary key check (extract(day from month) = 1),
  status text not null check (status in ('closed','open')),
  closed_by uuid references profiles(id),
  closed_at timestamptz,
  reopened_by uuid references profiles(id),
  reopened_at timestamptz,
  reopen_reason text not null default ''
);

-- ===== スプレッドシート連携 =====
create table sheet_connections (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'ATF FIELD 現場管理',
  spreadsheet_url text not null,
  spreadsheet_id text not null unique,
  report_tab text not null default '作業日報',
  expense_tab text not null default '経費入力',
  schedule_tab text not null default '現場予定',
  master_tab text not null default '補助マスタ',
  start_date date not null default '2026-11-01',
  interval_minutes int not null default 5 check (interval_minutes between 5 and 1440),
  auto_sync boolean not null default true,
  status text not null default 'untested' check (status in ('untested','ok','error')),
  last_error text,
  last_sync_at timestamptz,
  next_sync_at timestamptz,
  sync_lock_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- シートの1行（レコードID）と本部データの対応。行番号は参考情報で、識別にはレコードIDを使う。
create table sheet_sync_records (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references sheet_connections(id) on delete cascade,
  tab text not null check (tab in ('report','expense','schedule')),
  sheet_record_id text not null,
  entity_id uuid,
  content_hash text not null,
  last_row int,
  state text not null default 'active' check (state in ('active','missing','conflict','error')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (connection_id, tab, sheet_record_id)
);

create table sheet_sync_logs (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references sheet_connections(id) on delete cascade,
  trigger text not null check (trigger in ('auto','manual','push')),
  status text not null check (status in ('running','success','partial','failed','skipped')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  new_count int not null default 0,
  updated_count int not null default 0,
  unchanged_count int not null default 0,
  error_count int not null default 0,
  conflict_count int not null default 0,
  missing_count int not null default 0,
  attempts int not null default 1,
  message text not null default ''
);
create index on sheet_sync_logs (started_at desc);

-- 不正なデータの隔離（正常なデータの同期は続ける）
create table sheet_sync_errors (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references sheet_connections(id) on delete cascade,
  log_id uuid references sheet_sync_logs(id) on delete set null,
  tab text not null,
  row_number int,
  sheet_record_id text,
  reason text not null,
  fix text not null,
  raw jsonb not null default '{}',
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create table sync_conflicts (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references sheet_connections(id) on delete cascade,
  entity text not null check (entity in ('daily_report','expense')),
  entity_id uuid,
  sheet_record_id text,
  kind text not null check (kind in ('approved_changed','locked_changed','deleted','push_conflict','duplicate_id')),
  before jsonb,
  after jsonb,
  status text not null default 'open' check (status in ('open','accepted','rejected')),
  resolved_by uuid references profiles(id),
  resolved_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now()
);
create unique index sync_conflicts_one_open on sync_conflicts (entity, coalesce(entity_id::text, sheet_record_id), kind) where status = 'open';

create table audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor uuid,
  action text not null,
  entity text not null,
  entity_id text not null default '',
  before jsonb,
  after jsonb,
  reason text not null default ''
);
create index on audit_logs (entity, entity_id);

create table attachments (
  id uuid primary key default gen_random_uuid(),
  entity text not null,
  entity_id uuid not null,
  storage_path text not null unique,
  file_name text not null,
  mime text not null,
  size bigint not null,
  sha256 text not null,
  created_at timestamptz not null default now()
);

-- ===== 更新日時トリガー =====
do $$ declare t text; begin
  foreach t in array array['company_settings','profiles','employees','clients','projects','work_schedules','daily_reports','expenses','payroll_records','revenue_entries','invoices','sheet_connections'] loop
    execute format('create trigger %I before update on %I for each row execute function app.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

-- ===== 月締め：締めた月のデータは変更できない（締め解除は管理者のみ・理由必須） =====
create or replace function app.is_closed(d date) returns boolean language sql stable security definer set search_path = public as $$
  select d is not null and exists (select 1 from monthly_closings where month = date_trunc('month', d)::date and status = 'closed')
$$;
create or replace function app.guard_closed_month() returns trigger language plpgsql as $$
declare col text := tg_argv[0]; o date; n date;
begin
  if tg_op in ('UPDATE','DELETE') then o := (to_jsonb(old) ->> col)::date; end if;
  if tg_op in ('INSERT','UPDATE') then n := (to_jsonb(new) ->> col)::date; end if;
  if app.is_closed(o) or app.is_closed(n) then
    raise exception '締め済みの月（%）のデータは変更できません。管理者が締めを解除してください。', to_char(coalesce(n, o), 'YYYY年MM月') using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger daily_reports_closed before insert or update or delete on daily_reports for each row execute function app.guard_closed_month('work_date');
create trigger expenses_closed before insert or update or delete on expenses for each row execute function app.guard_closed_month('used_on');
create trigger revenue_closed before insert or update or delete on revenue_entries for each row execute function app.guard_closed_month('recognized_on');
create trigger payroll_closed before insert or update or delete on payroll_records for each row execute function app.guard_closed_month('month');
create trigger cash_closed before insert or update or delete on cash_transactions for each row execute function app.guard_closed_month('txn_date');
create trigger payments_closed before insert or update or delete on payments for each row execute function app.guard_closed_month('paid_on');

-- 人件費の配賦：合計が人件費と一致すること（遅延チェック）
create or replace function app.check_allocation_sum() returns trigger language plpgsql as $$
declare rid uuid := coalesce(new.payroll_record_id, old.payroll_record_id); s bigint; t bigint;
begin
  select coalesce(sum(amount),0) into s from payroll_allocations where payroll_record_id = rid;
  select total into t from payroll_records where id = rid;
  if t is not null and s <> t then raise exception '人件費の配賦合計（%）が人件費（%）と一致しません', s, t; end if;
  return null;
end $$;
create constraint trigger payroll_alloc_sum after insert or update or delete on payroll_allocations deferrable initially deferred for each row execute function app.check_allocation_sum();

-- 給与を見られない担当者向け：現場別の人件費「合計」だけを返す（個人別の金額は返さない）
create or replace function app.labor_cost_by_project(p_from date, p_to date)
returns table (project_id uuid, amount bigint) language sql stable security definer set search_path = public as $$
  select a.project_id, sum(a.amount)::bigint
  from payroll_allocations a join payroll_records r on r.id = a.payroll_record_id
  where app.is_staff() and r.month between p_from and p_to
  group by a.project_id
$$;
grant execute on function app.labor_cost_by_project(date, date) to authenticated;

-- ===== 行レベルセキュリティ =====
do $$ declare t text; begin
  foreach t in array array['company_settings','profiles','employees','employee_rate_history','clients','trades','projects','project_rate_history','expense_categories','work_schedules','daily_reports','expenses','expense_approvals','reimbursements','reimbursement_items','payroll_records','payroll_allocations','revenue_entries','invoice_number_sequences','invoices','invoice_items','invoice_source_links','payments','payment_allocations','cash_transactions','budgets','monthly_closings','sheet_connections','sheet_sync_records','sheet_sync_logs','sheet_sync_errors','sync_conflicts','audit_logs','attachments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
grant usage on all sequences in schema public to authenticated;

-- 本部スタッフ（管理者・経理）が使う業務データ
do $$ declare t text; begin
  foreach t in array array['employees','clients','trades','projects','project_rate_history','expense_categories','work_schedules','daily_reports','expenses','expense_approvals','reimbursements','reimbursement_items','revenue_entries','invoice_number_sequences','invoices','invoice_items','invoice_source_links','payments','payment_allocations','cash_transactions','budgets','sheet_sync_records','sheet_sync_logs','sheet_sync_errors','sync_conflicts','attachments'] loop
    execute format('create policy staff_all on %I for all to authenticated using (app.is_staff()) with check (app.is_staff())', t);
  end loop;
end $$;

-- 給与情報：給与閲覧の権限がある人だけ
create policy salary_only on employee_rate_history for all to authenticated using (app.can_view_salary()) with check (app.can_view_salary());
create policy salary_only on payroll_records for all to authenticated using (app.can_view_salary()) with check (app.can_view_salary());
create policy salary_only on payroll_allocations for all to authenticated using (app.can_view_salary()) with check (app.can_view_salary());

-- 会社設定・連携設定：閲覧は本部スタッフ、変更は管理者のみ
create policy read_staff on company_settings for select to authenticated using (app.is_staff());
create policy write_admin on company_settings for update to authenticated using (app.is_admin()) with check (app.is_admin());
create policy read_staff on sheet_connections for select to authenticated using (app.is_staff());
create policy write_admin on sheet_connections for all to authenticated using (app.is_admin()) with check (app.is_admin());

-- 利用者：自分の行は見られる。管理者は全員を管理できる
create policy self_read on profiles for select to authenticated using (id = auth.uid() or app.is_admin());
create policy admin_write on profiles for all to authenticated using (app.is_admin()) with check (app.is_admin());

-- 月締め：締めは本部スタッフ、締め解除（status を open に戻す）は管理者のみ
create policy read_staff on monthly_closings for select to authenticated using (app.is_staff());
create policy close_staff on monthly_closings for insert to authenticated with check (app.is_staff() and status = 'closed');
create policy update_closing on monthly_closings for update to authenticated using (app.is_staff()) with check (status = 'closed' and app.is_staff() or app.is_admin());

-- 操作履歴：追加は本部スタッフ、閲覧は管理者のみ、変更・削除は不可
create policy audit_insert on audit_logs for insert to authenticated with check (app.is_staff());
create policy audit_read on audit_logs for select to authenticated using (app.is_admin());

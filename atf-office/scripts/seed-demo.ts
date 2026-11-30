// デモ用の初期データ（開発・説明用）。実データのデータベースには使わないこと（DB名に dev/demo/test/e2e を含む場合だけ実行）。
import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/(dev|demo|test|e2e)/.test(url.split("/").pop() ?? "")) throw new Error("デモデータは開発用データベース（名前に dev/demo/test/e2e を含む）にだけ登録できます");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  if ((await sql`select count(*)::int as c from employees`)[0].c > 0) { console.log("すでにデータがあります。"); await sql.end(); return; }
  await sql`update company_settings set company_name = 'ATF', trade_name = 'ATFサービス', issuer_name = '担当者', postal_code = '000-0000', address = '（デモ）大阪府どこか市1-2-3', phone = '00-0000-0000', bank_name = 'デモ銀行', bank_branch = '見本支店', bank_account_number = '0000000', bank_account_holder = 'ﾃﾞﾓ', opening_cash = 3000000 where id = 1`;
  const [c1] = await sql`insert into clients (name, kana, closing_day, pay_months, pay_day) values ('見本設備（デモ）', 'ミホンセツビ', 31, 1, 31) returning id`;
  const [c2] = await sql`insert into clients (name, kana, closing_day, pay_months, pay_day) values ('サンプル建設（デモ）', 'サンプルケンセツ', 20, 1, 20) returning id`;
  for (const [i, t] of ["配管", "空調", "電気", "解体"].entries()) await sql`insert into trades (name, sort) values (${t}, ${i})`;
  const cats: [string, string, string | null][] = [["材料費", "project_cost", "material"], ["外注費", "project_cost", "outsource"], ["高速代", "project_cost", "highway"], ["駐車場代", "project_cost", "parking"], ["現場交通費", "project_cost", "transport"], ["現場専用工具費", "project_cost", "tools"], ["その他直接経費", "project_cost", "other_direct"], ["車両費", "sga", null], ["燃料費", "sga", null], ["保険料", "sga", null], ["通信費", "sga", null], ["事務用品費", "sga", null], ["家賃", "sga", null], ["水道光熱費", "sga", null], ["消耗品費", "sga", null], ["システム利用料", "sga", null], ["税理士費用", "sga", null], ["福利厚生費", "sga", null], ["接待交際費", "sga", null], ["その他", "sga", null]];
  for (const [i, [n, k, ct]] of cats.entries()) await sql`insert into expense_categories (name, kind, cost_type, sort, sheet_visible) values (${n}, ${k}, ${ct}, ${i}, ${!["家賃", "税理士費用", "システム利用料", "保険料"].includes(n)})`;
  const emps = [["山田 太郎", "ヤマダ タロウ", "manday", { manday_rate: 15000, overtime_rate: 2000 }], ["佐藤 次郎", "サトウ ジロウ", "daily", { daily_wage: 14000, overtime_rate: 1800 }], ["鈴木 花子", "スズキ ハナコ", "monthly", { monthly_salary: 300000, overtime_rate: 2000 }], ["田中 一", "タナカ ハジメ", "outsource", { outsource_rate: 20000 }]] as const;
  for (const [n, k, t, r] of emps) {
    const [e] = await sql`insert into employees (name, kana, employment_type, hire_date) values (${n}, ${k}, ${t}, '2026-01-01') returning id`;
    await sql`insert into employee_rate_history ${sql({ employee_id: e.id, effective_from: "2026-11-01", ...r } as never)}`;
  }
  const [p1] = await sql`insert into projects (client_id, name, sheet_label, contract_type, status, start_date, address, budget_cost) values (${c1.id}, '松原現場', '松原現場', 'manday', 'active', '2026-11-01', '（デモ）松原市', 600000) returning id`;
  await sql`insert into project_rate_history (project_id, effective_from, bill_manday_rate, bill_overtime_rate) values (${p1.id}, '2026-11-01', 18000, 2500)`;
  const [p2] = await sql`insert into projects (client_id, business_no, name, sheet_label, contract_type, contract_amount, status, start_date, address, budget_cost) values (${c2.id}, '21AD140', '明石市 東朝霧丘 5号地', '明石5号地', 'lump', 1265000, 'active', '2026-11-01', '（デモ）明石市', 800000) returning id`;
  const [p3] = await sql`insert into projects (client_id, name, sheet_label, contract_type, status, start_date) values (${c1.id}, '摂津現場', '摂津現場', 'manday', 'active', '2026-11-10') returning id`;
  await sql`insert into project_rate_history (project_id, effective_from, bill_manday_rate, bill_overtime_rate) values (${p3.id}, '2026-11-01', 18000, 2500)`;
  void p2;
  console.log("デモデータを登録しました");
  await sql.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });

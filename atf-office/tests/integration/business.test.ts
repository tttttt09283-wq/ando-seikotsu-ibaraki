// 業務フロー（承認・人件費・立替精算・請求・入金・PL・月締め）と権限（RLS）のテスト
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { freshDb, seedBasics } from "./helpers";

const url = await freshDb("atf_test_biz");
const { sql, asUser } = await import("@/lib/server/db");
const ops = await import("@/lib/server/services/ops");
const fin = await import("@/lib/server/services/finance");

let db: postgres.Sql;
let ids: Awaited<ReturnType<typeof seedBasics>>;
let admin = "";
let accountant = "";
let outsider = "";

async function mkUser(email: string, role: string | null, salary: boolean) {
  const [u] = await db`insert into auth.users (email, encrypted_password) values (${email}, crypt('pass1234', gen_salt('bf'))) returning id`;
  if (role) await db`insert into profiles (id, display_name, role, can_view_salary) values (${u.id}, ${email}, ${role}, ${salary})`;
  return u.id as string;
}
const report = (emp: string, project: string, date: string, md: string, ot = "0") =>
  db`insert into daily_reports (work_date, employee_id, project_id, man_days, overtime_hours, source) values (${date}, ${emp}, ${project}, ${md}, ${ot}, 'office') returning id`;

beforeAll(async () => {
  db = postgres(url, { max: 1, onnotice: () => {} });
  ids = await seedBasics(db);
  admin = await mkUser("admin@example.com", "admin", true);
  accountant = await mkUser("keiri@example.com", "accountant", false);
  outsider = await mkUser("staff@example.com", null, false);
  await db`insert into employee_rate_history (employee_id, effective_from, manday_rate, overtime_rate) values (${ids.emps["山田 太郎"]}, '2026-11-01', 15000, 2000)`;
  await db`insert into employee_rate_history (employee_id, effective_from, monthly_salary) values (${ids.emps["鈴木 花子"]}, '2026-11-01', 300000)`;
  await db`insert into employee_rate_history (employee_id, effective_from, outsource_rate) values (${ids.emps["田中 外注"]}, '2026-11-01', 20000)`;
});
afterAll(async () => { await db.end(); await sql().end(); });

describe("権限（RLS）", () => {
  it("本部の利用者でない人は何も見られない", async () => {
    const r = await asUser(outsider, (tx) => tx`select count(*)::int as c from daily_reports`);
    expect(r[0].c).toBe(0);
    await expect(asUser(outsider, (tx) => tx`insert into clients (name) values ('x')`)).rejects.toThrow(/row-level security/);
  });
  it("給与の閲覧権限がない経理担当者は単価・人件費を見られない", async () => {
    const r = await asUser(accountant, (tx) => tx`select count(*)::int as c from employee_rate_history`);
    expect(r[0].c).toBe(0);
    const a = await asUser(admin, (tx) => tx`select count(*)::int as c from employee_rate_history`);
    expect(a[0].c).toBe(3);
  });
  it("会社設定・連携設定の変更は管理者だけ", async () => {
    const r = await asUser(accountant, (tx) => tx`update company_settings set company_name = 'X' where id = 1 returning id`);
    expect(r.length).toBe(0);
    const a = await asUser(admin, (tx) => tx`update company_settings set company_name = 'ATF' where id = 1 returning id`);
    expect(a.length).toBe(1);
  });
  it("操作履歴は改ざんできない", async () => {
    await asUser(admin, (tx) => tx`insert into audit_logs (action, entity) values ('TEST', 't')`);
    const d = await asUser(admin, (tx) => tx`delete from audit_logs returning id`);
    expect(d.length).toBe(0);
  });
});

describe("日報承認・人件費", () => {
  it("一括承認と差し戻し", async () => {
    const [a] = await report(ids.emps["山田 太郎"], ids.p1, "2026-11-10", "1", "2");
    const [b] = await report(ids.emps["山田 太郎"], ids.p1, "2026-11-11", "0.5");
    const [c] = await report(ids.emps["鈴木 花子"], ids.p1, "2026-11-12", "1");
    const [d] = await report(ids.emps["田中 外注"], ids.p2, "2026-11-12", "2");
    const [e] = await report(ids.emps["山田 太郎"], ids.p1, "2026-11-13", "1");
    expect(await asUser(accountant, (tx) => ops.approveReports(tx, accountant, [a.id, b.id, c.id, d.id]))).toBe(4);
    await asUser(accountant, (tx) => ops.returnReport(tx, accountant, e.id, "現場名が違います"));
    const [x] = await db`select status, return_reason from daily_reports where id = ${e.id}`;
    expect(x).toEqual({ status: "returned", return_reason: "現場名が違います" });
  });
  it("人件費の計算（承認済みのみ・人工×単価＋残業、固定給の配賦、外注）は給与閲覧者だけ", async () => {
    await expect(asUser(accountant, (tx) => ops.computePayrollMonth(tx, accountant, "2026-11-01"))).rejects.toThrow();
    const r = await asUser(admin, (tx) => ops.computePayrollMonth(tx, admin, "2026-11-01"));
    const yamada = r.find((x) => x.name === "山田 太郎")!;
    expect(yamada.total).toBe(15000 + 7500 + 4000);
    const recs = await db`select e.name, r.total, (select coalesce(sum(amount),0) from payroll_allocations a where a.payroll_record_id = r.id)::bigint as alloc from payroll_records r join employees e on e.id = r.employee_id`;
    for (const x of recs) expect(Number(x.alloc)).toBe(Number(x.total)); // 配賦合計＝人件費（二重計上なし）
    // 経理担当者も PL 用の合計は使える
    const sums = await asUser(accountant, (tx) => tx`select * from app.labor_cost_by_project('2026-11-01', '2026-11-01')`);
    expect(sums.length).toBeGreaterThan(0);
  });
});

describe("経費・立替精算", () => {
  it("承認済みの立替だけ精算でき、二重精算はできない", async () => {
    const [cat] = await db`select id from expense_categories where name = '材料費'`;
    const [x] = await db`insert into expenses (used_on, employee_id, project_id, category_id, classification, amount_incl, amount_excl, tax_amount, payment_method) values ('2026-11-10', ${ids.emps["山田 太郎"]}, ${ids.p1}, ${cat.id}, 'project_cost', 11000, 10000, 1000, 'staff_advance') returning id`;
    await expect(asUser(accountant, (tx) => ops.reimburse(tx, accountant, ids.emps["山田 太郎"], [x.id], "2026-11-25"))).rejects.toThrow(/未承認/);
    await asUser(accountant, (tx) => ops.decideExpense(tx, accountant, x.id, "approve"));
    const r = await asUser(accountant, (tx) => ops.reimburse(tx, accountant, ids.emps["山田 太郎"], [x.id], "2026-11-25"));
    expect(r.total).toBe(11000);
    await expect(asUser(accountant, (tx) => ops.reimburse(tx, accountant, ids.emps["山田 太郎"], [x.id], "2026-11-26"))).rejects.toThrow();
  });
});

describe("請求・入金", () => {
  let invId = "";
  it("人工契約：承認済み日報から請求書を作り、確定する", async () => {
    invId = await asUser(accountant, (tx) => fin.draftInvoice(tx, accountant, ids.clientId, "2026-11-01", [ids.p1]));
    const items = await db`select description, quantity::text, unit_price, amount from invoice_items where invoice_id = ${invId} order by sort`;
    // 山田 1.5人工 + 鈴木 1人工 = 2.5人工 × 18,000、残業 2時間 × 2,500
    expect(items.map((i) => [i.quantity, Number(i.amount)])).toEqual([["2.50", 45000], ["2.00", 5000]]);
    const [inv] = await db`select subtotal, tax_total, total from invoices where id = ${invId}`;
    expect([Number(inv.subtotal), Number(inv.tax_total), Number(inv.total)]).toEqual([50000, 5000, 55000]);
    const num = await asUser(accountant, (tx) => fin.issueInvoice(tx, accountant, invId));
    expect(num).toBe("202611-0001");
  });
  it("二重請求を防止する（同じ日報は次の請求書に入らない・DB制約でも拒否）", async () => {
    await expect(asUser(accountant, (tx) => fin.draftInvoice(tx, accountant, ids.clientId, "2026-11-01", [ids.p1]))).rejects.toThrow(/請求できる明細がありません/);
    const [l] = await db`select daily_report_id from invoice_source_links where invoice_id = ${invId} limit 1`;
    const [other] = await db`insert into invoices (client_id, billing_month, issue_date) values (${ids.clientId}, '2026-11-01', '2026-11-30') returning id`;
    await expect(db`insert into invoice_source_links (invoice_id, daily_report_id, billed_daily_report_id) values (${other.id}, ${l.daily_report_id}, ${l.daily_report_id})`).rejects.toThrow(/duplicate key/);
  });
  it("請負契約：分割請求。契約金額を超える計上はできない", async () => {
    await asUser(accountant, (tx) => fin.addLumpRevenue(tx, accountant, { project_id: ids.p2, recognized_on: "2026-11-30", kind: "lump_installment", description: "第1回（30%）", amount: 300000 }));
    await expect(asUser(accountant, (tx) => fin.addLumpRevenue(tx, accountant, { project_id: ids.p2, recognized_on: "2026-12-31", kind: "lump_installment", description: "第2回", amount: 800000 }))).rejects.toThrow(/契約金額/);
    const id = await asUser(accountant, (tx) => fin.draftInvoice(tx, accountant, ids.clientId, "2026-11-01", [ids.p2]));
    await asUser(accountant, (tx) => fin.issueInvoice(tx, accountant, id));
    const [inv] = await db`select total, number from invoices where id = ${id}`;
    expect(Number(inv.total)).toBe(330000);
    expect(inv.number).toBe("202611-0002");
  });
  it("一部入金 → 未入金残高", async () => {
    await asUser(accountant, (tx) => fin.registerPayment(tx, accountant, { client_id: ids.clientId, paid_on: "2026-12-25", amount: 30000, notes: "", allocations: [{ invoice_id: invId, amount: 30000, fee: 0, adjustment: 0 }] }));
    const b = (await asUser(accountant, (tx) => fin.invoiceBalances(tx))).find((x) => x.id === invId)!;
    expect(b.outstanding).toBe(25000);
    expect(b.payStatus).toBe("一部入金");
    await expect(asUser(accountant, (tx) => fin.registerPayment(tx, accountant, { client_id: ids.clientId, paid_on: "2026-12-26", amount: 30000, notes: "", allocations: [{ invoice_id: invId, amount: 30000, fee: 0, adjustment: 0 }] }))).rejects.toThrow(/未入金残高/);
  });
});

describe("月次PL・月締め", () => {
  it("売上 − 現場原価 ＝ 粗利益、− 販管費 ＝ 営業利益", async () => {
    const pl = await asUser(accountant, (tx) => fin.monthlyPL(tx, "2026-11-01", "2026-11-30"));
    expect(pl.sales).toBe(50000 + 300000);
    expect(pl.material).toBe(10000);
    expect(pl.outsource).toBe(40000);
    expect(pl.grossProfit).toBe(pl.sales - pl.projectCost);
    expect(pl.operatingProfit).toBe(pl.grossProfit - pl.sga);
    expect(pl.sga).toBeGreaterThan(0); // 固定給の本部負担分
  });
  it("締めた月は変更できず、締め解除は管理者だけ（理由必須）", async () => {
    await db`update daily_reports set status = 'approved' where status <> 'approved'`;
    await db`update expenses set approval_status = 'approved' where approval_status = 'pending'`;
    await asUser(accountant, (tx) => ops.closeMonth(tx, accountant, "2026-11-01"));
    await expect(db`update daily_reports set notes = 'x' where work_date = '2026-11-10'`).rejects.toThrow(/締め済み/);
    await expect(asUser(accountant, (tx) => ops.reopenMonth(tx, accountant, "2026-11-01", "訂正"))).rejects.toThrow();
    await expect(asUser(admin, (tx) => ops.reopenMonth(tx, admin, "2026-11-01", ""))).rejects.toThrow(/理由/);
    await asUser(admin, (tx) => ops.reopenMonth(tx, admin, "2026-11-01", "日報の訂正のため"));
    await db`update daily_reports set notes = 'x' where work_date = '2026-11-10'`;
  });
});

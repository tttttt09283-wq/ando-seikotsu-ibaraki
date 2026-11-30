// CSV 出力（Excel で文字化けしない UTF-8 BOM 付き・CSVインジェクション対策）
import { requireUser } from "@/lib/server/session";
import { asUser } from "@/lib/server/db";
import { toCsv } from "@/lib/calc/csv-export";
import { plSeries } from "@/lib/server/services/finance";

const TITLES: Record<string, string> = { staff: "スタッフ", clients: "取引先", projects: "現場", reports: "日報", mandays: "人工集計", expenses: "経費", revenue: "売上", invoices: "請求書一覧", payments: "入金実績", payroll: "人件費", pl: "月次PL" };

export async function GET(req: Request) {
  const u = await requireUser();
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type") ?? "";
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("from") ?? "") ? sp.get("from")! : "2026-11-01";
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("to") ?? "") ? sp.get("to")! : "2999-12-31";
  if (!TITLES[type]) return new Response("種類が正しくありません", { status: 400 });
  if (type === "payroll" && !u.canViewSalary) return new Response("給与情報を出力する権限がありません", { status: 403 });
  const [header, rows] = await asUser(u.id, async (tx): Promise<[string[], unknown[][]]> => {
    switch (type) {
      case "staff": return [["氏名", "フリガナ", "形態", "入社日", "退職日", "在籍"], (await tx`select name, kana, employment_type, hire_date::text, leave_date::text, status from employees order by kana`).map((r) => Object.values(r))];
      case "clients": return [["取引先名", "フリガナ", "敬称", "住所", "締め日", "支払月", "支払日"], (await tx`select name, kana, honorific, address, closing_day, pay_months, pay_day from clients order by kana`).map((r) => Object.values(r))];
      case "projects": return [["取引先", "事業番号", "物件名", "シート表示名", "契約形態", "請負金額", "予算原価", "状態", "開始日", "完了日"], (await tx`select c.name, p.business_no, p.name, p.sheet_label, p.contract_type, p.contract_amount, p.budget_cost, p.status, p.start_date::text, p.completed_date::text from projects p join clients c on c.id = p.client_id order by p.sheet_label`).map((r) => Object.values(r))];
      case "reports": return [["作業日", "氏名", "現場", "人工数", "残業時間", "作業内容", "状態", "取得元"], (await tx`select d.work_date::text, e.name, p.sheet_label, d.man_days::text, d.overtime_hours::text, d.description, d.status, d.source from daily_reports d join employees e on e.id = d.employee_id join projects p on p.id = d.project_id where d.work_date between ${from} and ${to} order by d.work_date`).map((r) => Object.values(r))];
      case "mandays": return [["年月", "氏名", "出勤日数", "人工数", "残業時間"], (await tx`select to_char(d.work_date,'YYYY-MM'), e.name, count(distinct d.work_date), sum(d.man_days)::text, sum(d.overtime_hours)::text from daily_reports d join employees e on e.id = d.employee_id where d.status = 'approved' and d.work_date between ${from} and ${to} group by 1, 2 order by 1, 2`).map((r) => Object.values(r))];
      case "expenses": return [["利用日", "氏名", "現場", "経費科目", "区分", "支払先", "税込", "税抜", "消費税", "支払方法", "承認", "支払"], (await tx`select x.used_on::text, e.name, p.sheet_label, c.name, x.classification, x.payee, x.amount_incl, x.amount_excl, x.tax_amount, x.payment_method, x.approval_status, x.payment_status from expenses x left join employees e on e.id = x.employee_id left join projects p on p.id = x.project_id join expense_categories c on c.id = x.category_id where x.used_on between ${from} and ${to} order by x.used_on`).map((r) => Object.values(r))];
      case "revenue": return [["売上認識日", "現場", "種類", "状態", "内容", "金額（税抜）"], (await tx`select r.recognized_on::text, p.sheet_label, r.kind, r.status, r.description, r.amount from revenue_entries r join projects p on p.id = r.project_id where r.recognized_on between ${from} and ${to} order by 1`).map((r) => Object.values(r))];
      case "invoices": return [["請求書番号", "取引先", "対象月", "請求日", "支払期限", "税抜", "消費税", "税込", "状態"], (await tx`select i.number, c.name, i.billing_month::text, i.issue_date::text, i.due_date::text, i.subtotal, i.tax_total, i.total, i.status from invoices i join clients c on c.id = i.client_id where i.issue_date between ${from} and ${to} order by i.issue_date`).map((r) => Object.values(r))];
      case "payments": return [["入金日", "取引先", "入金額", "振込手数料", "状態", "備考"], (await tx`select p.paid_on::text, c.name, p.amount, p.fee, p.status, p.notes from payments p join clients c on c.id = p.client_id where p.paid_on between ${from} and ${to} order by 1`).map((r) => Object.values(r))];
      case "payroll": return [["月", "氏名", "出勤日数", "人工", "残業", "基本", "残業代", "調整", "合計", "状態"], (await tx`select to_char(r.month,'YYYY-MM'), e.name, r.work_days, r.man_days::text, r.overtime_hours::text, r.base_amount, r.overtime_amount, r.adjustment, r.total, r.status from payroll_records r join employees e on e.id = r.employee_id where r.month between ${from} and ${to} order by 1, 2`).map((r) => Object.values(r))];
      case "pl": {
        const s = await plSeries(tx, from >= "2026-11-01" ? from : "2026-11-01", 12);
        return [["年月", "売上高", "人件費", "外注費", "材料費", "交通費", "工具費", "その他直接", "現場原価", "粗利益", "販管費", "営業利益"], s.months.map((m) => [m.ym, m.pl.sales, m.pl.labor, m.pl.outsource, m.pl.material, m.pl.transport, m.pl.tools, m.pl.otherDirect, m.pl.projectCost, m.pl.grossProfit, m.pl.sga, m.pl.operatingProfit])];
      }
    }
    return [[], []];
  });
  return new Response(toCsv(header, rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${TITLES[type]}_${from}_${to}.csv`)}` } });
}

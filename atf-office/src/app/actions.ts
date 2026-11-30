"use server";
// 画面から呼ぶサーバー処理。すべてログイン確認＋利用者としてDB処理（RLS）を行う。
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withUser, type CurrentUser, type Role } from "@/lib/server/session";
import { AccessError, UserError, sql, type Tx } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import * as ops from "@/lib/server/services/ops";
import * as fin from "@/lib/server/services/finance";
import { resolveConflict } from "@/lib/server/services/conflicts";
import { runSync, testConnection } from "@/lib/sheets/sync";
import { pushMasters, pushSchedules, pushEntity } from "@/lib/sheets/push";
import { spreadsheetIdFromUrl } from "@/lib/sheets/layout";
import { parseDecimal } from "@/lib/sheets/parse";
import { generateInvoicePdf } from "@/lib/server/services/pdf";

type S = { ok?: boolean; error?: string; message?: string; data?: unknown } | null;

function translate(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (e instanceof UserError || e instanceof AccessError) return m;
  if (/締め済み/.test(m)) return m.replace(/^.*?(締め済み)/, "$1");
  if (/row-level security|permission denied/i.test(m)) return "この操作を行う権限がありません（管理者に確認してください）";
  if (/duplicate key/i.test(m)) return "同じ内容がすでに登録されています（重複）";
  if (/violates foreign key/i.test(m)) return "他のデータで使われているため、この操作はできません";
  if (/violates check constraint/i.test(m)) return "入力内容が正しくありません（金額・数値・日付を確認してください）";
  console.error(e);
  return `処理に失敗しました：${m}`;
}
async function act(fn: (tx: Tx, u: CurrentUser) => Promise<S | void>, role?: Role, after?: () => Promise<void>): Promise<S> {
  try {
    const r = await withUser(fn, role);
    if (after) await after();
    revalidatePath("/", "layout");
    return r ?? { ok: true, message: "保存しました" };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    return { error: translate(e) };
  }
}
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const yen = (fd: FormData, k: string, required = false) => {
  const v = s(fd, k).normalize("NFKC").replace(/[,¥円\s]/g, "");
  if (!v) { if (required) throw new UserError("金額を入力してください"); return null; }
  if (!/^-?\d{1,12}$/.test(v)) throw new UserError(`金額「${s(fd, k)}」が正しくありません（数字で入力してください）`);
  return Number(v);
};
const date = (fd: FormData, k: string, required = true) => {
  const v = s(fd, k);
  if (!v) { if (required) throw new UserError("日付を入力してください"); return null; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new UserError("日付の形式が正しくありません");
  return v;
};
const dec = (fd: FormData, k: string, label: string) => {
  const v = parseDecimal(s(fd, k) || "0");
  if (v === null) throw new UserError(`${label}は数字で入力してください（例：1.5）`);
  return v;
};
const opt = (v: string) => (v ? v : null);

// ---------- スプレッドシート連携 ----------
export async function saveConnectionAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const url = s(fd, "url");
    const id = spreadsheetIdFromUrl(url);
    if (!id) throw new UserError("スプレッドシートのURLが正しくありません。ブラウザでスプレッドシートを開き、上のアドレス欄のURLをそのまま貼り付けてください");
    const interval = Number(s(fd, "interval") || 5);
    const data = { url, id, report: s(fd, "report_tab") || "作業日報", expense: s(fd, "expense_tab") || "経費入力", schedule: s(fd, "schedule_tab") || "現場予定", start: date(fd, "start_date")!, auto: fd.get("auto_sync") === "on" };
    const [ex] = await tx`select id from sheet_connections limit 1`;
    if (ex) await tx`update sheet_connections set spreadsheet_url = ${url}, spreadsheet_id = ${id}, report_tab = ${data.report}, expense_tab = ${data.expense}, schedule_tab = ${data.schedule}, start_date = ${data.start}, interval_minutes = ${interval}, auto_sync = ${data.auto}, status = 'untested' where id = ${ex.id}`;
    else await tx`insert into sheet_connections (spreadsheet_url, spreadsheet_id, report_tab, expense_tab, schedule_tab, start_date, interval_minutes, auto_sync) values (${url}, ${id}, ${data.report}, ${data.expense}, ${data.schedule}, ${data.start}, ${interval}, ${data.auto})`;
    await audit(tx, u.id, "SAVE", "sheet_connection", id, { after: data });
    return { ok: true, message: "保存しました。続けて「接続テスト」を押してください" };
  }, "admin");
}
async function connectionId(tx: Tx) {
  const [c] = await tx`select * from sheet_connections limit 1`;
  if (!c) throw new UserError("先にスプレッドシートのURLを登録してください");
  return c;
}
export async function testConnectionAction(): Promise<S> {
  return act(async (tx) => {
    const c = await connectionId(tx);
    const r = await testConnection(c as never);
    await sql()`update sheet_connections set status = ${r.ok ? "ok" : "error"}, last_error = ${r.ok ? null : r.message} where id = ${c.id}`;
    if (!r.ok) throw new UserError(r.message);
    return { ok: true, message: r.message };
  });
}
export async function syncNowAction(): Promise<S> {
  return act(async (tx) => {
    const c = await connectionId(tx);
    const r = await runSync(c.id, "manual");
    if (r.status === "failed") throw new UserError(r.message);
    return { ok: true, message: r.status === "skipped" ? r.message : `更新しました：${r.message}` };
  });
}
export async function toggleAutoSyncAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => {
    await tx`update sheet_connections set auto_sync = ${s(fd, "on") === "1"}`;
    return { ok: true, message: s(fd, "on") === "1" ? "自動同期をONにしました" : "自動同期をOFFにしました" };
  }, "admin");
}
export async function pushMastersAction(): Promise<S> {
  return act(async (tx) => {
    const c = await connectionId(tx);
    const r = await pushMasters(c.id);
    return { ok: true, message: `現場シートの補助マスタを更新しました（スタッフ${r.staff}名・現場${r.sites}件・工種${r.trades}件・経費科目${r.categories}件）` };
  });
}
export async function pushSchedulesAction(): Promise<S> {
  return act(async (tx) => {
    const c = await connectionId(tx);
    const n = await pushSchedules(c.id);
    return { ok: true, message: `現場シートの「現場予定」を更新しました（${n}件）` };
  });
}
export async function resolveConflictAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const decision = s(fd, "decision") === "accept" ? "accept" : "reject";
    await resolveConflict(tx, u.id, s(fd, "id"), decision, s(fd, "reason"));
    return { ok: true, message: decision === "accept" ? "現場の内容を採用しました" : "本部の内容を残しました" };
  });
}
export async function resolveErrorAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => { await tx`update sheet_sync_errors set resolved = true where id = ${s(fd, "id")}`; });
}

// ---------- 日報 ----------
export async function approveReportsAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const n = await ops.approveReports(tx, u.id, fd.getAll("id").map(String));
    return { ok: true, message: `${n}件を承認しました` };
  });
}
export async function returnReportAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await ops.returnReport(tx, u.id, s(fd, "id"), s(fd, "reason")); return { ok: true, message: "差し戻しました" }; });
}
export async function saveReportAction(_: S, fd: FormData): Promise<S> {
  const id = s(fd, "id") || null;
  let syncMsg = "";
  return act(async (tx, u) => {
    const rid = await ops.saveReport(tx, u.id, id, {
      work_date: date(fd, "work_date")!, employee_id: s(fd, "employee_id"), project_id: s(fd, "project_id"), trade_id: opt(s(fd, "trade_id")),
      man_days: dec(fd, "man_days", "人工数"), overtime_hours: dec(fd, "overtime_hours", "残業時間"), description: s(fd, "description"), notes: s(fd, "notes"),
    }, s(fd, "reason"));
    return { ok: true, message: id ? "修正しました（再確認が必要なため「未確認」に戻しました）" : "登録しました", data: rid };
  }, undefined, async () => {
    if (!id) return;
    const [c] = await sql()`select id from sheet_connections limit 1`;
    if (!c) return;
    try {
      const r = await pushEntity(c.id, "report", id);
      if (!r.ok) syncMsg = r.message;
    } catch (e) { syncMsg = `現場シートへの反映に失敗しました：${(e as Error).message}`; }
    if (syncMsg) throw new UserError(`本部では修正しました。${syncMsg}`);
  });
}

// ---------- 経費 ----------
export async function decideExpenseAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const ids = fd.getAll("id").map(String);
    const a = s(fd, "action") as "approve" | "reject" | "reopen";
    for (const id of ids) await ops.decideExpense(tx, u.id, id, a, s(fd, "note"));
    return { ok: true, message: `${ids.length}件を${a === "approve" ? "承認" : a === "reject" ? "却下" : "未承認に戻"}しました` };
  });
}
export async function classifyExpenseAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const [cat] = await tx`select kind from expense_categories where id = ${s(fd, "category_id")}`;
    await ops.classifyExpense(tx, u.id, s(fd, "id"), cat.kind, s(fd, "category_id"));
  });
}
export async function officeExpenseAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    await ops.saveOfficeExpense(tx, u.id, { used_on: date(fd, "used_on")!, category_id: s(fd, "category_id"), project_id: opt(s(fd, "project_id")), payee: s(fd, "payee"), amount_incl: yen(fd, "amount", true)!, tax_rate: Number(s(fd, "tax_rate") || 10), payment_method: s(fd, "payment_method"), notes: s(fd, "notes") });
    return { ok: true, message: "経費を登録しました" };
  });
}
export async function reimburseAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const r = await ops.reimburse(tx, u.id, s(fd, "employee_id"), fd.getAll("expense_id").map(String), date(fd, "paid_on")!);
    return { ok: true, message: `立替精算を記録しました（${r.total.toLocaleString()}円）` };
  });
}
export async function cancelReimbursementAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await ops.cancelReimbursement(tx, u.id, s(fd, "id"), s(fd, "reason")); });
}

// ---------- マスタ ----------
export async function saveEmployeeAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const id = s(fd, "id");
    const d = { name: s(fd, "name").normalize("NFKC").replace(/\s+/g, " "), kana: s(fd, "kana"), employment_type: s(fd, "employment_type"), hire_date: opt(s(fd, "hire_date")), leave_date: opt(s(fd, "leave_date")), status: s(fd, "status") || "active", notes: s(fd, "notes") };
    if (!d.name) throw new UserError("氏名を入力してください");
    let eid = id;
    if (id) await tx`update employees set ${tx(d)} where id = ${id}`;
    else eid = (await tx`insert into employees ${tx(d)} returning id`)[0].id;
    await audit(tx, u.id, id ? "UPDATE" : "CREATE", "employee", eid, { after: d });
    if (!id) redirect(`/staff/${eid}`);
  });
}
export async function saveEmployeeRateAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    if (!u.canViewSalary) throw new AccessError("給与情報を扱う権限がありません");
    const d = { employee_id: s(fd, "employee_id"), effective_from: date(fd, "effective_from")!, monthly_salary: yen(fd, "monthly_salary"), daily_wage: yen(fd, "daily_wage"), manday_rate: yen(fd, "manday_rate"), overtime_rate: yen(fd, "overtime_rate"), outsource_rate: yen(fd, "outsource_rate") };
    await tx`insert into employee_rate_history ${tx(d)} on conflict (employee_id, effective_from) do update set monthly_salary = excluded.monthly_salary, daily_wage = excluded.daily_wage, manday_rate = excluded.manday_rate, overtime_rate = excluded.overtime_rate, outsource_rate = excluded.outsource_rate`;
    await audit(tx, u.id, "RATE", "employee", d.employee_id, { after: d });
    return { ok: true, message: `${d.effective_from} から適用する単価を保存しました（それより前の確定済み原価は変わりません）` };
  });
}
export async function saveClientAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const id = s(fd, "id");
    const d = { name: s(fd, "name"), kana: s(fd, "kana"), honorific: s(fd, "honorific") || "御中", postal_code: s(fd, "postal_code"), address: s(fd, "address"), closing_day: Number(s(fd, "closing_day") || 31), pay_months: Number(s(fd, "pay_months") || 1), pay_day: Number(s(fd, "pay_day") || 31), notes: s(fd, "notes"), status: s(fd, "status") || "active" };
    if (!d.name) throw new UserError("取引先名を入力してください");
    if (id) await tx`update clients set ${tx(d)} where id = ${id}`;
    else await tx`insert into clients ${tx(d)}`;
    await audit(tx, u.id, id ? "UPDATE" : "CREATE", "client", id || d.name, { after: d });
  });
}
export async function saveProjectAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const id = s(fd, "id");
    const [cl] = await tx`select name from clients where id = ${s(fd, "client_id")}`;
    if (!cl) throw new UserError("取引先を選んでください");
    const name = s(fd, "name");
    if (!name) throw new UserError("物件名（現場名）を入力してください");
    let label = s(fd, "sheet_label") || name;
    const dup = await tx`select id from projects where sheet_label = ${label} and id <> ${id || "00000000-0000-0000-0000-000000000000"}`;
    if (dup.length) label = `${name}（${cl.name}）`; // 同じ現場名は取引先名で区別
    const d = { client_id: s(fd, "client_id"), business_no: s(fd, "business_no"), name, sheet_label: label, address: s(fd, "address"), trade_id: opt(s(fd, "trade_id")), manager: s(fd, "manager"), start_date: opt(s(fd, "start_date")), end_planned_date: opt(s(fd, "end_planned_date")), completed_date: opt(s(fd, "completed_date")), contract_type: s(fd, "contract_type"), contract_amount: yen(fd, "contract_amount"), budget_cost: yen(fd, "budget_cost"), status: s(fd, "status") || "active", notes: s(fd, "notes") };
    if (d.contract_type === "lump" && !d.contract_amount) throw new UserError("請負契約は請負金額を入力してください");
    let pid = id;
    if (id) await tx`update projects set ${tx(d)} where id = ${id}`;
    else pid = (await tx`insert into projects ${tx(d)} returning id`)[0].id;
    const rate = yen(fd, "bill_manday_rate");
    if (rate !== null) {
      const from = date(fd, "rate_from", false) ?? d.start_date ?? "2026-11-01";
      await tx`insert into project_rate_history (project_id, effective_from, bill_manday_rate, bill_overtime_rate) values (${pid}, ${from}, ${rate}, ${yen(fd, "bill_overtime_rate") ?? 0})
        on conflict (project_id, effective_from) do update set bill_manday_rate = excluded.bill_manday_rate, bill_overtime_rate = excluded.bill_overtime_rate`;
    }
    await audit(tx, u.id, id ? "UPDATE" : "CREATE", "project", pid, { after: d });
    if (!id) redirect(`/projects/${pid}`);
    return { ok: true, message: label !== (s(fd, "sheet_label") || name) ? `保存しました（同じ名前の現場があるため、シートでは「${label}」と表示します）` : "保存しました" };
  });
}
export async function saveScheduleAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => {
    const d = { work_date: date(fd, "work_date")!, project_id: s(fd, "project_id"), meet_time: s(fd, "meet_time"), address: s(fd, "address"), staff_names: fd.getAll("staff").map(String).join("、"), description: s(fd, "description"), caution: s(fd, "caution") };
    if (!d.project_id) throw new UserError("現場を選んでください");
    if (!d.address) { const [p] = await tx`select address from projects where id = ${d.project_id}`; d.address = p?.address ?? ""; }
    await tx`insert into work_schedules ${tx(d)}`;
    return { ok: true, message: "予定を登録しました。「現場シートに反映」を押すと現場の人が見られるようになります" };
  });
}
export async function deleteScheduleAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => { await tx`delete from work_schedules where id = ${s(fd, "id")}`; });
}
export async function saveSimpleMasterAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => {
    const kind = s(fd, "kind");
    const name = s(fd, "name");
    if (!name) throw new UserError("名前を入力してください");
    if (kind === "trade") await tx`insert into trades (name) values (${name}) on conflict (name) do update set active = true`;
    else if (kind === "category") await tx`insert into expense_categories (name, kind, cost_type) values (${name}, ${s(fd, "cat_kind")}, ${opt(s(fd, "cost_type"))}) on conflict (name) do update set active = true, kind = excluded.kind, cost_type = excluded.cost_type`;
    return { ok: true, message: "追加しました。「現場シートに反映」で現場のプルダウンにも出ます" };
  });
}
export async function toggleMasterAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => {
    if (s(fd, "kind") === "trade") await tx`update trades set active = not active where id = ${s(fd, "id")}`;
    else await tx`update expense_categories set active = not active where id = ${s(fd, "id")}`;
  });
}

// ---------- 人件費 ----------
export async function computePayrollAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    if (!u.canViewSalary) throw new AccessError("給与情報を扱う権限がありません");
    const r = await ops.computePayrollMonth(tx, u.id, `${s(fd, "month").slice(0, 7)}-01`);
    const miss = r.filter((x) => x.missingRate).map((x) => x.name);
    return { ok: true, message: `人件費（支給見込）を計算しました：${r.length}名${miss.length ? `。単価が未登録：${miss.join("、")}` : ""}` };
  });
}
export async function adjustPayrollAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await ops.setPayrollAdjustment(tx, u.id, s(fd, "id"), yen(fd, "adjustment") ?? 0); });
}
export async function confirmPayrollAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { const n = await ops.confirmPayroll(tx, u.id, `${s(fd, "month").slice(0, 7)}-01`); return { ok: true, message: `${n}名分を確定しました（以後、単価を変えても変わりません）` }; });
}

// ---------- 売上・請求・入金 ----------
export async function addRevenueAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    await fin.addLumpRevenue(tx, u.id, { project_id: s(fd, "project_id"), recognized_on: date(fd, "recognized_on")!, kind: s(fd, "kind"), description: s(fd, "description"), amount: yen(fd, "amount", true)! });
    return { ok: true, message: "売上計上を登録しました（請求書を確定すると確定売上になります）" };
  });
}
export async function draftInvoiceAction(_: S, fd: FormData): Promise<S> {
  let id = "";
  const r = await act(async (tx, u) => { id = await fin.draftInvoice(tx, u.id, s(fd, "client_id"), `${s(fd, "month").slice(0, 7)}-01`, fd.getAll("project_id").map(String)); });
  if (r?.ok) redirect(`/invoices/${id}`);
  return r;
}
export async function invoiceAdjustAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await fin.addInvoiceAdjustment(tx, u.id, s(fd, "id"), s(fd, "description") || "調整", yen(fd, "amount", true)!); });
}
export async function updateInvoiceHeaderAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => {
    const r = await tx`update invoices set issue_date = ${date(fd, "issue_date")!}, due_date = ${date(fd, "due_date", false)}, subject = ${s(fd, "subject")}, notes = ${s(fd, "notes")} where id = ${s(fd, "id")} and status = 'draft' returning id`;
    if (!r.length) throw new UserError("確定済みの請求書は変更できません");
  });
}
export async function issueInvoiceAction(_: S, fd: FormData): Promise<S> {
  const id = s(fd, "id");
  let number = "";
  const r = await act(async (tx, u) => { number = await fin.issueInvoice(tx, u.id, id); });
  if (!r?.ok) return r;
  try {
    const p = await generateInvoicePdf(id);
    return { ok: true, message: `確定しました（請求書番号 ${number}）。PDFを保存しました：${p}` };
  } catch (e) {
    return { ok: true, message: `確定しました（請求書番号 ${number}）。ただしPDFの作成に失敗しました：${(e as Error).message}。請求書画面の「PDFを作り直す」を押してください` };
  }
}
export async function regeneratePdfAction(_: S, fd: FormData): Promise<S> {
  return act(async () => { const p = await generateInvoicePdf(s(fd, "id")); return { ok: true, message: `PDFを保存しました：${p}` }; });
}
export async function cancelInvoiceAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await fin.cancelInvoice(tx, u.id, s(fd, "id"), s(fd, "reason")); return { ok: true, message: "取り消しました" }; });
}
export async function paymentAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const inv = fd.getAll("invoice_id").map(String);
    const allocations = inv.map((id) => ({ invoice_id: id, amount: yen(fd, `amount_${id}`) ?? 0, fee: yen(fd, `fee_${id}`) ?? 0, adjustment: yen(fd, `adj_${id}`) ?? 0 })).filter((a) => a.amount || a.fee || a.adjustment);
    await fin.registerPayment(tx, u.id, { client_id: s(fd, "client_id"), paid_on: date(fd, "paid_on")!, amount: yen(fd, "amount", true)!, notes: s(fd, "notes"), allocations });
    return { ok: true, message: "入金を登録しました" };
  });
}
export async function cancelPaymentAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await fin.cancelPayment(tx, u.id, s(fd, "id"), s(fd, "reason")); });
}

// ---------- 資金・月締め・設定 ----------
export async function cashTxAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const d = { txn_date: date(fd, "txn_date")!, direction: s(fd, "direction"), kind: s(fd, "kind"), category: s(fd, "category") || "その他", amount: yen(fd, "amount", true)!, notes: s(fd, "notes") };
    await tx`insert into cash_transactions ${tx(d)}`;
    await audit(tx, u.id, "CREATE", "cash", d.txn_date, { after: d });
  });
}
export async function closeMonthAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await ops.closeMonth(tx, u.id, `${s(fd, "month").slice(0, 7)}-01`); return { ok: true, message: "月を締めました。この月のデータは変更できなくなりました" }; });
}
export async function reopenMonthAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => { await ops.reopenMonth(tx, u.id, s(fd, "month"), s(fd, "reason")); return { ok: true, message: "締めを解除しました（理由を記録しました）" }; }, "admin");
}
export async function saveCompanyAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const keys = ["company_name", "trade_name", "representative", "issuer_name", "postal_code", "address", "phone", "invoice_reg_no", "bank_name", "bank_branch", "bank_account_type", "bank_account_number", "bank_account_holder", "invoice_prefix", "tax_rounding"];
    const d: Record<string, unknown> = Object.fromEntries(keys.map((k) => [k, s(fd, k)]));
    d.invoice_reg_no = String(d.invoice_reg_no).normalize("NFKC");
    if (d.invoice_reg_no && !/^T\d{13}$/.test(String(d.invoice_reg_no))) throw new UserError("登録番号は「T」＋13桁の数字で入力してください（未登録なら空欄）");
    d.management_start = date(fd, "management_start");
    d.opening_cash = yen(fd, "opening_cash") ?? 0;
    d.opening_cash_date = date(fd, "opening_cash_date");
    const r = await tx`update company_settings set ${tx(d as never)} where id = 1 returning id`;
    if (!r.length) throw new AccessError("会社設定は管理者だけが変更できます");
    await audit(tx, u.id, "UPDATE", "company_settings", "1", { after: d });
  }, "admin");
}
export async function saveUserAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx, u) => {
    const email = s(fd, "email").toLowerCase();
    const role = s(fd, "role") === "admin" ? "admin" : "accountant";
    const salary = fd.get("can_view_salary") === "on";
    const name = s(fd, "display_name") || email;
    const id = s(fd, "id");
    if (id) {
      if (id === u.id && role !== "admin") throw new UserError("自分自身を管理者から外すことはできません");
      await tx`update profiles set display_name = ${name}, role = ${role}, can_view_salary = ${salary}, active = ${fd.get("active") === "on"} where id = ${id}`;
    } else {
      const { createAuthUser } = await import("@/lib/server/users");
      const uid = await createAuthUser(email, s(fd, "password"));
      await tx`insert into profiles (id, display_name, role, can_view_salary) values (${uid}, ${name}, ${role}, ${salary})`;
    }
    await audit(tx, u.id, id ? "UPDATE" : "CREATE", "profile", id || email, { after: { email, role, salary } });
  }, "admin");
}

// ---------- データ移行（CSV取込） ----------
export async function importPreviewAction(_: S, fd: FormData): Promise<S> {
  return act(async (tx) => {
    const f = fd.get("file") as File | null;
    if (!f || !f.size) throw new UserError("CSVファイルを選んでください");
    if (f.size > 2 * 1024 * 1024) throw new UserError("ファイルは2MB以下にしてください");
    const { decode, previewImport } = await import("@/lib/server/services/importer");
    const text = decode(Buffer.from(await f.arrayBuffer()));
    const kind = s(fd, "kind") === "clients" ? "clients" : "staff";
    return { ok: true, data: { kind, text, rows: await previewImport(tx, kind, text) } };
  });
}
export async function importCommitAction(kind: "staff" | "clients", text: string): Promise<S> {
  return act(async (tx, u) => {
    const { commitImport } = await import("@/lib/server/services/importer");
    const n = await commitImport(tx, kind, text);
    await audit(tx, u.id, "IMPORT", kind, String(n));
    return { ok: true, message: `${n}件を取り込みました（重複・エラーの行は取り込んでいません）` };
  });
}

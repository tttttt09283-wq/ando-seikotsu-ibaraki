// 本部 → 現場シートへの反映。
// 書き込むのは公開してよい情報だけ（氏名・現場名・工種・経費科目・現場予定・日報/経費の内容）。
// 給与・単価・売上・利益などは絶対に書き込まない（この関数群は金額の列を持たない）。
import { sql, UserError } from "../server/db";
import { sheetsFor, entitySnapshot, openConflict, trimDec, type Connection } from "./sync";
import { REPORT_COLS, EXPENSE_COLS, SCHEDULE_COLS, MASTER_COLS, MANDAY_CHOICES, PAYMENT_METHODS, PAYMENT_METHOD_LABEL, REPORT_ID_COL, EXPENSE_ID_COL, q, colLetter, dataRange } from "./layout";
import { hashContent } from "./parse";

async function conn(id: string): Promise<Connection> {
  const [c] = await sql()<Connection[]>`select * from sheet_connections where id = ${id}`;
  if (!c) throw new UserError("スプレッドシート連携が設定されていません");
  return c;
}
const nowJst = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date()).replace(/-/g, "/");
const sheetDate = (d: string) => d.slice(0, 10).replace(/-/g, "/");

/** 補助マスタ（スタッフ名・現場名・工種・経費科目）をシートに反映 */
export async function pushMasters(connectionId: string) {
  const c = await conn(connectionId);
  const db = sql();
  const staff = (await db`select name from employees where status = 'active' order by kana, name`).map((r) => r.name as string);
  const sites = (await db`select sheet_label from projects where status in ('planned','active','paused') order by sheet_label`).map((r) => r.sheet_label as string);
  const trades = (await db`select name from trades where active order by sort, name`).map((r) => r.name as string);
  const cats = (await db`select name from expense_categories where active and sheet_visible order by sort, name`).map((r) => r.name as string);
  const methods = Object.keys(PAYMENT_METHODS);
  const n = Math.max(staff.length, sites.length, trades.length, cats.length, methods.length, MANDAY_CHOICES.length);
  const rows = Array.from({ length: n }, (_, i) => [staff[i] ?? "", sites[i] ?? "", trades[i] ?? "", cats[i] ?? "", methods[i] ?? "", MANDAY_CHOICES[i] ?? ""]);
  const api = sheetsFor(c);
  await api.batchClear([`${q(c.master_tab)}!A2:${colLetter(MASTER_COLS.length - 1)}`]);
  await api.batchUpdate([{ range: `${q(c.master_tab)}!A1:${colLetter(MASTER_COLS.length - 1)}${n + 1}`, values: [[...MASTER_COLS], ...rows] }]);
  await db`insert into sheet_sync_logs (connection_id, trigger, status, finished_at, message) values (${c.id}, 'push', 'success', now(), ${`補助マスタを反映：スタッフ${staff.length}名・現場${sites.length}件・工種${trades.length}件・経費科目${cats.length}件`})`;
  return { staff: staff.length, sites: sites.length, trades: trades.length, categories: cats.length };
}

/** 現場予定を反映（管理開始日以降。シートの予定タブは本部が管理し、現場は閲覧のみ） */
export async function pushSchedules(connectionId: string) {
  const c = await conn(connectionId);
  const db = sql();
  const rows = await db`select s.id, s.work_date::text as d, p.sheet_label, s.meet_time, s.address, s.staff_names, s.description, s.caution
    from work_schedules s join projects p on p.id = s.project_id where s.work_date >= ${c.start_date} order by s.work_date, s.meet_time, p.sheet_label`;
  const values = rows.map((r) => [sheetDate(r.d), r.sheet_label, r.meet_time, r.address, r.staff_names, r.description, r.caution, r.id]);
  const api = sheetsFor(c);
  await api.batchClear([dataRange(c.schedule_tab, SCHEDULE_COLS)]);
  if (values.length) await api.batchUpdate([{ range: `${q(c.schedule_tab)}!A2:${colLetter(SCHEDULE_COLS.length - 1)}${values.length + 1}`, values }]);
  await db`insert into sheet_sync_logs (connection_id, trigger, status, finished_at, message) values (${c.id}, 'push', 'success', now(), ${`現場予定を反映：${values.length}件`})`;
  return values.length;
}

/**
 * 本部で修正した日報・経費を現場シートの同じレコードIDの行へ反映する。
 * 前回の同期のあとに現場側でも変更されていた場合は上書きせず、管理者に選んでもらう（競合）。
 * 反映後は内容ハッシュを更新するので、次の同期で「現場の新しい変更」として二重に処理しない。
 */
export async function pushEntity(connectionId: string, tab: "report" | "expense", entityId: string): Promise<{ ok: true } | { ok: false; conflict: true; message: string }> {
  const c = await conn(connectionId);
  const db = sql();
  const [rec] = await db`select * from sheet_sync_records where connection_id = ${c.id} and tab = ${tab} and entity_id = ${entityId}`;
  if (!rec) return { ok: true }; // 本部で登録したデータ（シートにない）は反映しない
  const tabName = tab === "report" ? c.report_tab : c.expense_tab;
  const cols = tab === "report" ? REPORT_COLS : EXPENSE_COLS;
  const idCol = tab === "report" ? REPORT_ID_COL : EXPENSE_ID_COL;
  const api = sheetsFor(c);
  const [grid] = await api.batchGet([dataRange(tabName, cols)]);
  const idx = grid.findIndex((row) => (row[idCol] ?? "").trim() === rec.sheet_record_id);
  if (idx < 0) return { ok: false, conflict: true, message: "現場シートに該当の行が見つかりません（削除された可能性があります）" };
  const rowNum = idx + 2;
  // 現場側の今の内容が、前回同期時と同じか確認
  const { loadMasters } = await import("./sync");
  const masters = await db.begin((tx) => loadMasters(tx));
  const { parseReportRow, parseExpenseRow } = await import("./parse");
  const current = Array.from({ length: idCol }, (_, j) => grid[idx][j] ?? "");
  const parsed = tab === "report" ? parseReportRow(current, masters) : parseExpenseRow(current, masters);
  const sheetHash = parsed.data ? hashContent(parsed.data as unknown as Record<string, unknown>) : "invalid";
  if (sheetHash !== rec.content_hash) {
    const before = await db.begin((tx) => entitySnapshot(tx, tab, entityId));
    await openConflict(db, c.id, tab === "report" ? "daily_report" : "expense", entityId, rec.sheet_record_id, "push_conflict", before, { sheet: current });
    return { ok: false, conflict: true, message: "現場シート側でも同じ行が変更されていたため、上書きしませんでした。「確認が必要な変更」でどちらを採用するか選んでください。" };
  }
  const values = await rowValues(tab, entityId);
  await api.batchUpdate([
    { range: `${q(tabName)}!A${rowNum}:${colLetter(idCol - 1)}${rowNum}`, values: [values.cells] },
    { range: `${q(tabName)}!${colLetter(idCol + 2)}${rowNum}`, values: [[nowJst()]] },
  ]);
  await db`update sheet_sync_records set content_hash = ${values.hash}, last_seen_at = now() where id = ${rec.id}`;
  return { ok: true };
}

/** 本部データからシートの1行（入力欄）とその内容ハッシュを作る */
async function rowValues(tab: "report" | "expense", id: string): Promise<{ cells: string[]; hash: string }> {
  const db = sql();
  if (tab === "report") {
    const [x] = await db`select d.work_date::text as d, e.name, p.sheet_label, t.name as trade, d.man_days::text as md, d.overtime_hours::text as ot, d.description, d.notes,
      d.employee_id, d.project_id, d.trade_id from daily_reports d join employees e on e.id = d.employee_id join projects p on p.id = d.project_id left join trades t on t.id = d.trade_id where d.id = ${id}`;
    const data = { work_date: x.d, employee_id: x.employee_id, project_id: x.project_id, trade_id: x.trade_id, man_days: trimDec(x.md), overtime_hours: trimDec(x.ot), description: x.description, notes: x.notes };
    return { cells: [sheetDate(x.d), x.name, x.sheet_label, x.trade ?? "", trimDec(x.md), trimDec(x.ot) === "0" ? "" : trimDec(x.ot), x.description, x.notes], hash: hashContent(data) };
  }
  const [x] = await db`select e.used_on::text as d, s.name, p.sheet_label, c.name as cat, e.payee, e.amount_incl, e.payment_method, e.receipt_url, e.notes,
    e.employee_id, e.project_id, e.category_id, e.classification from expenses e left join employees s on s.id = e.employee_id left join projects p on p.id = e.project_id join expense_categories c on c.id = e.category_id where e.id = ${id}`;
  const data = { used_on: x.d, employee_id: x.employee_id, project_id: x.project_id, category_id: x.category_id, classification: x.classification, payee: x.payee, amount_incl: Number(x.amount_incl), payment_method: x.payment_method, receipt_url: x.receipt_url, notes: x.notes };
  return { cells: [sheetDate(x.d), x.name ?? "", x.sheet_label ?? "", x.cat, x.payee, String(x.amount_incl), PAYMENT_METHOD_LABEL[x.payment_method], x.receipt_url, x.notes], hash: hashContent(data) };
}

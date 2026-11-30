// 現場シート → 本部データベースの同期エンジン
// ・行番号ではなくレコードIDで識別（並べ替え・途中挿入に強い）
// ・内容ハッシュで変更を判定（同じデータを重複登録しない）
// ・不正な行は隔離し、正常な行の同期は続ける
// ・承認済み／請求済み／締め済みのデータは自動で上書きせず、変更確認を作る
// ・シートから消えた行は削除せず「確認が必要」にする
// ・同時に複数の同期が走らないようにロックする
import crypto from "node:crypto";
import path from "node:path";
import { sql, type Tx } from "../server/db";
import { GoogleSheets, MockSheets, SheetsError, loadServiceAccount, type SheetsApi } from "./client";
import { REPORT_COLS, EXPENSE_COLS, SCHEDULE_COLS, MASTER_COLS, REPORT_ID_COL, EXPENSE_ID_COL, dataRange, q, colLetter } from "./layout";
import { parseReportRow, parseExpenseRow, hashContent, splitTax, type Masters, type RowError, type ReportData, type ExpenseData } from "./parse";

export interface Connection {
  id: string;
  spreadsheet_id: string;
  report_tab: string;
  expense_tab: string;
  schedule_tab: string;
  master_tab: string;
  start_date: string | Date;
  interval_minutes: number;
}

// ---------- 接続先 ----------
let mockOverride: SheetsApi | null = null;
/** テスト用：モックの差し替え */
export function setSheetsApiForTest(api: SheetsApi | null) { mockOverride = api; }

export function sheetsMode(): "google" | "mock" {
  return process.env.SHEETS_MODE === "mock" ? "mock" : "google";
}
export function sheetsFor(conn: Pick<Connection, "spreadsheet_id">): SheetsApi {
  if (mockOverride) return mockOverride;
  if (sheetsMode() === "mock") return MockSheets.fromFile(path.join(process.cwd(), "data", "mock-sheet.json"), initialMockTabs);
  const creds = loadServiceAccount();
  if (!creds) throw new SheetsError("Google の認証情報（サービスアカウント）が設定されていません。設定手順書の「Google Cloud の設定」を行い、環境変数 GOOGLE_SERVICE_ACCOUNT_JSON を設定してください。", "CONFIG");
  return new GoogleSheets(conn.spreadsheet_id, creds);
}

/** デモ用モックの初期状態（見出しのみ＋例の行） */
export function initialMockTabs(): Record<string, string[][]> {
  return {
    ホーム: [["ATF FIELD 現場管理（モック）"]],
    作業日報: [[...REPORT_COLS]],
    経費入力: [[...EXPENSE_COLS]],
    現場予定: [[...SCHEDULE_COLS]],
    月間実績: [["対象月"]],
    補助マスタ: [[...MASTER_COLS]],
  };
}

const dateStr = (d: string | Date) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const nowJst = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date()).replace("-", "/").replace("-", "/");

// ---------- 接続テスト ----------
export async function testConnection(conn: Connection): Promise<{ ok: boolean; message: string; title?: string; missingTabs?: string[] }> {
  try {
    const api = sheetsFor(conn);
    const meta = await api.meta();
    const need = [conn.report_tab, conn.expense_tab, conn.schedule_tab, conn.master_tab];
    const missing = need.filter((t) => !meta.tabs.includes(t));
    if (missing.length) return { ok: false, title: meta.title, missingTabs: missing, message: `スプレッドシート「${meta.title}」は開けましたが、タブ「${missing.join("」「")}」が見つかりません。Apps Script の setupATFField を実行したか、タブ名が変わっていないか確認してください。` };
    // 見出しの確認
    const [rh, eh] = await api.batchGet([`${q(conn.report_tab)}!A1:${colLetter(REPORT_COLS.length - 1)}1`, `${q(conn.expense_tab)}!A1:${colLetter(EXPENSE_COLS.length - 1)}1`]);
    const bad: string[] = [];
    if ((rh[0] ?? []).join("|") !== REPORT_COLS.join("|")) bad.push(conn.report_tab);
    if ((eh[0] ?? []).join("|") !== EXPENSE_COLS.join("|")) bad.push(conn.expense_tab);
    if (bad.length) return { ok: false, title: meta.title, message: `タブ「${bad.join("」「")}」の列の並びが想定と違います。列を移動・削除していないか確認し、Apps Script の setupATFField を再実行してください（データは消えません）。` };
    return { ok: true, title: meta.title, message: `接続できました：「${meta.title}」` };
  } catch (e) {
    return { ok: false, message: e instanceof SheetsError ? e.message : `接続できませんでした：${(e as Error).message}` };
  }
}

// ---------- マスタ ----------
export async function loadMasters(tx: Tx): Promise<Masters> {
  const emps = await tx`select id, name from employees`;
  const projs = await tx`select id, sheet_label from projects`;
  const trades = await tx`select id, name from trades`;
  const cats = await tx`select id, name, kind from expense_categories`;
  const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();
  return {
    employees: new Map(emps.map((r) => [norm(r.name), r.id])),
    projects: new Map(projs.map((r) => [norm(r.sheet_label), r.id])),
    trades: new Map(trades.map((r) => [norm(r.name), r.id])),
    categories: new Map(cats.map((r) => [norm(r.name), { id: r.id, kind: r.kind }])),
  };
}

// ---------- 同期本体 ----------
export interface SyncResult {
  status: "success" | "partial" | "failed" | "skipped";
  logId?: string;
  new: number;
  updated: number;
  unchanged: number;
  errors: number;
  conflicts: number;
  missing: number;
  idsAssigned: number;
  message: string;
}

type TabKind = "report" | "expense";

export async function runSync(connectionId: string, trigger: "auto" | "manual"): Promise<SyncResult> {
  const db = sql();
  const empty: SyncResult = { status: "skipped", new: 0, updated: 0, unchanged: 0, errors: 0, conflicts: 0, missing: 0, idsAssigned: 0, message: "" };
  const locked = await db<Connection[]>`update sheet_connections set sync_lock_until = now() + interval '4 minutes'
    where id = ${connectionId} and (sync_lock_until is null or sync_lock_until < now()) returning *`;
  if (!locked[0]) {
    await db`insert into sheet_sync_logs (connection_id, trigger, status, finished_at, message) values (${connectionId}, ${trigger}, 'skipped', now(), '別の同期処理が実行中のため、今回はスキップしました')`;
    return { ...empty, message: "別の同期処理が実行中です。しばらくしてからもう一度お試しください。" };
  }
  const conn = locked[0];
  const [log] = await db`insert into sheet_sync_logs (connection_id, trigger, status) values (${conn.id}, ${trigger}, 'running') returning id`;
  const r: SyncResult = { ...empty, status: "success", logId: log.id };
  let attempts = 1;
  try {
    const api = sheetsFor(conn);
    let values: string[][][] = [];
    // 通信エラーは最大3回まで再試行
    for (;; attempts++) {
      try {
        values = await api.batchGet([dataRange(conn.report_tab, REPORT_COLS), dataRange(conn.expense_tab, EXPENSE_COLS)]);
        break;
      } catch (e) {
        if (e instanceof SheetsError && e.retryable && attempts < 3) { await new Promise((res) => setTimeout(res, process.env.NODE_ENV === "test" ? 10 : 2000 * attempts)); continue; }
        throw e;
      }
    }
    // 前回のエラーは今回の結果で置き換える（エラー一覧＝今の状態）
    await db`update sheet_sync_errors set resolved = true where connection_id = ${conn.id} and not resolved`;
    const masters = await db.begin((tx) => loadMasters(tx));
    await processTab(api, conn, "report", values[0], masters, log.id, r);
    await processTab(api, conn, "expense", values[1], masters, log.id, r);
    r.status = r.errors || r.conflicts ? "partial" : "success";
    r.message = `新規 ${r.new}件・更新 ${r.updated}件・エラー ${r.errors}件・確認が必要 ${r.conflicts + r.missing}件`;
    await db`update sheet_connections set status = 'ok', last_error = null, last_sync_at = now(), next_sync_at = now() + make_interval(mins => interval_minutes) where id = ${conn.id}`;
  } catch (e) {
    r.status = "failed";
    r.message = e instanceof SheetsError ? e.message : `同期に失敗しました：${(e as Error).message}`;
    await db`update sheet_connections set status = 'error', last_error = ${r.message}, next_sync_at = now() + make_interval(mins => interval_minutes) where id = ${conn.id}`;
  } finally {
    await db`update sheet_sync_logs set status = ${r.status}, finished_at = now(), new_count = ${r.new}, updated_count = ${r.updated}, unchanged_count = ${r.unchanged},
      error_count = ${r.errors}, conflict_count = ${r.conflicts}, missing_count = ${r.missing}, attempts = ${attempts}, message = ${r.message} where id = ${log.id}`;
    await db`update sheet_connections set sync_lock_until = null where id = ${conn.id}`;
  }
  return r;
}

const userCols = (tab: TabKind) => (tab === "report" ? REPORT_ID_COL : EXPENSE_ID_COL);

async function processTab(api: SheetsApi, conn: Connection, tab: TabKind, rows: string[][], masters: Masters, logId: string, r: SyncResult) {
  const db = sql();
  const idCol = userCols(tab);
  const tabName = tab === "report" ? conn.report_tab : conn.expense_tab;
  const width = tab === "report" ? REPORT_COLS.length : EXPENSE_COLS.length;
  const start = dateStr(conn.start_date);
  const records = new Map((await db`select * from sheet_sync_records where connection_id = ${conn.id} and tab = ${tab}`).map((x) => [x.sheet_record_id as string, x]));
  const seen = new Set<string>();
  const noId: { rowNum: number; cells: string[] }[] = [];

  const recordError = async (rowNum: number, id: string | null, errs: RowError[], raw: string[]) => {
    r.errors++;
    for (const e of errs) {
      await db`insert into sheet_sync_errors (connection_id, log_id, tab, row_number, sheet_record_id, reason, fix, raw)
        values (${conn.id}, ${logId}, ${tabName}, ${rowNum}, ${id}, ${e.reason}, ${e.fix}, ${db.json(raw)})`;
    }
    if (id && records.has(id)) await db`update sheet_sync_records set state = 'error', last_seen_at = now(), last_row = ${rowNum} where id = ${records.get(id)!.id}`;
  };

  for (let i = 0; i < rows.length; i++) {
    const rowNum = i + 2;
    const cells = Array.from({ length: width }, (_, j) => rows[i][j] ?? "");
    const user = cells.slice(0, idCol);
    if (user.every((c) => !c.trim())) continue; // 空行
    const id = cells[idCol].trim();
    if (!id) { noId.push({ rowNum, cells }); continue; }
    if (seen.has(id)) {
      await recordError(rowNum, id, [{ reason: "レコードIDが他の行と重複しています（行をコピーして貼り付けた可能性があります）", fix: "コピーした行の「レコードID」欄を空にしてください。次の同期で新しいIDが付きます" }], cells);
      await openConflict(db, conn.id, tab === "report" ? "daily_report" : "expense", records.get(id)?.entity_id ?? null, id, "duplicate_id", null, { row: rowNum, cells });
      continue;
    }
    seen.add(id);
    await handleRow(conn, tab, id, rowNum, user, masters, records.get(id), start, r, recordError);
  }

  // レコードIDのない行：IDを付けてシートに書き戻し、確認できた行だけ取り込む
  if (noId.length) {
    const recheck = await api.batchGet(noId.map((x) => `${q(tabName)}!A${x.rowNum}:${colLetter(width - 1)}${x.rowNum}`));
    const writes: { range: string; values: string[][] }[] = [];
    const accepted: { id: string; rowNum: number; user: string[] }[] = [];
    noId.forEach((x, k) => {
      const now = Array.from({ length: width }, (_, j) => recheck[k]?.[0]?.[j] ?? "");
      if (now.slice(0, idCol).join("\u0001") !== x.cells.slice(0, idCol).join("\u0001") || now[idCol]) return; // 読み取り中に変わった行は次回
      const newId = crypto.randomUUID();
      const ts = nowJst();
      writes.push({ range: `${q(tabName)}!${colLetter(idCol)}${x.rowNum}:${colLetter(idCol + 2)}${x.rowNum}`, values: [[newId, x.cells[idCol + 1] || ts, ts]] });
      accepted.push({ id: newId, rowNum: x.rowNum, user: x.cells.slice(0, idCol) });
    });
    if (writes.length) {
      await api.batchUpdate(writes);
      r.idsAssigned += writes.length;
      for (const a of accepted) {
        seen.add(a.id);
        await handleRow(conn, tab, a.id, a.rowNum, a.user, masters, undefined, start, r, recordError);
      }
    }
  }

  // シートから消えた行：本部データは消さず、管理者の確認待ちにする
  for (const [rid, rec] of records) {
    if (seen.has(rid) || rec.state === "missing") continue;
    await db.begin(async (tx) => {
      await tx`update sheet_sync_records set state = 'missing' where id = ${rec.id}`;
      if (rec.entity_id) {
        const before = await entitySnapshot(tx, tab, rec.entity_id);
        await openConflict(tx, conn.id, tab === "report" ? "daily_report" : "expense", rec.entity_id, rid, "deleted", before, null);
      }
    });
    r.missing++;
  }
}

async function handleRow(conn: Connection, tab: TabKind, id: string, rowNum: number, user: string[], masters: Masters, rec: Record<string, unknown> | undefined, start: string, r: SyncResult, recordError: (rowNum: number, id: string | null, errs: RowError[], raw: string[]) => Promise<void>) {
  const db = sql();
  const parsed = tab === "report" ? parseReportRow(user, masters) : parseExpenseRow(user, masters);
  if (!parsed.data) return recordError(rowNum, id, parsed.errors, user);
  const date = tab === "report" ? (parsed.data as ReportData).work_date : (parsed.data as ExpenseData).used_on;
  if (date < start) { // 管理開始日より前のデータは取り込まない
    if (rec) await db`update sheet_sync_records set last_seen_at = now(), last_row = ${rowNum} where id = ${rec.id as string}`;
    return;
  }
  const hash = hashContent(parsed.data as unknown as Record<string, unknown>);
  try {
    await db.begin(async (tx) => {
      if (!rec || !rec.entity_id) {
        const entityId = tab === "report" ? await insertReport(tx, id, parsed.data as ReportData) : await insertExpense(tx, id, parsed.data as ExpenseData);
        await tx`insert into sheet_sync_records (connection_id, tab, sheet_record_id, entity_id, content_hash, last_row)
          values (${conn.id}, ${tab}, ${id}, ${entityId}, ${hash}, ${rowNum})
          on conflict (connection_id, tab, sheet_record_id) do update set entity_id = excluded.entity_id, content_hash = excluded.content_hash, state = 'active', last_seen_at = now(), last_row = excluded.last_row`;
        await tx`insert into audit_logs (action, entity, entity_id, after, reason) values ('SHEET_CREATE', ${tab}, ${entityId}, ${tx.json(parsed.data as never)}, ${"現場シートから取得"})`;
        r.new++;
        return;
      }
      const entityId = rec.entity_id as string;
      if (rec.content_hash === hash) {
        await tx`update sheet_sync_records set last_seen_at = now(), last_row = ${rowNum}, state = case when state in ('missing','error') then 'active' else state end where id = ${rec.id as string}`;
        r.unchanged++;
        return;
      }
      // 内容が変わった
      const lock = await lockReason(tx, tab, entityId, date);
      const before = await entitySnapshot(tx, tab, entityId);
      if (lock) {
        await openConflict(tx, conn.id, tab === "report" ? "daily_report" : "expense", entityId, id, lock === "approved" ? "approved_changed" : "locked_changed", before, { ...parsed.data, _hash: hash, _lock: lock });
        await tx`update sheet_sync_records set state = 'conflict', last_seen_at = now(), last_row = ${rowNum} where id = ${rec.id as string}`;
        r.conflicts++;
        return;
      }
      if (tab === "report") await updateReport(tx, entityId, parsed.data as ReportData);
      else await updateExpense(tx, entityId, parsed.data as ExpenseData);
      await tx`update sheet_sync_records set content_hash = ${hash}, state = 'active', last_seen_at = now(), last_row = ${rowNum} where id = ${rec.id as string}`;
      await tx`insert into audit_logs (action, entity, entity_id, before, after, reason) values ('SHEET_UPDATE', ${tab}, ${entityId}, ${tx.json(before as never)}, ${tx.json(parsed.data as never)}, ${"現場シートで修正"})`;
      r.updated++;
    });
  } catch (e) {
    const msg = (e as Error).message;
    await recordError(rowNum, id, [{ reason: /締め済み/.test(msg) ? msg : `取り込めませんでした：${msg}`, fix: /締め済み/.test(msg) ? "締め済みの月のデータです。修正が必要な場合は本部に連絡してください" : "内容を確認してください" }], user);
  }
}

async function insertReport(tx: Tx, sheetId: string, d: ReportData): Promise<string> {
  const [x] = await tx`insert into daily_reports (work_date, employee_id, project_id, trade_id, man_days, overtime_hours, description, notes, source, sheet_record_id)
    values (${d.work_date}, ${d.employee_id}, ${d.project_id}, ${d.trade_id}, ${d.man_days}, ${d.overtime_hours}, ${d.description}, ${d.notes}, 'sheet', ${sheetId}) returning id`;
  return x.id;
}
async function updateReport(tx: Tx, id: string, d: ReportData) {
  // 差し戻し中の日報が直されたら「未確認」に戻す
  await tx`update daily_reports set work_date = ${d.work_date}, employee_id = ${d.employee_id}, project_id = ${d.project_id}, trade_id = ${d.trade_id}, man_days = ${d.man_days},
    overtime_hours = ${d.overtime_hours}, description = ${d.description}, notes = ${d.notes}, status = case when status = 'returned' then 'pending' else status end where id = ${id}`;
}
async function insertExpense(tx: Tx, sheetId: string, d: ExpenseData): Promise<string> {
  const t = splitTax(d.amount_incl, 10);
  const [x] = await tx`insert into expenses (used_on, employee_id, project_id, category_id, classification, payee, amount_incl, tax_rate, amount_excl, tax_amount, payment_method, receipt_url, notes, source, sheet_record_id,
      payment_status, paid_on)
    values (${d.used_on}, ${d.employee_id}, ${d.project_id}, ${d.category_id}, ${d.classification}, ${d.payee}, ${d.amount_incl}, 10, ${t.excl}, ${t.tax}, ${d.payment_method}, ${d.receipt_url}, ${d.notes}, 'sheet', ${sheetId},
      ${d.payment_method === "staff_advance" ? "unpaid" : "paid"}, ${d.payment_method === "staff_advance" ? null : d.used_on}) returning id`;
  return x.id;
}
async function updateExpense(tx: Tx, id: string, d: ExpenseData) {
  const t = splitTax(d.amount_incl, 10);
  await tx`update expenses set used_on = ${d.used_on}, employee_id = ${d.employee_id}, project_id = ${d.project_id}, category_id = ${d.category_id}, classification = ${d.classification},
    payee = ${d.payee}, amount_incl = ${d.amount_incl}, amount_excl = ${t.excl}, tax_amount = ${t.tax}, payment_method = ${d.payment_method}, receipt_url = ${d.receipt_url}, notes = ${d.notes},
    payment_status = ${d.payment_method === "staff_advance" ? "unpaid" : "paid"}, paid_on = ${d.payment_method === "staff_advance" ? null : d.used_on} where id = ${id}`;
}

/** 自動上書きしてはいけない理由（承認済み・請求済み・精算済み・締め済み） */
export async function lockReason(tx: Tx, tab: TabKind, id: string, newDate?: string): Promise<string | null> {
  if (tab === "report") {
    const [x] = await tx`select d.status, d.work_date, app.is_closed(d.work_date) as closed, ${newDate ? tx`app.is_closed(${newDate}::date)` : tx`false`} as closed_new,
      exists (select 1 from invoice_source_links l where l.billed_daily_report_id = d.id) as billed from daily_reports d where d.id = ${id}`;
    if (!x) return null;
    if (x.closed || x.closed_new) return "closed";
    if (x.billed) return "billed";
    if (x.status === "approved") return "approved";
    return null;
  }
  const [x] = await tx`select e.approval_status, app.is_closed(e.used_on) as closed, ${newDate ? tx`app.is_closed(${newDate}::date)` : tx`false`} as closed_new,
    exists (select 1 from reimbursement_items i where i.active_expense_id = e.id) as reimbursed from expenses e where e.id = ${id}`;
  if (!x) return null;
  if (x.closed || x.closed_new) return "closed";
  if (x.reimbursed) return "reimbursed";
  if (x.approval_status === "approved") return "approved";
  return null;
}

export async function entitySnapshot(tx: Tx, tab: TabKind, id: string) {
  if (tab === "report") {
    const [x] = await tx`select work_date::text, employee_id, project_id, trade_id, man_days::text, overtime_hours::text, description, notes, status from daily_reports where id = ${id}`;
    return x ? { ...x, man_days: trimDec(x.man_days), overtime_hours: trimDec(x.overtime_hours) } : null;
  }
  const [x] = await tx`select used_on::text, employee_id, project_id, category_id, payee, amount_incl, payment_method, receipt_url, notes, approval_status from expenses where id = ${id}`;
  return x ?? null;
}
export const trimDec = (s: string) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);

export async function openConflict(tx: Tx | ReturnType<typeof sql>, connectionId: string, entity: "daily_report" | "expense", entityId: string | null, sheetId: string, kind: string, before: unknown, after: unknown) {
  await tx`insert into sync_conflicts (connection_id, entity, entity_id, sheet_record_id, kind, before, after)
    values (${connectionId}, ${entity}, ${entityId}, ${sheetId}, ${kind}, ${before === null ? null : tx.json(before as never)}, ${after === null ? null : tx.json(after as never)})
    on conflict (entity, coalesce(entity_id::text, sheet_record_id), kind) where status = 'open'
    do update set after = excluded.after, created_at = now()`;
}

/** 自動同期の対象（期限が来た接続）を実行する。Supabase Cron や内部スケジューラーから呼ぶ */
export async function runDueSyncs(): Promise<SyncResult[]> {
  const due = await sql()`select id from sheet_connections where auto_sync and (next_sync_at is null or next_sync_at <= now())`;
  const out: SyncResult[] = [];
  for (const c of due) out.push(await runSync(c.id, "auto"));
  return out;
}

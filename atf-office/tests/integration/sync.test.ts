// 現場シート同期のテスト（Google API の代わりにモックを使用。本物の接続テストは別途）
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { freshDb, seedBasics } from "./helpers";

const url = await freshDb("atf_test_sync");
const { sql } = await import("@/lib/server/db");
const sync = await import("@/lib/sheets/sync");
const push = await import("@/lib/sheets/push");
const { MockSheets } = await import("@/lib/sheets/client");
const { REPORT_COLS, EXPENSE_COLS, SCHEDULE_COLS, MASTER_COLS } = await import("@/lib/sheets/layout");

let db: postgres.Sql;
let connId = "";
let ids: Awaited<ReturnType<typeof seedBasics>>;
const mock = new MockSheets({ 作業日報: [[...REPORT_COLS]], 経費入力: [[...EXPENSE_COLS]], 現場予定: [[...SCHEDULE_COLS]], 補助マスタ: [[...MASTER_COLS]] });
const rep = () => mock.tabs["作業日報"];
const row = (date: string, name: string, site: string, md: string, ot = "", id = "") => [date, name, site, "配管", md, ot, "配管工事", "", id, "", ""];
const count = async (t: string) => Number((await db.unsafe(`select count(*)::int as c from ${t}`))[0].c);

beforeAll(async () => {
  db = postgres(url, { max: 1, onnotice: () => {} });
  ids = await seedBasics(db);
  const [c] = await db`insert into sheet_connections (spreadsheet_url, spreadsheet_id) values ('https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz123456/edit', 'abcdefghijklmnopqrstuvwxyz123456') returning id`;
  connId = c.id;
  sync.setSheetsApiForTest(mock);
});
afterAll(async () => { await db.end(); await sql().end(); });

describe("接続", () => {
  it("URLからスプレッドシートIDを取り出す", async () => {
    const { spreadsheetIdFromUrl } = await import("@/lib/sheets/layout");
    expect(spreadsheetIdFromUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0")).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789");
    expect(spreadsheetIdFromUrl("https://example.com/")).toBeNull();
  });
  it("接続テスト（タブと見出しの確認）", async () => {
    const r = await sync.testConnection((await db`select * from sheet_connections`)[0] as never);
    expect(r.ok).toBe(true);
  });
});

describe("日報の取り込み", () => {
  it("新規取得：IDのない行にはIDを付けて書き戻す。管理開始日より前は取り込まない", async () => {
    rep().push(row("2026/11/10", "山田 太郎", "松原現場", "1", "2", "r-1"));
    rep().push(row("2026/11/11", "佐藤 次郎", "松原現場", "0.5"));
    rep().push(row("2026/10/31", "山田 太郎", "松原現場", "1", "", "r-old"));
    const r = await sync.runSync(connId, "manual");
    expect(r.status).toBe("success");
    expect(r.new).toBe(2);
    expect(r.idsAssigned).toBe(1);
    expect(rep()[2][8]).toMatch(/^[0-9a-f-]{36}$/);
    expect(await count("daily_reports")).toBe(2);
  });
  it("同じデータは重複登録しない", async () => {
    const r = await sync.runSync(connId, "manual");
    expect(r.new).toBe(0);
    expect(r.unchanged).toBe(2);
    expect(await count("daily_reports")).toBe(2);
  });
  it("行の並び替え・途中への行追加に対応（行番号ではなくIDで識別）", async () => {
    const body = rep().slice(1);
    rep().splice(1, body.length, body[2], row("2026/11/12", "山田 太郎", "松原現場", "1.5", "", "r-mid"), body[1], body[0]);
    const r = await sync.runSync(connId, "manual");
    expect(r.new).toBe(1);
    expect(r.updated).toBe(0);
    expect(await count("daily_reports")).toBe(3);
  });
  it("修正の反映（未承認のデータ）", async () => {
    const i = rep().findIndex((x) => x[8] === "r-1");
    rep()[i][4] = "1.5";
    const r = await sync.runSync(connId, "manual");
    expect(r.updated).toBe(1);
    const [d] = await db`select man_days::text from daily_reports where sheet_record_id = 'r-1'`;
    expect(d.man_days).toBe("1.50");
  });
  it("不正なデータは隔離し、正常なデータの同期は続ける", async () => {
    rep().push(row("2026/11/13", "知らない人", "松原現場", "1", "", "r-bad"));
    rep().push(row("2026/13/40", "山田 太郎", "松原現場", "1", "", "r-bad2"));
    rep().push(row("2026/11/14", "山田 太郎", "松原現場", "9", "", "r-bad3"));
    rep().push(row("2026/11/15", "山田 太郎", "松原現場", "1", "", "r-ok"));
    const r = await sync.runSync(connId, "manual");
    expect(r.errors).toBe(3);
    expect(r.new).toBe(1);
    const errs = await db`select reason, fix, row_number from sheet_sync_errors where not resolved order by row_number`;
    expect(errs.map((e) => e.reason).join("|")).toMatch(/知らない人.*登録されていません/);
    expect(errs.every((e) => e.fix)).toBe(true);
  });
  it("内部IDの重複（行のコピー）を検出する", async () => {
    const orig = rep().find((x) => x[8] === "r-ok")!;
    rep().push([...orig.slice(0, 4), "2", ...orig.slice(5)]);
    const r = await sync.runSync(connId, "manual");
    expect(r.errors).toBeGreaterThanOrEqual(4);
    const [c] = await db`select count(*)::int as c from sync_conflicts where kind = 'duplicate_id' and status = 'open'`;
    expect(c.c).toBe(1);
    rep().pop();
  });
  it("承認済みデータが現場で変更されたら上書きせず通知する", async () => {
    await db`update daily_reports set status = 'approved', approved_at = now() where sheet_record_id = 'r-mid'`;
    const i = rep().findIndex((x) => x[8] === "r-mid");
    rep()[i][4] = "2";
    const r = await sync.runSync(connId, "manual");
    expect(r.conflicts).toBe(1);
    const [d] = await db`select man_days::text from daily_reports where sheet_record_id = 'r-mid'`;
    expect(d.man_days).toBe("1.50");
    const [c] = await db`select kind, before, after from sync_conflicts where kind = 'approved_changed' and status = 'open'`;
    expect(c.before.man_days).toBe("1.5");
    expect(c.after.man_days).toBe("2");
  });
  it("月締め済みのデータは自動で上書きしない", async () => {
    await db`insert into monthly_closings (month, status, closed_at) values ('2026-11-01', 'closed', now())`;
    const i = rep().findIndex((x) => x[8] === "r-ok");
    rep()[i][6] = "締め後の修正";
    const r = await sync.runSync(connId, "manual");
    expect(r.conflicts).toBeGreaterThanOrEqual(1);
    const [c] = await db`select count(*)::int as c from sync_conflicts where kind = 'locked_changed' and status = 'open' and sheet_record_id = 'r-ok'`;
    expect(c.c).toBe(1);
    await expect(db`update daily_reports set notes = 'x' where sheet_record_id = 'r-1'`).rejects.toThrow(/締め済み/);
    await db`update monthly_closings set status = 'open' where month = '2026-11-01'`;
  });
  it("シートから削除された行を検出する（本部データは削除しない）", async () => {
    const i = rep().findIndex((x) => x[8] === "r-1");
    rep().splice(i, 1);
    const r = await sync.runSync(connId, "manual");
    expect(r.missing).toBe(1);
    expect((await db`select count(*)::int as c from daily_reports where sheet_record_id = 'r-1'`)[0].c).toBe(1);
    const [c] = await db`select count(*)::int as c from sync_conflicts where kind = 'deleted' and status = 'open'`;
    expect(c.c).toBe(1);
    const r2 = await sync.runSync(connId, "manual");
    expect(r2.missing).toBe(0); // 2回目は重複して通知しない
  });
  it("通信エラーは自動で再試行する", async () => {
    mock.failNext = 2;
    const r = await sync.runSync(connId, "manual");
    expect(r.status).not.toBe("failed");
    const [l] = await db`select attempts from sheet_sync_logs where id = ${r.logId!}`;
    expect(l.attempts).toBe(3);
    mock.failNext = 5;
    const f = await sync.runSync(connId, "manual");
    expect(f.status).toBe("failed");
    expect(f.message).toMatch(/通信エラー/);
    mock.failNext = 0;
    expect((await sync.runSync(connId, "manual")).status).not.toBe("failed");
  });
  it("同時に複数の同期処理を実行しない", async () => {
    const [a, b] = await Promise.all([sync.runSync(connId, "manual"), sync.runSync(connId, "manual")]);
    expect([a.status, b.status]).toContain("skipped");
  });
});

describe("経費の取り込み", () => {
  it("新規取得・税抜計算・立替は未精算", async () => {
    mock.tabs["経費入力"].push(["2026/11/10", "山田 太郎", "松原現場", "材料費", "ホームセンター", "11,000", "スタッフ立替", "", "", "e-1", "", ""]);
    mock.tabs["経費入力"].push(["2026/11/11", "佐藤 次郎", "", "燃料費", "GS", "5500", "会社カード", "", "", "e-2", "", ""]);
    mock.tabs["経費入力"].push(["2026/11/11", "佐藤 次郎", "", "材料費", "X", "100", "会社現金", "", "", "e-3", "", ""]);
    const r = await sync.runSync(connId, "manual");
    expect(r.new).toBe(2);
    const [e1] = await db`select amount_excl, tax_amount, payment_status, classification from expenses where sheet_record_id = 'e-1'`;
    expect([Number(e1.amount_excl), Number(e1.tax_amount), e1.payment_status, e1.classification]).toEqual([10000, 1000, "unpaid", "project_cost"]);
    const errs = await db`select reason from sheet_sync_errors where not resolved and tab = '経費入力'`;
    expect(errs[0].reason).toMatch(/現場名が必要/);
  });
});

describe("本部から現場シートへの反映", () => {
  it("スタッフ一覧・現場一覧（補助マスタ）を更新。給与や単価は書かない", async () => {
    await db`insert into employees (name, employment_type) values ('新人 一郎', 'daily')`;
    await db`update employees set status = 'inactive' where name = '田中 外注'`;
    const r = await push.pushMasters(connId);
    expect(r.staff).toBe(4);
    const m = mock.tabs["補助マスタ"];
    const staff = m.slice(1).map((x) => x[0]).filter(Boolean);
    expect(staff).toContain("新人 一郎");
    expect(staff).not.toContain("田中 外注");
    expect(m.slice(1).map((x) => x[1]).filter(Boolean)).toEqual(["摂津現場", "松原現場"]);
    expect(JSON.stringify(mock.tabs)).not.toMatch(/18000|2500/);
  });
  it("現場予定を更新", async () => {
    await db`insert into work_schedules (work_date, project_id, meet_time, staff_names, description) values ('2026-12-01', ${ids.p1}, '8:00', '山田 太郎、佐藤 次郎', '配管')`;
    expect(await push.pushSchedules(connId)).toBe(1);
    expect(mock.tabs["現場予定"][1].slice(0, 3)).toEqual(["2026/12/01", "松原現場", "8:00"]);
  });
  it("本部での修正をIDの行へ反映し、次の同期で二重に処理しない。現場側も変わっていたら競合にする", async () => {
    const [d] = await db`select id from daily_reports where sheet_record_id = 'r-ok'`;
    await db`update daily_reports set description = '本部で修正' where id = ${d.id}`;
    const ok = await push.pushEntity(connId, "report", d.id);
    expect(ok.ok).toBe(true);
    expect(rep().find((x) => x[8] === "r-ok")![6]).toBe("本部で修正");
    const r = await sync.runSync(connId, "manual");
    expect(r.updated).toBe(0);
    // 競合：現場でも変更
    rep().find((x) => x[8] === "r-ok")![7] = "現場で備考";
    await db`update daily_reports set description = '本部でもう一度' where id = ${d.id}`;
    const ng = await push.pushEntity(connId, "report", d.id);
    expect(ng.ok).toBe(false);
    expect(rep().find((x) => x[8] === "r-ok")![6]).toBe("本部で修正");
  });
});

// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../interval-logic.js", import.meta.url), "utf8"), ctx);
const IL = ctx.IntervalLogic;
const plain = (v) => JSON.parse(JSON.stringify(v));
const P = (key, ...dates) => ({ key, name: key, phone: "", visits: dates.map((date) => ({ date, staffId: 1, store: 1 })) });

test("目安の間隔＝月の日数÷平均通院回数", () => {
  assert.equal(IL.thresholdDays(31, 4.1), 8);
  assert.equal(IL.thresholdDays(30, 2), 15);
  assert.equal(IL.thresholdDays(30, 0), null);
  assert.equal(IL.thresholdDays(30, null), null);
  assert.equal(IL.daysInMonth("2026-11"), 30);
  assert.equal(IL.daysInMonth("2028-02"), 29);
});

test("間隔の分布：戻った間隔と、いま空いている方（次の予約なし）", () => {
  const byKey = { A: P("A", "2026-11-01", "2026-11-03", "2026-11-10"), B: P("B", "2026-11-01", "2026-11-20"), C: P("C", "2026-12-01") };
  const h = IL.gapHistogram(byKey, { from: "2026-11-01", to: "2026-11-30", today: "2026-12-11", next: { C: "2026-12-15" } });
  const row = (id) => h.rows.find((r) => r.id === id);
  assert.equal(h.total, 3);                // 2日・7日・19日
  assert.deepEqual(plain([row("1-3").back, row("4-7").back, row("15-21").back]), [1, 1, 1]);
  assert.equal(row("15-21").open, 1);      // B：最後 11/20 → 12/11 で21日
  assert.equal(row("31-60").open, 1);      // A：最後 11/10 → 31日。C は次の予約があるので数えない
  assert.equal(h.median, 7);
  assert.equal(Math.round(h.atLeast(7) * 3), 2); // 7日・19日の2回／3回
});

test("対象者：目安の日数以上・上限以下・次の予約なし。本人の平均間隔も出す", () => {
  const byKey = { A: P("A", "2026-11-01", "2026-11-05", "2026-11-09"), B: P("B", "2026-12-08"), C: P("C", "2026-11-20"), D: P("D", "2026-09-01") };
  const t = IL.targets(byKey, { today: "2026-12-11", threshold: 8, maxDays: 60, next: { C: "2026-12-20" } });
  assert.deepEqual(plain(t.map((r) => r.name)), ["A"]); // B は3日、C は予約あり、D は100日で上限超え
  assert.equal(t[0].days, 32);
  assert.equal(t[0].ownGap, 4);
  assert.equal(t[0].ownRatio, 8);
  assert.equal(t[0].churned, true);
});

test("患者様ごと・月ごとの来院回数と、月ごとの回数の分布", () => {
  const byKey = { A: P("A", "2026-11-01", "2026-11-05", "2026-11-09", "2026-12-01"), B: P("B", "2026-12-02", "2026-12-03"), C: P("C", "2026-09-01") };
  const { rows, dist } = IL.monthlyCounts(byKey, ["2026-11", "2026-12"]);
  const a = rows.find((r) => r.key === "A");
  assert.deepEqual(plain(a.counts), { "2026-11": 3, "2026-12": 1 });
  assert.equal(a.total, 4); assert.equal(a.avg, 2); assert.equal(a.activeMonths, 2);
  assert.equal(rows.some((r) => r.key === "C"), false); // 期間に来院なし
  assert.deepEqual(plain([dist["2026-12"].people, dist["2026-12"].visits, dist["2026-12"].b1, dist["2026-12"].b2]), [2, 3, 1, 1]);
  assert.equal(dist["2026-11"].b3, 1);
  assert.equal(dist["2026-12"].avg, 1.5);
});

test("月の回数の分布は 1〜8回、8回以上はまとめる", () => {
  const days = (n) => [...Array(n)].map((_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  const byKey = { A: P("A", ...days(7)), B: P("B", ...days(8)), C: P("C", ...days(12)) };
  const d = IL.monthlyCounts(byKey, ["2026-12"]).dist["2026-12"];
  assert.deepEqual(plain([d.b7, d.b8, d.b5, d.top]), [1, 2, 0, 8]);
});

test("予約なしリスト：来院があって次の予約が無い方、最後の来院からの日数で分ける", () => {
  const byKey = { A: P("A", "2026-12-01", "2026-12-20"), B: P("B", "2026-12-27"), C: P("C", "2026-06-01"), D: P("D", "2026-12-10") };
  const bookings = [{ patient_name: "A", date: "2026-12-20", time: "10:00", menu: "手技療法", phone: "0901" }, { patient_name: "B", date: "2026-12-27", menu: "美容鍼" }];
  const rows = IL.noBookingList(byKey, { today: "2026-12-28", next: { D: "2027-01-05" }, bookings });
  assert.deepEqual(plain(rows.map((r) => [r.key, r.days, r.band, r.visits])), [["B", 1, "d0", 1], ["A", 8, "d8", 2], ["C", 210, "d181", 1]]);
  assert.equal(rows[1].menu, "手技療法");
  assert.equal(rows[1].phone, "0901");
});

test("予約なしリスト：今日の予約でまだお会計前の方は出さない。今日来て次の予約が無い方は出す", () => {
  const byKey = { E: P("E", "2026-12-01"), F: P("F", "2026-12-01", "2026-12-28") };
  const bookings = [{ patient_name: "E", date: "2026-12-28" }, { patient_name: "F", date: "2026-12-28" }];
  const rows = IL.noBookingList(byKey, { today: "2026-12-28", next: {}, bookings });
  assert.deepEqual(plain(rows.map((r) => [r.key, r.days])), [["F", 0]]);
});

// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../stats-kpi-logic.js", import.meta.url), "utf8"), ctx);
const K = ctx.StatsKpi;

const bookings = [
  { id: 1, patient_name: "山田 太郎", date: "2026-11-05" },
  { id: 2, patient_name: "山田 太郎", date: "2026-12-03" },
  { id: 3, patient_name: "佐藤 花子", date: "2026-12-04" },
  { id: 4, patient_name: "佐藤 花子", date: "2026-12-10", cancelled: true },
];
const payments = [
  { id: 1, booking_id: 1, payment_date: "2026-11-05", total_amount: 1000, insurance_amount: 1000, insurance_type: "手技療法" },
  { id: 2, booking_id: 2, payment_date: "2026-12-03", total_amount: 1600, insurance_amount: 1600, insurance_type: "手技療法＋鍼灸併用" },
  { id: 3, booking_id: 3, payment_date: "2026-12-04", total_amount: 5000, insurance_amount: 0, jifee_amount: 5000 },
  { id: 4, booking_id: 3, payment_date: "2026-12-06", total_amount: -1000, insurance_amount: 0, is_refund: true },
];

test("カードの数字：単価・人数・カルテ数（柔整・鍼灸）", () => {
  const v = K.tileKpis({ bookings, payments, start: "2026-12-01", end: "2026-12-31" });
  assert.equal(v.totalSales, 5600);
  assert.equal(v.paidBk, 2);
  assert.equal(v.allUnit, 2800);
  assert.equal(v.windowUnit, 800);
  assert.equal(v.totalUnique, 2);
  assert.equal(v.newCount, 1); // 佐藤さんは12月が初めて
  assert.equal(v.newUnit, 4000); // 5000 − 返金1000
  assert.equal(v.confirmedBk, 2);
  assert.equal(v.juKarte, 1);
  assert.equal(v.acuKarte, 1);
  assert.equal(v.avgVisits, 1);
  const fx = K.TILES.find((t) => t.key === "allUnit").fx(v);
  assert.match(fx, /売上 ¥5,600 ÷ 会計件数 2件/);
});

test("先月の同じ期間", () => {
  assert.deepEqual({ ...K.prevRange("2026-12-01", "2026-12-31") }, { start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual({ ...K.prevRange("2026-03-01", "2026-03-15") }, { start: "2026-02-01", end: "2026-02-15" });
  assert.deepEqual({ ...K.prevRange("2026-03-31", "2026-03-31") }, { start: "2026-02-28", end: "2026-02-28" });
  const p = K.tileKpis({ bookings, payments, start: "2026-11-01", end: "2026-11-30" });
  assert.equal(p.totalUnique, 1);
  assert.equal(p.juKarte, 1);
});

test("離反のカード：離反数・離反率（前の期間に来院した実人数で割る）", () => {
  const byKey = {
    A: { key: "A", visits: [{ date: "2026-11-02" }] }, // 12/2 に離反
    B: { key: "B", visits: [{ date: "2026-11-10" }, { date: "2026-12-01" }] },
    C: { key: "C", visits: [{ date: "2026-10-20" }] }, // 11/20 に離反（前の期間の離反）
  };
  const events = [
    { key: "A", churnDate: "2026-12-02", back: null },
    { key: "C", churnDate: "2026-11-20", back: null },
  ];
  const c = K.churnKpis({ byKey, events, start: "2026-12-01", end: "2026-12-31" });
  assert.equal(c.churn, 1);
  assert.equal(c.churnBase, 2); // 11月に来院した A・B
  assert.equal(c.churnRate, 0.5);
  assert.equal(K.fmtTile("pct", c.churnRate), "50.0%");
  assert.ok(K.TILES.some((t) => t.key === "churnRate"));
});

test("人の一覧：総人数・新規・再訪・柔整/鍼灸カルテ", () => {
  const v = K.tileKpis({ bookings, payments, start: "2026-12-01", end: "2026-12-31" });
  assert.deepEqual([...v.lists.newCount.map((x) => x.name)], ["佐藤 花子"]);
  assert.deepEqual([...v.lists.revisitCount.map((x) => x.name)], ["山田 太郎"]);
  assert.deepEqual([...v.lists.acuKarte.map((x) => x.name)], ["山田 太郎"]);
  assert.equal(v.lists.totalUnique.length, v.totalUnique);
  const y = v.lists.juKarte.find((x) => x.name === "山田 太郎");
  assert.equal(y.visits, 1);
  assert.equal(y.last, "2026-12-03");
});

test("先月との差の人：今月だけ・先月だけ", () => {
  const d = K.diffPeople([{ name: "山田 太郎" }, { name: "佐藤 花子" }], [{ name: "山田太郎" }, { name: "鈴木 一郎" }]);
  assert.deepEqual([...d.added.map((x) => x.name)], ["佐藤 花子"]);
  assert.deepEqual([...d.removed.map((x) => x.name)], ["鈴木 一郎"]);
});

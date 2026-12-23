// 院の対応人数（目標＝カルテ枚数×6回）・巻き爪の上乗せ（院の予算）・業績賞与込みの人件費の枠（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { clinicVisits, clinicVisitsStatus, CLINIC_VISITS_ID, KARTE_FREQUENCY } from "../lib/clinic-visits.js";
import { withClinicVisitsItems, withClinicVisits, itemsFor, withAddedDefaults, DEFAULT_ITEMS, DEFAULT_DIST, scoreMonth } from "../lib/evaluation.js";
import { clinicBudgetAdds, withBudgetAdds } from "../lib/labor-budget.js";
import { laborCapRateFor, LABOR_CAP_RATE } from "../lib/incentive-calc.js";

const person = (name, clinics, counts, extra = {}) => ({ key: name, name, clinics, monthlySales: Object.entries(counts).map(([m, count]) => ({ month: Number(m), total: count * 5000, count })), ...extra });
const model = { fiscalYear: 2026, people: [
  person("A", ["茨木"], { 1: 200, 2: 180 }),
  person("B", ["茨木"], { 1: 150 }),
  person("C", ["津田"], { 1: 300 }),
  // 10月に茨木へ異動した人：異動後の月だけ茨木に数える
  person("D", ["津田"], { 1: 100 }, { clinicHistory: [{ from: null, clinics: ["津田"] }, { from: "2026-10", clinics: ["茨木"] }] }),
] };

test("院の対応人数 ＝ その月にその院にいた人の延べ対応人数の合計（異動は月ごと）", () => {
  assert.equal(clinicVisits(model, "茨木", "2027-01"), 200 + 150 + 100);
  assert.equal(clinicVisits(model, "津田", "2027-01"), 300);
  assert.equal(clinicVisits(model, "茨木", "2027-02"), 180);
  assert.equal(clinicVisits(model, "交野", "2027-01"), null, "誰も人数が無ければ null（0人ではない）");
  assert.equal(clinicVisits(model, "茨木", "2025-01"), null, "売上シートに無い年度は null");
});

test("目標 ＝ カルテ枚数 × 6回。カルテ枚数が未入力なら目標なし（未入力の扱い）", () => {
  const k = { 茨木: 80, 津田: 60 };
  const s = clinicVisitsStatus({ model, clinics: ["茨木"], monthKey: "2027-01", karteOf: (c) => k[c] ?? null });
  assert.equal(KARTE_FREQUENCY, 6);
  assert.deepEqual([s.karte, s.target, s.visits], [80, 480, 450]);
  assert.equal(Math.round(s.rate * 1000) / 1000, 0.938);
  const both = clinicVisitsStatus({ model, clinics: ["茨木", "津田"], monthKey: "2027-01", karteOf: (c) => k[c] ?? null });
  assert.deepEqual([both.karte, both.target, both.visits], [140, 840, 750], "兼務は院を合計");
  const none = clinicVisitsStatus({ model, clinics: ["茨木", "交野"], monthKey: "2027-01", karteOf: (c) => k[c] ?? null });
  assert.equal(none.target, null, "1院でもカルテ枚数が未入力なら目標を出さない");
});

test("G1〜G4 に「院の対応人数」が入り、院長の「院の平均通院回数」を置き換える。2027年1月より前は変えない", () => {
  const items = withAddedDefaults(DEFAULT_ITEMS);
  const after = withClinicVisitsItems(items, "2027-01");
  for (const g of ["G1", "G2", "G3", "G4"]) assert.ok(after[g].some((it) => it.id === CLINIC_VISITS_ID), g);
  assert.ok(!after.G4.some((it) => it.id === "avg_visits"));
  assert.ok(!(after.G5 || []).some((it) => it.id === CLINIC_VISITS_ID), "BM には入れない");
  assert.equal(withClinicVisitsItems(items, "2026-12"), items);
  // 配点は数値の項目で等分。数値の合計は変わらない
  const sum = (l) => l.filter((it) => it.kind === "数値").reduce((a, it) => a + it.points, 0);
  assert.equal(Math.round(sum(itemsFor(after, "G2", [], DEFAULT_DIST))), Math.round(sum(itemsFor(items, "G2", [], DEFAULT_DIST))));
});

test("月ごとの目標を入れて採点：実績÷目標（100%で満点）。目標なしは未入力", () => {
  const list = itemsFor(withClinicVisitsItems(withAddedDefaults(DEFAULT_ITEMS), "2027-01"), "G1", [], DEFAULT_DIST);
  const status = { karte: 80, frequency: 6, target: 480, visits: 450 };
  const its = withClinicVisits(list, status);
  const it = its.find((x) => x.id === CLINIC_VISITS_ID);
  assert.equal(it.target, 480);
  assert.match(it.note, /カルテ80枚 × 6回 → 目標480人/);
  const line = scoreMonth(its, { [CLINIC_VISITS_ID]: 450 }, {}).lines.find((l) => l.id === CLINIC_VISITS_ID);
  assert.ok(Math.abs(line.points - it.points * 450 / 480) < 0.06, `${line.points}`); // 点数は0.1点で丸める
  const noKarte = withClinicVisits(list, { karte: null, frequency: 6, target: null, visits: 450 }).find((x) => x.id === CLINIC_VISITS_ID);
  assert.equal(noKarte.target, null);
  assert.equal(scoreMonth([noKarte], { [CLINIC_VISITS_ID]: 450 }, {}).lines[0].points, null);
});

test("巻き爪の上乗せは所属院の予算に足す（1人30〜50万。台帳に予算が無い院には足さない）", () => {
  const stores = [{ id: 1, name: "枚方本院" }, { id: 2, name: "茨木院" }, { id: 3, name: "交野院" }];
  const adds = clinicBudgetAdds([
    { productivity_add: 300000, store_id: 1 }, { productivity_add: 300000, store_id: 1 },
    { productivity_add: 500000, store_id: 2 }, { productivity_add: 400000, store_id: 3, active: false }, { productivity_add: null, store_id: 2 },
  ], stores);
  assert.deepEqual(adds, { 枚方: 600000, 茨木: 500000 });
  assert.deepEqual(withBudgetAdds({ 枚方: 3000000, 茨木: 4000000 }, { ...adds, 大和田: 300000 }), { 枚方: 3600000, 茨木: 4500000 });
  assert.equal(withBudgetAdds(null, adds), null);
});

test("業績賞与の枠：店舗数の目安の上限（10店舗まで45%、11店舗から50%・社保込み）。店舗数が分からなければ従来の42%", () => {
  assert.equal(laborCapRateFor(7), 0.45);
  assert.equal(laborCapRateFor(10), 0.45);
  assert.equal(laborCapRateFor(11), 0.5);
  assert.equal(laborCapRateFor(0), LABOR_CAP_RATE);
  assert.equal(laborCapRateFor(null), LABOR_CAP_RATE);
});

// 院の予算（院の人件費×1.15×3）と、個人売上を貢献度（参考）にする変更（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { clinicLaborBudgets } from "../lib/labor-budget.js";
import { withContribution, itemsFor, withAddedDefaults, DEFAULT_ITEMS, DEFAULT_DIST, autoValues, scoreMonth } from "../lib/evaluation.js";
import { buildModel } from "../lib/incentive-calc.js";
const E = globalThis.EHMS;

test("院の予算 ＝ 院の人件費 ×（1＋社保15%）× 3。人件費が未入力・0なら算出不可（null）", () => {
  const b = E.laborBudget({ labor: 1000000 });
  assert.equal(b.value, 3450000);
  assert.equal(b.inputs["社保分"], 0.15);
  assert.equal(b.inputs["倍率"], 3);
  assert.ok(b.formula && b.version);
  assert.equal(E.laborBudget({ labor: null }).value, null);
  assert.equal(E.laborBudget({ labor: 0 }).value, null);
  assert.equal(E.laborBudget({ labor: 1000000, socialRate: 0.2, multiple: 2.5 }).value, 3000000);
});

test("人件費台帳を院ごとに合計して予算にする（院の名前はそろえる・所属院が空の人は入れない）", () => {
  const doc = { people: [
    { name: "a", clinic: "本院", avg: 300000 }, { name: "b", clinic: "枚方本院", avg: 200000 },
    { name: "c", clinic: "茨木院", avg: 250000 }, { name: "d", clinic: "", avg: 400000 }, { name: "e", clinic: "茨木院", avg: null },
  ] };
  const r = clinicLaborBudgets(doc);
  assert.deepEqual(r.labor, { 枚方: 500000, 茨木: 250000 });
  assert.equal(r.budgets["枚方"], 1725000);
  assert.equal(r.budgets["茨木"], 862500);
  assert.deepEqual(clinicLaborBudgets(null).budgets, {});
});

const items = withAddedDefaults(DEFAULT_ITEMS);
test("個人売上は点数から外し、その配点を自院の売上予算達成率へ移す（満点は変わらない）", () => {
  for (const g of ["G1", "G2", "G3", "G4", "S1"]) {
    const before = itemsFor(items, g, [], DEFAULT_DIST);
    const after = withContribution(before);
    const ps = before.find((x) => x.id === "personal_sales");
    assert.ok(ps, `${g} には元々個人売上がある`);
    assert.ok(!after.some((x) => x.id === "personal_sales"), `${g} から個人売上が外れる`);
    const cb = after.find((x) => x.auto === "clinic_budget");
    const cbBefore = before.find((x) => x.auto === "clinic_budget");
    assert.ok(Math.abs(cb.points - ((cbBefore ? cbBefore.points : 0) + ps.points)) < 1e-9, `${g} の配点が移る`);
    const sum = (l) => l.reduce((a, x) => a + x.points, 0);
    assert.ok(Math.abs(sum(after) - sum(before)) < 1e-9, `${g} の満点は同じ`);
    assert.match(cb.note, /人件費 ×1\.15/);
  }
  // 個人売上が無いクラス（BM など）はそのまま
  const g5 = itemsFor(items, "G5", [], DEFAULT_DIST);
  assert.deepEqual(withContribution(g5), g5);
});

test("自院の売上予算達成率は院の予算（人件費×1.15×3）で計算し、貢献度（自院売上に占める割合）を出す", () => {
  const clinicRows = [[], ["拠点", "項目", "7月", "8月"], ["A院", "予算", 1000000, 1000000], ["", "実績", 1200000, 900000]];
  const personalRows = [["", "保険請求金額"], ["", "名前", "項目", "7月", "8月"], ["", "山田 太郎", "予算"], ["", "", "実績", 300000, 300000], ["", "", "人数", 50, 50], ["", "", "請求金額", 0, 0], ["", "", "合計", 300000, 300000]];
  const evaluationRows = [["所属院", "氏名", "等級", "役職"], ["A院", "山田 太郎", "G2", "一般スタッフ"]];
  const model = buildModel({ clinicRows, personalRows, bmFormulaRows: [], policyRows: [], payrollRows: [], evaluationRows }, new Date("2026-10-01"));
  const person = model.people.find((p) => p.name === "山田 太郎");
  assert.equal(autoValues(model, person, "2026-07").clinic_budget, 120);            // 台帳の予算（100万）
  const auto = autoValues(model, person, "2026-07", null, { A: 1500000 });          // 院の予算 150万
  assert.equal(auto.clinic_budget, 80);
  assert.equal(auto.personal_share, 25);                                              // 30万 ÷ 120万
  // G2 の評価：個人売上の点数は入らず、自院の売上予算達成率で採点される
  const its = withContribution(itemsFor(items, "G2", [], DEFAULT_DIST));
  const r = scoreMonth(its, { clinic_budget: auto.clinic_budget }, {});
  assert.ok(r.lines.find((l) => l.id === "clinic_budget").points > 0);
  assert.ok(!r.lines.some((l) => l.id === "personal_sales"));
});

// 上期の試算（自動で入る数字だけで、月次評価の「数値」を試しに計算する）。架空のデータ
import test from "node:test";
import assert from "node:assert/strict";
import { trialMonth, trialHalf, trialSummary } from "../lib/trial.js";
import { DEFAULT_ITEMS, DEFAULT_DIST, withAddedDefaults, itemsFor } from "../lib/evaluation.js";

const g4 = itemsFor(withAddedDefaults(DEFAULT_ITEMS), "G4", [], DEFAULT_DIST);

test("1人・1か月：自動の数値項目だけで達成率（月次評価と同じ計算）。手入力の項目は外して一覧に出す", () => {
  const m = trialMonth(g4, { personal_sales: 600000, clinic_budget: 100, clinic_labor: 47, new_count: 10, new_close: 70, new_sales: 200000, clinic_new_continue: 75, clinic_patient_care: 85 });
  const r = (id) => m.items.find((x) => x.id === id);
  assert.equal(r("personal_sales").ach, 0.5);      // 60万÷120万
  assert.equal(r("clinic_labor").ach, 0.5);        // 42%以下が目標 → 47%は 1−(47−42)/10
  assert.equal(r("clinic_budget").ach, 1);
  assert.equal(r("avg_visits").auto, false);       // 院の平均通院回数は手入力
  assert.ok(m.manualItems.includes("院の平均通院回数（6回への指導）"));
  assert.ok(m.autoRate > 0.5 && m.autoRate < 1);
  // 配点で重みづけした平均（G4の数値はすべて同じ配点）
  const got = m.items.filter((x) => x.ach !== null);
  assert.ok(Math.abs(m.autoRate - got.reduce((a, x) => a + x.ach, 0) / got.length) < 1e-9);
});

test("数字がまだ無い自動の項目は、達成率に入れず「まだ無い」に出す", () => {
  const m = trialMonth(g4, { clinic_budget: 90 });
  assert.equal(m.autoCount, 1);
  assert.equal(m.autoRate, 0.9);
  assert.ok(m.missingAuto.includes("個人売上"));
  assert.equal(trialMonth(g4, {}).autoRate, null);
});

test("半期の平均はデータのある月だけ。クラスのまとめは平均達成率・届いた割合・目安", () => {
  assert.equal(trialHalf([{ autoRate: 0.8 }, { autoRate: null }, { autoRate: 1 }]), 0.9);
  const mk = (name, ach) => ({ name, grade: "G2", halfRate: ach, months: [{ items: [{ id: "x", label: "X", auto: true, ach }, { id: "m", label: "手", auto: false, ach: null }] }] });
  const sum = trialSummary([mk("a", 1), mk("b", 1), mk("c", 1), mk("d", 1), mk("e", 0.5)]);
  const g = sum.find((x) => x.grade === "G2");
  assert.equal(g.people, 5);
  const x = g.items.find((i) => i.id === "x");
  assert.equal(x.share, 0.8);
  assert.equal(x.hint, "低め？");
  assert.ok(Math.abs(x.avg - 0.9) < 1e-9);
  const hard = trialSummary([mk("a", 0.3), mk("b", 0.4), mk("c", 1), mk("d", 0.2), mk("e", 0.5), mk("f", 0.5)]).find((y) => y.grade === "G2").items.find((i) => i.id === "x");
  assert.equal(hard.hint, "高め？");
  assert.equal(g.items.find((i) => i.id === "m").n, 0);
});

test("対応人数・平均単価は評価項目に無くても参考の値として出す（点数には入れない）。まとめに平均の実績", () => {
  const m = trialMonth(g4, { personal_sales: 1200000, personal_visits: 300, personal_avg: 4000, clinic_budget: 100 });
  const ref = (id) => m.refs.find((x) => x.id === id);
  assert.equal(ref("ref_personal_visits").value, 300);
  assert.equal(ref("ref_personal_avg").value, 4000);
  assert.equal(ref("ref_personal_sales"), undefined); // 個人売上は評価項目にあるので参考には出さない
  const before = trialMonth(g4, { personal_sales: 1200000, clinic_budget: 100 });
  assert.equal(m.autoRate, before.autoRate);          // 参考の値は達成率を変えない
  const m2 = trialMonth(g4, { personal_sales: 600000, personal_visits: 200 });
  const [g] = trialSummary([{ grade: "G4", halfRate: null, months: [m, m2] }]);
  const visits = g.items.find((x) => x.id === "ref_personal_visits");
  assert.equal(visits.ref, true);
  assert.equal(visits.avgValue, 250);
  assert.equal(g.items.find((x) => x.id === "personal_sales").avgValue, 900000);
  assert.equal(g.items[g.items.length - 1].ref, true); // 参考は最後
});

test("buildTrial：架空の院・個人データで、上期の月ごとの自動の達成率が出る", async () => {
  const { buildTrial } = await import("../api/evaluation.js");
  const { buildModel } = await import("../lib/incentive-calc.js");
  const E = await import("../lib/evaluation.js");
  const T = await import("../lib/career-track.js");
  const clinicRows = [[], ["拠点", "項目", "7月", "8月", "9月", "10月", "11月", "12月"], ["A院", "予算", 1e6, 1e6, 1e6, 1e6, 1e6, 1e6], ["", "実績", 1200000, 900000, 1100000]];
  const personalRows = [["", "保険請求金額"], ["", "名前", "項目", "7月", "8月", "9月"], ["", "山田 太郎", "予算"], ["", "", "実績", 900000, 1000000, 1100000], ["", "", "人数", 100, 110, 120], ["", "", "請求金額", 200000, 200000, 200000], ["", "", "合計", 1100000, 1200000, 1300000]];
  const evaluationRows = [["所属院", "氏名", "等級", "役職"], ["A院", "高橋 次郎", "G4", "院長"], ["A院", "山田 太郎", "G2", "一般スタッフ"]];
  const model = buildModel({ clinicRows, personalRows, bmFormulaRows: [], policyRows: [["店舗名", "体制", "月間売上実績", "実績固定人件費"], ["A院", "4名", 0, 300000]], payrollRows: [], evaluationRows }, new Date("2026-10-01"));
  const sheets = { tracks: T.parseTracks(null), kdi: T.parseKdi(null), staffSettings: E.parseStaffSettings(null), dist: E.parseDist(null), items: E.withAddedDefaults(E.DEFAULT_ITEMS), records: E.parseRecords(null), productivity: null, reviews: { counts: [], error: null } };
  const out = buildTrial({ model, np: null, sheets, monthKey: "2026-07" });
  assert.equal(out.months[0], "2026-07");
  const boss = out.people.find((p) => p.name === "高橋 次郎");
  assert.ok(boss, "院長が試算に出る");
  const jul = boss.months.find((m) => m.month === "2026-07");
  assert.ok(jul.autoCount > 0 && jul.autoRate > 0 && jul.autoRate <= 1);
  const g4 = out.summary.find((s) => s.grade === "G4");
  const budget = g4.items.find((i) => i.label.includes("予算達成率"));
  assert.ok(budget && budget.n >= 3, "自院の予算達成率が3か月分入る");
});

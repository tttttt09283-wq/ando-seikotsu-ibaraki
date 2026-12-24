// /manual の評価の数字・給与を、月次評価・評価インセンティブと同じにする（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { itemsForManual, syncBodyTarget, targetTextOf, manualForMonth, productivityText } from "../lib/manual-eval.js";
import { DEFAULT_ITEMS, withAddedDefaults } from "../lib/evaluation.js";
import { DEFAULT_MANUAL, DEFAULT_CURRICULUM, attachEval } from "../lib/manual.js";
import { DEFAULT_BEHAVIOR } from "../lib/behavior-manual.js";
import { DEFAULT_OVERALL_RULES } from "../lib/overall.js";
import { parsePayTable } from "../lib/career-track.js";
import { buildPayload } from "../lib/manual-api.js";

const items = withAddedDefaults(DEFAULT_ITEMS);
const policy = { start_month: "2027-01", rate_pct: 30 };
const at = (monthKey, productivity = null) => itemsForManual(items, { monthKey, reviewPolicy: policy, productivity });

test("個人売上は点数に入らない貢献度。自院の売上予算達成率（予算＝院の人件費×1.15×3）を月次評価と同じに出す", () => {
  const its = at("2027-01");
  for (const g of ["G1", "G2", "G3", "G4"]) {
    assert.ok(!its[g].some((x) => x.id === "personal_sales"), `${g} に個人売上の点数が無い`);
    assert.match(targetTextOf(its[g].find((x) => x.auto === "clinic_budget")), /人件費 ×1\.15.*× 3/);
  }
  const man = manualForMonth(DEFAULT_MANUAL, { monthKey: "2026-12", reviewPolicy: policy });
  assert.ok(!man.some((m) => m.evalId === "personal_sales"));
});

test("口コミ：適用開始の月からは、副院長・院長だけ自院口コミ獲得目標達成率。マニュアルのつながりも変わる", () => {
  const before = at("2026-12"), after = at("2027-01");
  assert.ok(before.G2.some((x) => x.id === "reviews") && !before.G4.some((x) => x.id === "clinic_review_rate"));
  assert.ok(!after.G2.some((x) => x.id === "reviews") && after.G4.some((x) => x.id === "clinic_review_rate"));
  const man = manualForMonth(DEFAULT_MANUAL, { monthKey: "2027-01", reviewPolicy: policy });
  assert.equal(man.find((m) => m.id === "g3_reviews").evalId, "clinic_review_rate");
  assert.equal(man.find((m) => m.id === "g4_reviews").evalId, "clinic_review_rate");
  assert.equal(man.find((m) => m.id === "g2_reviews").evalId, "");
  const ev = attachEval(man, after);
  assert.ok(ev.filter((m) => m.evalId).every((m) => m.eval), "つながった評価項目がすべて見つかる");
});

test("説明文の「目標：…」は評価項目の目標にそろえる（後ろの文・かっこ書きは残す）", () => {
  const its = at("2027-01");
  const g4 = (id) => its.G4.find((x) => x.id === id);
  assert.equal(syncBodyTarget("目標：20万円以上。", { ...g4("new_sales"), target: 250000, targetText: "" }, "初回売上"), "目標：月25万円以上。");
  assert.equal(syncBodyTarget("院の売上。目標：90%以上（基準）。", g4("clinic_budget"), "売上"), "院の売上。目標：100%以上（院の予算 ＝ 院の人件費 ×1.15（社保分）× 3 ＋ 巻き爪の上乗せ（1人30〜50万円））（基準）。");
  assert.ok(!g4("clinic_labor"), "自院の人件費率は予算達成率にまとめた");
  assert.equal(syncBodyTarget("目標：成約率70%以上・新規売上20万円以上。", g4("new_close"), "新規の初回成約"), "目標：初回成約率 70%以上。");
  assert.equal(syncBodyTarget("目標の説明なし", g4("new_close"), "x"), "目標の説明なし");
});

test("給与・昇給：しくみは全員、金額は社長・GMだけ（評価・インセンティブと同じ）", () => {
  const sheets = { manual: DEFAULT_MANUAL, curriculum: DEFAULT_CURRICULUM, behavior: DEFAULT_BEHAVIOR, progress: new Map(), reads: new Map(), items,
    payTable: parsePayTable(null, null), overallRules: DEFAULT_OVERALL_RULES, productivity: null, reviewPolicy: policy };
  const model = { people: [{ key: "staff", name: "一般", grade: "G2", clinics: ["香里園"] }] };
  const boss = buildPayload({ model, viewer: { name: "社長", personKey: null, scope: "all" }, isAdmin: true, sheets }).pay;
  const staff = buildPayload({ model, viewer: { name: "一般", personKey: "staff", scope: "self", grade: "G2", clinics: ["香里園"] }, isAdmin: false, sheets }).pay;
  assert.equal(boss.canSeeAmounts, true);
  assert.equal(boss.table.find((r) => r.level === "G4").base, 230000);
  assert.equal(boss.overall.rules[0].raise, 15000);
  assert.deepEqual(boss.partTimeHourly, { S: 50, A: 30 });
  assert.equal(staff.canSeeAmounts, false);
  assert.equal(staff.table, null);
  assert.equal(staff.partTimeHourly, null);
  assert.ok(staff.overall.rules.every((r) => r.raise === undefined));
  assert.ok(staff.incentive.every((r) => r.amount === undefined));
  assert.equal(staff.productivity.manager, 1200000); // 生産性の目標は全員に
});

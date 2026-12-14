// 口コミ獲得の評価の変更（指示書「12. 動作確認」）。架空のデータ
import test from "node:test";
import assert from "node:assert/strict";
import {
  reviewTarget, clinicReviewMonth, combineClinicReviews, companyReviewTotal, monthGain, cumulativeAt, rateColor, reviewPolicy, shiftMonthKey, policyAppliesTo,
} from "../lib/reviews.js";
import { reviewForClinics, newPatientsOf } from "../lib/reviews-data.js";
import { reviewAccess, buildReviewPayload } from "../lib/reviews-api.js";
import { DEFAULT_ITEMS, DEFAULT_DIST, withAddedDefaults, itemsFor, scoreMonth, applyReviewPolicy, withClinicReview, clinicReviewValue } from "../lib/evaluation.js";
import { DEFAULT_KDI, applyReviewKdi } from "../lib/career-track.js";
import { withoutStarRequest, DEFAULT_BEHAVIOR } from "../lib/behavior-manual.js";

const policy = { start_month: "2027-01", rate_pct: 30 };
const totals = (prev, cur) => ({ "2026-12": prev, "2027-01": cur });
const month = (n, prev, cur) => clinicReviewMonth({ monthKey: "2027-01", newPatientsPrev: n, totals: totals(prev, cur) });
const items = withAddedDefaults(DEFAULT_ITEMS);
// 新規集客シートの院別（byClinic）の形
const np = (byClinic) => ({ byClinic: new Map(Object.entries(byClinic).map(([c, months]) => [c, Object.fromEntries(Object.entries(months).map(([m, count]) => [m, { count }]))])) });

test("目標＝前月新患×30%（切り上げ）：10→3・15→5・20→6・25→8・30→9・50→15", () => {
  assert.deepEqual([10, 15, 20, 25, 30, 50].map((n) => reviewTarget(n)), [3, 5, 6, 8, 9, 15]);
  assert.equal(reviewTarget(0), 0);
  assert.equal(reviewTarget(null), null);
});

test("前月新患20名・口コミ4件：目標6件、評価達成率66.67%", () => {
  const r = month(20, 100, 104);
  assert.equal(r.target, 6);
  assert.equal(r.actual, 4);
  assert.equal(clinicReviewValue(r), 66.67);
  assert.equal(r.remaining, 2);
  assert.equal(r.color, "red");
});

test("前月新患20名・口コミ6件は100%、8件でも評価は100%（画面の達成率は133%）", () => {
  assert.equal(clinicReviewValue(month(20, 100, 106)), 100);
  const r = month(20, 100, 108);
  assert.equal(clinicReviewValue(r), 100);
  assert.ok(Math.abs(r.displayRate - 8 / 6) < 1e-9);
  assert.equal(r.color, "green");
  assert.equal(r.label, "達成");
});

test("前月新患15名：目標5件", () => assert.equal(month(15, 0, 3).target, 5));

test("前月新患0名：評価の対象外（項目を満点の分母から外す）", () => {
  const r = month(0, 10, 12);
  assert.equal(r.status, "excluded");
  assert.equal(r.color, "gray");
  const its = withClinicReview(itemsFor(applyReviewPolicy(items, "2027-01", policy), "G4", [], DEFAULT_DIST), r);
  assert.ok(!its.some((it) => it.id === "clinic_review_rate"));
  // 残りの項目だけで100点満点に換算：全部満点なら100点
  const values = Object.fromEntries(its.filter((it) => it.kind === "数値").map((it) => [it.id, it.direction === "以下" ? 0 : it.target]));
  const scores = Object.fromEntries(its.filter((it) => it.kind !== "数値").map((it) => [it.id, 5]));
  assert.equal(scoreMonth(its, values, scores).total, 100);
});

test("前月新患数が未入力：0名として扱わず「前月実績未入力」", () => {
  const r = month(null, 10, 12);
  assert.equal(r.status, "missing_new");
  assert.equal(r.label, "前月実績未入力");
  assert.equal(clinicReviewValue(r), undefined); // 評価の値は入らない（未入力のまま）
  const its = withClinicReview(itemsFor(applyReviewPolicy(items, "2027-01", policy), "G3", [], DEFAULT_DIST), r);
  assert.match(its.find((it) => it.id === "clinic_review_rate").note, /前月実績未入力/);
  // 新規集客シートにその月の行が無い院は未入力、行があって新患0名なら0名
  const data = np({ 茨木: { "2026-12": 0 } });
  assert.equal(newPatientsOf(data, "茨木", "2026-12"), 0);
  assert.equal(newPatientsOf(data, "交野", "2026-12"), null);
});

test("口コミ件数が未入力なら評価の値は入らず、理由を出す", () => {
  assert.equal(month(20, undefined, 106).label, "前月末の口コミ件数が未入力");
  assert.equal(month(20, 100, undefined).label, "当月末の口コミ件数が未入力");
});

test("院長と副院長は同じ院の実績・目標を使い、配点はクラスの配分どおり", () => {
  const data = { policy, totals: { 茨木: totals(100, 104) } };
  const npd = np({ 茨木: { "2026-12": 20 } });
  const g4 = reviewForClinics(data, npd, ["茨木"], "2027-01");
  const g3 = reviewForClinics(data, npd, ["茨木"], "2027-01");
  assert.deepEqual([g4.target, g4.actual, g3.target, g3.actual], [6, 4, 6, 4]);
  for (const grade of ["G3", "G4"]) {
    const its = withClinicReview(itemsFor(applyReviewPolicy(items, "2027-01", policy), grade, [], DEFAULT_DIST), g4);
    const it = its.find((x) => x.id === "clinic_review_rate");
    const nums = its.filter((x) => x.kind === "数値");
    assert.ok(it, grade);
    assert.ok(Math.abs(it.points - DEFAULT_DIST.grades[grade].num / nums.length) < 1e-9, `${grade} の配点は数値％を項目数で等分`);
    const r = scoreMonth(its, { clinic_review_rate: clinicReviewValue(g4) }, {});
    const line = r.lines[its.indexOf(it)];
    assert.equal(line.points, Math.round(it.points * 0.6667 * 10) / 10, `${grade}：配点×達成率（表示は小数第1位）`);
  }
});

test("数値の区分の配点の合計は変わらない（口コミを外した・入れたクラスも）", () => {
  for (const grade of ["G1", "G2", "G3", "G4", "S1", "S2", "S3", "-R"]) {
    const before = itemsFor(items, grade, [], DEFAULT_DIST).filter((it) => it.kind === "数値").reduce((a, it) => a + it.points, 0);
    const after = itemsFor(applyReviewPolicy(items, "2027-01", policy), grade, [], DEFAULT_DIST).filter((it) => it.kind === "数値").reduce((a, it) => a + it.points, 0);
    assert.ok(Math.abs(before - after) < 1e-9, grade);
  }
});

test("副院長・院長以外のクラスに口コミの評価が出ない", () => {
  const after = applyReviewPolicy(items, "2027-01", policy);
  for (const [g, list] of Object.entries(after)) {
    assert.ok(!list.some((it) => it.kind === "数値" && /口コミ/.test(it.label) && it.id !== "clinic_review_rate"), `${g} に個人の口コミ項目が残っていない`);
    assert.equal(list.some((it) => it.id === "clinic_review_rate"), ["G3", "G4"].includes(g), g);
  }
});

test("個人KDIから口コミの項目を外し、代わりの項目を入れる（配分は変えない）", () => {
  const common = applyReviewKdi(DEFAULT_KDI.common, "G2", "2027-01", policy);
  assert.deepEqual(common.map((k) => k.id), ["kdi_next_plan", "kdi_selfcare", "kdi_practice"]);
  assert.equal(common.find((k) => k.id === "kdi_selfcare").target, 40);
  const special = applyReviewKdi(DEFAULT_KDI.special, "S2", "2027-01", policy);
  assert.ok(!special.some((k) => /口コミ/.test(k.label)));
  assert.equal(special.find((k) => k.id === "kdi_case_share").target, 2);
  // 上司が作った「口コミ」を含むKDIも外す（代わりは入れない）
  const custom = applyReviewKdi([{ id: "kdi_x", label: "口コミ返信", target: 5 }, { id: "kdi_y", label: "練習", target: 8 }], "G2", "2027-01", policy);
  assert.deepEqual(custom.map((k) => k.id), ["kdi_y"]);
  // KDIの配分（20%）は残った項目で等分される
  const its = itemsFor(applyReviewPolicy(items, "2027-01", policy), "G2", [], DEFAULT_DIST, common);
  const kdiSum = its.filter((it) => it.kind === "KDI").reduce((a, it) => a + it.points, 0);
  assert.ok(Math.abs(kdiSum - DEFAULT_DIST.grades.G2.kdi) < 1e-9);
});

test("月をまたいだ前月の取得（2027年1月の目標は2026年12月の新患数）", () => {
  assert.equal(shiftMonthKey("2027-01", -1), "2026-12");
  const data = { policy, totals: { 交野: { "2026-12": 40, "2027-01": 47 } } };
  const r = reviewForClinics(data, np({ 交野: { "2026-12": 25, "2027-01": 99 } }), ["交野"], "2027-01");
  assert.deepEqual([r.target, r.actual], [8, 7]);
  assert.equal(monthGain({ "2026-10": 25, "2026-11": 41 }, "2026-11"), 16);
  assert.equal(cumulativeAt({ "2026-10": 25, "2026-11": 41 }, "2027-01"), 41);
});

test("適用開始より前の月は、これまでの項目・KDIのまま（過去の確定済みの評価は変えない）", () => {
  assert.equal(policyAppliesTo(policy, "2026-12"), false);
  const before = applyReviewPolicy(items, "2026-12", policy);
  assert.deepEqual(before.G2.map((it) => it.id), items.G2.map((it) => it.id));
  assert.ok(!before.G4.some((it) => it.id === "clinic_review_rate"));
  assert.deepEqual(applyReviewKdi(DEFAULT_KDI.common, "G2", "2026-12", policy), DEFAULT_KDI.common);
  // 開始年月は管理者が変えられる
  assert.equal(policyAppliesTo({ start_month: "2026-12" }, "2026-12"), true);
  assert.equal(reviewPolicy({ start_month: "x", rate_pct: 500 }).start_month, "2027-01");
});

test("月次評価：口コミの項目を含めて全部つければランクが出る（半期の平均・昇給の計算はこれまでどおり）", () => {
  const r = month(20, 100, 106);
  const its = withClinicReview(itemsFor(applyReviewPolicy(items, "2027-01", policy), "G4", [], DEFAULT_DIST), r);
  const values = Object.fromEntries(its.filter((it) => it.kind === "数値").map((it) => [it.id, it.direction === "以下" ? 0 : it.target]));
  values.clinic_review_rate = clinicReviewValue(r);
  const scores = Object.fromEntries(its.filter((it) => it.kind !== "数値").map((it) => [it.id, 5]));
  const s = scoreMonth(its, values, scores);
  assert.equal(s.complete, true);
  assert.equal(s.total, 100);
  assert.equal(s.rank, "S");
});

test("全院の達成率は 実績の合計 ÷ 目標の合計（院ごとの平均ではない）", () => {
  const a = month(30, 0, 9), b = month(10, 0, 0); // 9/9=100%、0/3=0%
  const t = companyReviewTotal([a, b, month(null, 0, 1), month(0, 0, 1)]);
  assert.equal(t.target, 12);
  assert.equal(t.actual, 9);
  assert.equal(t.displayRate, 0.75); // 平均なら50%
  assert.deepEqual([t.counted, t.missing, t.excluded], [2, 1, 1]);
  assert.equal(rateColor(0.75), "yellow");
  assert.equal(rateColor(null), "gray");
});

test("兼務の院長：対象外の院を除いて目標・実績を合計", () => {
  const r = combineClinicReviews([month(20, 0, 6), month(0, 0, 3), month(10, 0, 3)]);
  assert.deepEqual([r.target, r.actual, r.status], [9, 9, "ok"]);
});

test("画面：見られる院・記録できる人", () => {
  const top = reviewAccess({ scope: "all", clinics: [] }, false);
  assert.equal(top.clinics.length, 7);
  assert.equal(top.dashboard, true);
  const bm = reviewAccess({ scope: "block", grade: "G5", clinics: ["枚方", "田口山"] }, false);
  assert.deepEqual([bm.dashboard, bm.canEdit("枚方"), bm.canEdit("茨木"), bm.canEditPolicy], [true, true, false, false]);
  const sub = reviewAccess({ scope: "self", grade: "G3", clinics: ["茨木"] }, false);
  assert.deepEqual([sub.dashboard, sub.canEdit("茨木"), sub.clinics], [false, true, ["茨木"]]);
  const staff = reviewAccess({ scope: "self", grade: "G2", clinics: ["茨木"] }, false);
  assert.equal(staff.canEdit("茨木"), false);
  const p = buildReviewPayload({ data: { policy, totals: { 茨木: totals(100, 104) }, rows: [], error: null }, np: np({ 茨木: { "2026-12": 20 } }), access: top, monthKey: "2027-01" });
  assert.equal(p.clinics.find((c) => c.clinic === "茨木").target, 6);
  assert.equal(p.total.target, 6);
  assert.equal(p.clinics[0].history.length, 12);
  assert.match(p.rule, /特典/);
});

test("行動マニュアル：口コミのお願いで星の数を指定しない", () => {
  assert.ok(!JSON.stringify(DEFAULT_BEHAVIOR).includes("星5"));
  const out = withoutStarRequest([{ scripts: [{ label: "x", text: "ぜひお願いします（星5で書いて頂けると嬉しいです☺）" }] }]);
  assert.equal(out[0].scripts[0].text, "ぜひお願いします");
});

// Vercel Serverless Function: /api/evaluation
// 等級別の月次評価（獲得点÷満点×100＝100点満点）を読み書きする。
//
//   GET  ?month=2027-01            … その月の評価（見てよい人だけ）と、同じ半期の点数推移
//   POST { action: "save", month, personKey, values, scores, comment } … 直属の上司（または管理者・GM）が保存
//   POST { action: "setup" }       … 管理者のみ。台帳に「評価項目」「評価記録」シートを作る
//   POST { action: "saveItems", grade, items } … 管理者・GM。そのクラスの評価項目を追加・削除・編集する
//   POST { action: "resetItems" }  … 管理者のみ。「評価項目」シートを初期値に戻す
//   POST { action: "saveEvent", date, name, memo, entries, replace } … 社長・GM。全社イベントの登録（加点・報酬）
//   POST { action: "deleteEvent", date, name } … 社長・GM。全社イベントの削除
//   POST { action: "saveDeptMembers", dept, memberKeys } … 管理者・GM。部門の担当者（「スタッフ設定」シートの部門列）
//   POST { action: "setCandidate", personKey, candidate, memo } … 上司・BM・GM・管理者。院長候補のチェック（「スタッフ設定」シート）
//
// 個人売上・対応人数・平均売上は「進捗売上実績」、新患対応数・初回成約率・初回売上は「あんど新規集客」から自動で入る。
//
// 評価項目は台帳の「評価項目」シートを直接編集すれば変更できる（配点・目標値・採点基準など）。

import { mandalaHandler } from "../lib/mandala-api.js";
import { manualHandler } from "../lib/manual-api.js";
import { nailSheetsHandler } from "../lib/nail-sheets-api.js";
import { batchGet, batchUpdate, getSheetTitles, addSheets, appendRows } from "../lib/google-sheets.js";
import { resolveViewer, filterModelForViewer, canSeeLabor, canSeeCompany, clinicsAt, evalGradeAt, evalAsAt } from "../lib/incentive-calc.js";
import { CAREER_SHEET_ID, loadModel, invalidateModel, loadNewPatients, authenticate, viewerNotFound } from "../lib/incentive-data.js";
import { loadProductivityInputs, employeeFor } from "../lib/productivity-data.js";
import { loadReviewData, reviewForClinics, karteOf } from "../lib/reviews-data.js";
import { clinicVisitsStatus } from "../lib/clinic-visits.js";
import { loadLaborBudgets } from "../lib/labor-budget.js";
import { REVIEW_GRADES, policyAppliesTo } from "../lib/reviews.js";
import { trialMonth, trialHalf, trialSummary } from "../lib/trial.js";
import { EVENT_SHEET, EVENT_HEADER, MAX_EVENT_BONUS, eventBonusMap, groupEvents, normDate } from "../lib/events.js";
import {
  ITEM_SHEET, RECORD_SHEET, RECORD_HEADER, DEFAULT_ITEMS, ADDED_DEFAULT_ITEMS, COMMON_GRADE,
  STAFF_SHEET, STAFF_HEADER, parseStaffSettings, DIST_SHEET, parseDist, distRows, validateDist, distFor, deptPointsFor, DEPT_PREFIX, DEFAULT_DEPARTMENTS, departmentNames, deptMembership, canSetCandidate, gradeRank, itemSheetRows, parseItemSheet, parseRecords,
  withAddedDefaults, withContribution, withClinicVisitsItems, withClinicVisits, applyReviewPolicy, withClinicReview, clinicReviewValue, scoreMonth, isNumericKind, rankOf, itemsFor, validateItems, GRADE_LABELS, AUTO_OPTIONS, parseMonthKey, monthKeyOf, halfMonthKeys, autoValues, superiorOf, canEvaluate, buildRecordRows,
} from "../lib/evaluation.js";
import { normName } from "../lib/incentive-calc.js";
import { LADDER_SHEET, parseLadder, judgeCareer, maskSensitive } from "../lib/career-judgement.js";
import {
  REVIEW_SHEET, REVIEW_HEADER, OVERALL_RULE_SHEET, OVERALL_MAX, SALARY_CHOICES, POSITION_CHOICES,
  parseOverallRules, overallRuleRows, validateOverallRules, computeOverall, adjustRaise, assessmentScore, parseReviews, halfIdOf, halfLabel,
} from "../lib/overall.js";
import {
  TRACKS, TRACK_SHEET, TRACK_HEADER, KDI_SHEET, KDI_HEADER, PAY_SHEET, SPECIAL_LABELS,
  trackGradeFor, canChooseTrack, parseTracks, parseKdi, kdiFor, validateKdi, parsePayTable, payRows, validatePayTable, monthlyPay,
  applyReviewKdi,
} from "../lib/career-track.js";

const nowJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 16);

async function loadSheets() {
  const titles = await getSheetTitles(CAREER_SHEET_ID);
  const hasItems = titles.includes(ITEM_SHEET), hasRecords = titles.includes(RECORD_SHEET), hasStaff = titles.includes(STAFF_SHEET);
  const ranges = [];
  if (hasItems) ranges.push(`'${ITEM_SHEET}'!A1:K500`);
  if (hasRecords) ranges.push(`'${RECORD_SHEET}'!A1:M20000`);
  if (hasStaff) ranges.push(`'${STAFF_SHEET}'!A1:F1000`);
  const hasLadder = titles.includes(LADDER_SHEET);
  const hasDist = titles.includes(DIST_SHEET);
  if (hasLadder) ranges.push(`'${LADDER_SHEET}'!A1:L40`);
  if (hasDist) ranges.push(`'${DIST_SHEET}'!A1:H200`);
  const hasReviews = titles.includes(REVIEW_SHEET), hasRules = titles.includes(OVERALL_RULE_SHEET);
  if (hasReviews) ranges.push(`'${REVIEW_SHEET}'!A1:M5000`);
  if (hasRules) ranges.push(`'${OVERALL_RULE_SHEET}'!A1:E30`);
  const hasTracks = titles.includes(TRACK_SHEET), hasKdi = titles.includes(KDI_SHEET), hasPay = titles.includes(PAY_SHEET);
  if (hasTracks) ranges.push(`'${TRACK_SHEET}'!A1:E1000`);
  if (hasKdi) ranges.push(`'${KDI_SHEET}'!A1:J3000`);
  if (hasPay) ranges.push(`'${PAY_SHEET}'!A1:F20`);
  const got = ranges.length ? await batchGet(CAREER_SHEET_ID, ranges) : [];
  const itemRows = hasItems ? got.shift() : null;
  const recordRows = hasRecords ? got.shift() : null;
  const staffRows = hasStaff ? got.shift() : null;
  const ladderRows = hasLadder ? got.shift() : null;
  const distSheetRows = hasDist ? got.shift() : null;
  const reviewRows = hasReviews ? got.shift() : null;
  const ruleRows = hasRules ? got.shift() : null;
  const trackRows = hasTracks ? got.shift() : null;
  const kdiRows = hasKdi ? got.shift() : null;
  const paySheetRows = hasPay ? got.shift() : null;
  return {
    hasTracks, tracks: parseTracks(trackRows),
    hasKdi, kdiRowCount: kdiRows ? kdiRows.length : 0, kdi: parseKdi(kdiRows), kdiRawRows: kdiRows || [],
    hasPay, payRowCount: paySheetRows ? paySheetRows.length : 0, payTable: parsePayTable(paySheetRows, ladderRows),
    hasReviews, reviews: parseReviews(reviewRows), hasRules, ruleRowCount: ruleRows ? ruleRows.length : 0, overallRules: parseOverallRules(ruleRows),
    hasStaff, staffSettings: parseStaffSettings(staffRows), ladder: parseLadder(ladderRows),
    hasDist, distRowCount: distSheetRows ? distSheetRows.length : 0, dist: parseDist(distSheetRows),
    itemRowCount: itemRows ? itemRows.length : 0,
    setupNeeded: !hasItems || !hasRecords,
    hasItems, hasRecords,
    items: withAddedDefaults(withDefaultDepartments(parseItemSheet(itemRows) || DEFAULT_ITEMS)),
    // 「社会人としての基本（共通）」が無い＝初期の版で作ったシート
    legacyItems: hasItems && !(parseItemSheet(itemRows) || {})[COMMON_GRADE],
    records: parseRecords(recordRows),
    productivity: await loadProductivityInputs(),
    reviews: await loadReviewData(),
    laborBudget: await loadLaborBudgets(),
  };
}

// 人件費率は社長・GM・BM・院長に見せる。スタッフには値を送らず、点数（配点×達成度）だけ送る
const LABOR_AUTOS = ["clinic_labor", "block_labor", "company_labor"];
function maskLabor(items, cur, allowed) {
  const values = { ...cur.values }, auto = { ...cur.auto }, hidden = {};
  if (!allowed) {
    for (const k of LABOR_AUTOS) delete auto[k];
    items.forEach((it, i) => {
      if (it.kind === "数値" && LABOR_AUTOS.includes(it.auto)) {
        delete values[it.id];
        hidden[it.id] = cur.result.lines[i].points; // null＝まだ数字が無い
      }
    });
  }
  return { values, auto, hidden, scores: cur.scores };
}

// 後から増えた初期項目（患者対応チェック・平均通院回数）を、まだ持っていない評価項目シートに足す。
// どのクラスにも同じIDの項目が無いときだけ（設定画面で消したクラスにまた出てこないように）
// 部門ができる前に作った評価項目シートには部門の行が無いので、その場合は既定の部門の項目を使う
function withDefaultDepartments(items) {
  if (departmentNames(items).length) return items;
  const out = { ...items };
  for (const d of DEFAULT_DEPARTMENTS) out[DEPT_PREFIX + d.name] = d.items;
  return out;
}

// 保存済みの月は保存時の合計点を使う（あとで評価項目を変えても過去の点数は変わらない）
const storedOr = (d) => (d.rec && d.rec.storedTotal !== null && d.rec.storedTotal !== undefined ? d.rec.storedTotal : d.result.total);

// その人・その月の評価項目
// 口コミ：2027年1月（適用開始年月）からは個人の口コミ項目・口コミのKDIを外し、副院長・院長に自院口コミ獲得目標達成率を入れる
const laborBudgetsOf = (sheets) => (sheets.laborBudget && sheets.laborBudget.budgets) || null;
function evalItems(sheets, np, pk, depts, kdiItems, person, monthKey, model) {
  const policy = (sheets.reviews || {}).policy;
  // 院の対応人数（目標＝院のカルテ枚数×6回）を G1〜G4 に入れる
  const src = withClinicVisitsItems(applyReviewPolicy(sheets.items, monthKey, policy), monthKey);
  const kdi = applyReviewKdi(kdiItems, pk.grade, monthKey, policy);
  // 個人売上は点数から外して貢献度（参考）に。その配点は自院の売上予算達成率（予算＝院の人件費×1.15×3）へ
  const items = withContribution(itemsFor(src, pk.grade, depts, sheets.dist, kdi), { stores: (sheets.laborBudget || {}).stores ?? null });
  const visits = clinicVisitsStatus({ model, clinics: pk.clinics, monthKey, karteOf: (c) => karteOf(sheets.reviews, c, monthKey) });
  return withClinicVisits(withClinicReview(items, clinicReviewOf(sheets, np, pk, monthKey)), visits);
}
// 副院長・院長のその月の自院の口コミの状況（それ以外のクラス・開始月より前は null）
function clinicReviewOf(sheets, np, pk, monthKey) {
  const r = sheets.reviews;
  if (!r || !REVIEW_GRADES.includes(pk.grade) || !policyAppliesTo(r.policy, monthKey)) return null;
  return reviewForClinics(r, np, pk.clinics, monthKey);
}
// 自動で入る値に、自院口コミ獲得目標達成率（％・100まで）を足す
function withReviewAuto(auto, sheets, np, pk, monthKey) {
  const v = clinicReviewValue(clinicReviewOf(sheets, np, pk, monthKey));
  return v === undefined ? auto : { ...(auto || {}), clinic_review_rate: v };
}

// 自動項目は最新のシートの値を優先し、無ければ保存時の値を使う
function mergedValues(items, rec, auto) {
  const values = { ...(rec ? rec.values : {}) };
  for (const it of items) if (it.auto && auto[it.auto] !== undefined) values[it.id] = auto[it.auto];
  return values;
}

function buildPayload({ model, np, viewer, isAdmin, sheets, monthKey }) {
  const membership = deptMembership(model, sheets.staffSettings, sheets.items);
  const deptsOf = (key) => membership.get(key) || [];
  const visible = filterModelForViewer(model, viewer).people.filter((p) => itemsFor(sheets.items, p.grade));
  const half = halfMonthKeys(monthKey);
  const halfId = halfIdOf(monthKey);
  // 全社イベントの加点を、保存済みの月次評価の合計点に足す（上限なし）
  const bonus = eventBonusMap(model.events || []);
  const records = new Map([...sheets.records].map(([k, rec]) => {
    const b = bonus.get(k) || 0;
    if (!b || rec.storedTotal == null) return [k, rec];
    const t = Math.round((rec.storedTotal + b) * 10) / 10;
    return [k, { ...rec, baseTotal: rec.storedTotal, storedTotal: t, storedRank: rec.storedRank ? rankOf(t) : null }]; // 全項目入力済みの月だけランクを付ける
  }));
  const people = visible.map((vp) => {
    const person = model.people.find((p) => p.key === vp.key);
    // 異動・院長候補などは月ごとに反映（その月の所属院・評価クラスで評価する）
    // コース（マネジメント／スペシャリスト）：G3以上でスペシャリストを選んだ人は S1〜S3 の項目で評価する
    const track = trackOf(sheets, person.key);
    const at = (key) => { const level = evalGradeAt(person, key); return { ...person, clinics: clinicsAt(person, key), level, grade: trackGradeFor(level, track) }; };
    const pm = at(monthKey);
    const kdi = kdiFor(sheets.kdi, person.key, pm.grade);
    const items = evalItems(sheets, np, pm, deptsOf(person.key), kdi.items, person, monthKey, model);
    const monthData = (key) => {
      const rec = records.get(`${key}|${person.key}`) || null;
      const pk = at(key);
      const its = key === monthKey ? items : evalItems(sheets, np, pk, deptsOf(person.key), kdiFor(sheets.kdi, person.key, pk.grade).items, person, key, model) || items;
      const auto = withReviewAuto(autoValues(model, pk, key, np, laborBudgetsOf(sheets)), sheets, np, pk, key);
      const values = mergedValues(its, rec, auto);
      const scores = rec ? rec.scores : {};
      return { rec, auto, values, scores, items: its, result: scoreMonth(its, values, scores) };
    };
    const cur = monthData(monthKey);
    const trend = half.map((key) => {
      const d = key === monthKey ? cur : monthData(key);
      const pc = d.items.find((it) => it.id === "pc");
      return { month: key, evaluated: !!d.rec, total: d.rec ? storedOr(d) : null, rank: d.rec ? d.rec.storedRank ?? d.result.rank : null,
        numbers: d.rec ? d.result.numbers.earned : null, behaviors: d.rec ? d.result.behaviors.earned : null,
        pc: d.rec && pc ? d.scores.pc ?? null : null };
    });
    const done = trend.filter((t) => t.evaluated && t.total !== null);
    const halfAvg = done.length ? Math.round((done.reduce((a, t) => a + t.total, 0) / done.length) * 10) / 10 : null;
    const sup = superiorOf(model, pm);
    const self = person.key === viewer.personKey;
    // 総合評価（半期査定100点＋月次評価の半期平均100点）
    // 時短正社員は改定額×常勤換算、アルバイト・パートは時給で改定（降給しない）
    const ov = adjustRaise(computeOverall({ assessment: assessmentScore(person), monthly: halfAvg, monthlyCount: done.length, rules: sheets.overallRules }),
      { grade: pm.grade, employee: employeeFor((sheets.productivity || {}).employees, person.name) });
    const saved = sheets.reviews.get(`${halfId}|${person.key}`) || null;
    const overall = { ...ov, raise: canSeeCompany(viewer) ? ov.raise : undefined, raiseNote: canSeeCompany(viewer) ? ov.raiseNote : undefined, saved: saved ? { ...saved, raise: canSeeCompany(viewer) ? saved.raise : undefined, raiseUnit: ov.raiseUnit } : null };
    const ea = evalAsAt(person, monthKey);
    return {
      key: person.key, name: person.name, grade: person.grade, role: person.role, clinics: pm.clinics, items, depts: deptsOf(person.key),
      level: pm.level, track: canChooseTrack(pm.level) ? track : null, trackLabel: canChooseTrack(pm.level) ? TRACKS[track] : "共通",
      canSetTrack: canSetTrack(model, viewer, isAdmin, { ...person, grade: pm.level }),
      kdi: (applyReviewKdi(kdi.items, pm.grade, monthKey, (sheets.reviews || {}).policy) || []).map(({ id, label, target, unit, direction, mandala }) => ({ id, label, target, unit, direction, mandala })), kdiPersonal: kdi.personal,
      pay: canSeeCompany(viewer) && canChooseTrack(pm.level) ? { current: monthlyPay(sheets.payTable, pm.level, track), management: monthlyPay(sheets.payTable, pm.level, "management"), special: monthlyPay(sheets.payTable, pm.level, "special") } : null,
      evalGrade: pm.grade, evalAsLabel: ea ? (self ? `${GRADE_LABELS[ea.grade] || ea.grade}の項目で評価` : ea.label) : "",
      superior: sup ? sup.name : "管理者",
      canEdit: canEvaluate(model, viewer, isAdmin, pm),
      // 院長候補は本人には見せない
      candidate: !self && (!!(sheets.staffSettings.get(person.key) || {}).candidate || !!(ea && ea.candidate)),
      candidateMemo: person.key !== viewer.personKey ? (sheets.staffSettings.get(person.key) || {}).memo || "" : "",
      canSetCandidate: canSetCandidate(model, viewer, isAdmin, person),
      // 昇格・降格の判定と理由（人件費の数字は見られる人にだけ）
      career: maskSensitive(judgeCareer(person, { model, np, records, monthKey, halfKeys: half, ladder: sheets.ladder }), canSeeLabor(viewer)),
      evaluated: !!cur.rec, evaluator: cur.rec ? cur.rec.evaluator : "", updatedAt: cur.rec ? cur.rec.updatedAt : "",
      comment: cur.rec ? cur.rec.comment : "",
      ...maskLabor(items, cur, canSeeLabor(viewer)), result: cur.result,
      savedTotal: cur.rec ? storedOr(cur) : null, savedRank: cur.rec ? cur.rec.storedRank ?? cur.result.rank : null,
      eventBonus: bonus.get(`${monthKey}|${person.key}`) || 0,
      events: (model.events || []).filter((e) => e.key === person.key && e.month === monthKey)
        .map((e) => ({ date: e.date, name: e.name, result: e.result, bonus: e.bonus, reward: e.reward })),
      trend, halfAvg, halfMonthsEvaluated: done.length, overall,
    };
  });
  // 自分 → 評価する人 → その他 の順
  // クラスが高い順 → 同じクラスは院・名前順
  people.sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || (a.clinics[0] || "").localeCompare(b.clinics[0] || "", "ja") || a.name.localeCompare(b.name, "ja"));
  return {
    month: monthKey, halfMonths: half, halfId, halfLabel: halfLabel(halfId),
    tracks: TRACKS, specialLabels: SPECIAL_LABELS,
    payTable: canSeeCompany(viewer) ? sheets.payTable : null, canEditPay: isAdmin || viewer.grade === "G6",
    overallRules: canSeeCompany(viewer) ? sheets.overallRules : sheets.overallRules.map(({ raise, ...r }) => r),
    overallMax: OVERALL_MAX, salaryChoices: SALARY_CHOICES, positionChoices: POSITION_CHOICES,
    canEditOverallRules: isAdmin || viewer.grade === "G6", items: sheets.items, people, setupNeeded: sheets.setupNeeded, viewer, isAdmin,
    canEditItems: isAdmin || viewer.grade === "G6", gradeLabels: GRADE_LABELS, autoOptions: AUTO_OPTIONS,
    dist: sheets.dist, // クラスごとの 数値％・行動％・基本％・必須ライン／部門の点数
    // 部門と担当者（評価項目の設定画面用。社長・GMだけ）
    departments: (isAdmin || viewer.grade === "G6") ? departmentNames(sheets.items).map((d) => ({
      name: d, members: model.people.filter((p) => deptsOf(p.key).includes(d)).map((p) => p.key),
    })) : [],
    eventGroups: (isAdmin || viewer.grade === "G6") ? groupEvents(model.events || []) : [],
    maxEventBonus: MAX_EVENT_BONUS,
    allPeople: (isAdmin || viewer.grade === "G6") ? model.people.filter((p) => p.grade).map((p) => ({ key: p.key, name: p.name, grade: p.grade, clinics: p.clinics }))
      .sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade)) : [],
    legacyItems: sheets.legacyItems, hasRecords: sheets.records.size > 0,
    productivityError: sheets.productivity && sheets.productivity.error,
    laborBudgetError: sheets.laborBudget && sheets.laborBudget.error,
    newPatientError: np && np.error ? np.error : null,
    newPatientUnmatched: isAdmin && np ? np.unmatched : [],
    patientCareError: np && np.patientCareError ? np.patientCareError : null,
    patientCareUnmatched: isAdmin && np && np.patientCare ? np.patientCare.unmatched : [],
  };
}

// 部門の担当者を保存する。「スタッフ設定」シートに部門列（F列）を作り、全員分の担当部門を書く
async function saveDeptMembers({ model, body }) {
  const sheets = await loadSheets();
  const dept = String(body.dept || "");
  if (!departmentNames(sheets.items).includes(dept)) throw new Error("部門が見つかりません。先に評価項目を保存してください");
  const keys = new Set((body.memberKeys || []).map(normName));
  const membership = deptMembership(model, sheets.staffSettings, sheets.items); // いまの担当（既定を含む）
  for (const p of model.people) {
    const cur = membership.get(p.key) || [];
    if (keys.has(p.key) && !cur.includes(dept)) membership.set(p.key, [...cur, dept]);
    if (!keys.has(p.key) && cur.includes(dept)) membership.set(p.key, cur.filter((d) => d !== dept));
  }
  if (!sheets.hasStaff) await addSheets(CAREER_SHEET_ID, [STAFF_SHEET]);
  const data = [{ range: `'${STAFF_SHEET}'!A1:F1`, values: [STAFF_HEADER] }];
  const appends = [];
  for (const p of model.people) {
    const depts = (membership.get(p.key) || []).join("、");
    const row = sheets.staffSettings.get(p.key);
    if (row) data.push({ range: `'${STAFF_SHEET}'!F${row.row}`, values: [[depts]] });
    else if (depts) appends.push([p.name, "", "", "", "", depts]);
  }
  await batchUpdate(CAREER_SHEET_ID, data, "RAW");
  if (appends.length) await appendRows(CAREER_SHEET_ID, `'${STAFF_SHEET}'!A:F`, appends);
}

// ===== 全社イベント =====
async function ensureEventSheet() {
  const titles = await getSheetTitles(CAREER_SHEET_ID);
  if (!titles.includes(EVENT_SHEET)) {
    await addSheets(CAREER_SHEET_ID, [EVENT_SHEET]);
    await batchUpdate(CAREER_SHEET_ID, [{ range: `'${EVENT_SHEET}'!A1:I1`, values: [EVENT_HEADER] }], "RAW");
  }
}

// 同じ日付・名前のイベントの行を空にする（削除・上書き用）
async function clearEventRows(model, date, name) {
  const rows = (model.events || []).filter((e) => e.date === date && e.name === name).map((e) => e.row);
  if (rows.length) await batchUpdate(CAREER_SHEET_ID, rows.map((r) => ({ range: `'${EVENT_SHEET}'!A${r}:I${r}`, values: [Array(9).fill("")] })), "RAW");
}

async function saveEvent({ model, viewer, staff, body }) {
  const date = normDate(body.date);
  const name = String(body.name || "").trim().slice(0, 40);
  if (!date) throw new Error("日付を入れてください");
  if (!name) throw new Error("イベント名を入れてください");
  const entries = Array.isArray(body.entries) ? body.entries : [];
  if (!entries.length) throw new Error("参加者を1人以上入れてください");
  if (entries.length > 100) throw new Error("参加者は100人までです");
  const rows = entries.map((e, i) => {
    const p = model.people.find((x) => x.key === normName(e.personKey));
    if (!p) throw new Error(`${i + 1}行目の参加者が見つかりません`);
    const b = Number(e.bonus || 0), r = Number(String(e.reward || 0).replace(/[,，¥円\s]/g, ""));
    if (!Number.isFinite(b) || b < 0 || b > MAX_EVENT_BONUS) throw new Error(`${p.name}さんの加点は0〜${MAX_EVENT_BONUS}で入れてください`);
    if (!Number.isFinite(r) || r < 0 || r > 10000000) throw new Error(`${p.name}さんの報酬額が正しくありません`);
    return [date, name, p.name, String(e.result || "").slice(0, 100), b, Math.round(r), String(body.memo || "").slice(0, 200), viewer.name || staff.name || "管理者", nowJst()];
  });
  await ensureEventSheet();
  const replace = body.replace && normDate(body.replace.date) ? { date: normDate(body.replace.date), name: String(body.replace.name || "") } : { date, name };
  await clearEventRows(model, replace.date, replace.name);
  await appendRows(CAREER_SHEET_ID, `'${EVENT_SHEET}'!A:I`, rows);
  invalidateModel();
}

async function deleteEvent({ model, body }) {
  await clearEventRows(model, normDate(body.date), String(body.name || ""));
  invalidateModel();
}

async function setCandidate({ model, viewer, isAdmin, staff, body }) {
  const person = model.people.find((p) => p.key === normName(body.personKey));
  if (!person) throw new Error("スタッフが見つかりません");
  if (!canSetCandidate(model, viewer, isAdmin, person)) throw new Error("院長候補を設定できるのは、上司・BM・GM・管理者です（院長より下のクラスのみ）");
  const sheets = await loadSheets();
  if (!sheets.hasStaff) {
    await addSheets(CAREER_SHEET_ID, [STAFF_SHEET]);
    // 部門列（F）は担当者を保存したときに作る（先に作ると「部門の担当者なし」と読まれてしまうため）
    await batchUpdate(CAREER_SHEET_ID, [{ range: `'${STAFF_SHEET}'!A1:E1`, values: [STAFF_HEADER.slice(0, 5)] }]);
  }
  const row = [person.name, body.candidate ? "○" : "", String(body.memo || "").slice(0, 300), viewer.name || staff.name || "管理者", nowJst()];
  const existing = sheets.staffSettings.get(person.key);
  if (existing) await batchUpdate(CAREER_SHEET_ID, [{ range: `'${STAFF_SHEET}'!A${existing.row}:E${existing.row}`, values: [row] }]);
  else await appendRows(CAREER_SHEET_ID, `'${STAFF_SHEET}'!A:E`, [row]);
}

async function setup() {
  const titles = await getSheetTitles(CAREER_SHEET_ID);
  const missing = [ITEM_SHEET, RECORD_SHEET].filter((t) => !titles.includes(t));
  await addSheets(CAREER_SHEET_ID, missing);
  const data = [];
  if (missing.includes(ITEM_SHEET)) {
    const rows = itemSheetRows();
    data.push({ range: `'${ITEM_SHEET}'!A1:K${rows.length}`, values: rows });
  }
  if (missing.includes(RECORD_SHEET)) data.push({ range: `'${RECORD_SHEET}'!A1:M1`, values: [RECORD_HEADER] });
  if (data.length) await batchUpdate(CAREER_SHEET_ID, data);
}

// 「評価項目」シートの配点列に、評価配分から計算した点を書く（シートで見たときに分かるように）
function withPoints(items, dist) {
  const out = {};
  for (const [g, list] of Object.entries(items)) {
    if (g === COMMON_GRADE) { out[g] = list.map((it) => ({ ...it, points: "クラスの基本％÷項目数" })); continue; }
    if (g.startsWith(DEPT_PREFIX)) { const t = deptPointsFor(dist, g.slice(DEPT_PREFIX.length)); out[g] = list.map((it) => ({ ...it, points: Math.round((t / list.length) * 100) / 100 })); continue; }
    const d = distFor(dist, g);
    const nums = list.filter((it) => it.kind === "数値").length, behs = list.length - nums;
    out[g] = list.map((it) => ({ ...it, points: Math.round(((it.kind === "数値" ? d.num / nums : d.beh / behs) || 0) * 100) / 100 }));
  }
  return out;
}

// 評価配分シートを書き直す
async function writeDist(sheets, dist) {
  if (!sheets.hasDist) await addSheets(CAREER_SHEET_ID, [DIST_SHEET]);
  const rows = distRows(dist);
  while (rows.length < sheets.distRowCount) rows.push(Array(rows[0].length).fill(""));
  await batchUpdate(CAREER_SHEET_ID, [{ range: `'${DIST_SHEET}'!A1:H${rows.length}`, values: rows }], "RAW");
}

// 1クラス分の項目（と配分）を差し替えて「評価項目」「評価配分」シートを書き直す（減った行は空欄で上書き）
async function saveItems(body) {
  const grade = String(body.grade || "");
  const list = validateItems(grade, body.items);
  const sheets = await loadSheets();
  if (sheets.setupNeeded) throw new Error("先に「評価シートを準備」を押してください");
  if (body.dist) {
    const dist = { ...sheets.dist, grades: { ...sheets.dist.grades }, depts: { ...sheets.dist.depts } };
    if (grade.startsWith(DEPT_PREFIX)) dist.depts[grade.slice(DEPT_PREFIX.length)] = validateDist("部門", body.dist).points;
    else if (grade !== COMMON_GRADE) dist.grades[grade] = validateDist("クラス", body.dist);
    await writeDist(sheets, dist);
    sheets.dist = dist;
  }
  const items = { ...sheets.items, [grade]: list };
  const ordered = Object.fromEntries(Object.keys(GRADE_LABELS).filter((g) => items[g]).map((g) => [g, items[g]]));
  for (const g of Object.keys(items)) if (!ordered[g]) ordered[g] = items[g]; // 一覧に無い等級の行も残す
  const rows = itemSheetRows(withPoints(ordered, sheets.dist));
  while (rows.length < sheets.itemRowCount) rows.push(Array(rows[0].length).fill(""));
  await batchUpdate(CAREER_SHEET_ID, [{ range: `'${ITEM_SHEET}'!A1:K${rows.length}`, values: rows }]);
}

async function resetItems() {
  const sheets = await loadSheets();
  if (sheets.setupNeeded) throw new Error("先に「評価シートを準備」を押してください");
  const rows = itemSheetRows(withPoints(DEFAULT_ITEMS, sheets.dist));
  while (rows.length < sheets.itemRowCount) rows.push(Array(rows[0].length).fill(""));
  await batchUpdate(CAREER_SHEET_ID, [{ range: `'${ITEM_SHEET}'!A1:K${rows.length}`, values: rows }]);
}

// ===== 上期の試算（社長・GMだけ）：自動で入る数字だけで、全員の月次評価の「数値」を試しに計算する =====
// 評価項目・自動の値は月次評価と同じ作り方（evalItems・autoValues・口コミ）。手入力・5段階・KDIは入れない
export function buildTrial({ model, np, sheets, monthKey }) {
  const membership = deptMembership(model, sheets.staffSettings, sheets.items);
  const nowKey = monthKeyOf(new Date(Date.now() + 9 * 3600 * 1000));
  const months = halfMonthKeys(monthKey).filter((k) => k <= nowKey);
  const people = [];
  for (const person of model.people) {
    if (!itemsFor(sheets.items, person.grade)) continue;
    const track = trackOf(sheets, person.key);
    const rows = months.map((key) => {
      const level = evalGradeAt(person, key);
      const pk = { ...person, clinics: clinicsAt(person, key), level, grade: trackGradeFor(level, track) };
      const its = evalItems(sheets, np, pk, membership.get(person.key) || [], kdiFor(sheets.kdi, person.key, pk.grade).items, person, key, model);
      if (!its) return null;
      const auto = withReviewAuto(autoValues(model, pk, key, np, laborBudgetsOf(sheets)), sheets, np, pk, key);
      return { month: key, grade: pk.grade, ...trialMonth(its, auto) };
    }).filter(Boolean);
    if (!rows.length) continue;
    const grade = rows[rows.length - 1].grade;
    people.push({ key: person.key, name: person.name, grade, clinics: person.clinics, months: rows, halfRate: trialHalf(rows) });
  }
  return { month: monthKey, months, people, summary: trialSummary(people), gradeLabels: GRADE_LABELS, error: np && np.error ? np.error : null };
}

// ===== キャリアコース・個人KDI・コース別給与 =====
function trackOf(sheets, key) {
  const t = sheets.tracks && sheets.tracks.get(key);
  return t ? t.track : "management";
}
// コースを決められる人：管理者・GM・BM・直属の上司（本人は不可）。G3以上の段の人だけ
function canSetTrack(model, viewer, isAdmin, person) {
  if (!canChooseTrack(person.grade)) return false;
  if (isAdmin) return true;
  if (!viewer.personKey || viewer.personKey === person.key) return false;
  if (viewer.grade === "G6" || viewer.grade === "G5") return true;
  const sup = superiorOf(model, person);
  return !!sup && sup.key === viewer.personKey;
}
async function setTrack({ model, viewer, isAdmin, staff, body, monthKey }) {
  const person = model.people.find((p) => p.key === normName(body.personKey));
  if (!person) throw new Error("スタッフが見つかりません");
  const level = evalGradeAt(person, monthKey);
  if (!canSetTrack(model, viewer, isAdmin, { ...person, grade: level })) throw new Error("コースを決められるのは、上司・BM・GM・管理者です（G3以上の人のみ）");
  if (!TRACKS[body.track]) throw new Error("コースが正しくありません");
  const sheets = await loadSheets();
  if (!sheets.hasTracks) {
    await addSheets(CAREER_SHEET_ID, [TRACK_SHEET]);
    await batchUpdate(CAREER_SHEET_ID, [{ range: `'${TRACK_SHEET}'!A1:E1`, values: [TRACK_HEADER] }], "RAW");
  }
  const row = [person.key, person.name, TRACKS[body.track], viewer.name || staff.name || "管理者", nowJst()];
  const existing = sheets.tracks.get(person.key);
  if (existing) await batchUpdate(CAREER_SHEET_ID, [{ range: `'${TRACK_SHEET}'!A${existing.row}:E${existing.row}`, values: [row] }], "RAW");
  else await appendRows(CAREER_SHEET_ID, `'${TRACK_SHEET}'!A:E`, [row]);
}
// 個人KDIの保存（body.reset ならコースの標準に戻す）。KDIを決められるのは評価する上司・管理者・GM
async function saveKdi({ model, viewer, isAdmin, staff, body, monthKey }) {
  const person = model.people.find((p) => p.key === normName(body.personKey));
  if (!person) throw new Error("スタッフが見つかりません");
  const pm = { ...person, clinics: clinicsAt(person, monthKey), grade: evalGradeAt(person, monthKey) };
  if (!(canEvaluate(model, viewer, isAdmin, pm) || viewer.grade === "G6")) throw new Error("KDIを決められるのは直属の上司・GM・管理者です");
  const sheets = await loadSheets();
  const list = body.reset ? [] : validateKdi(body.items);
  // マンダラの紐づけは、送られてこなければ同じIDのKDIが前に持っていたものを引き継ぐ
  const prev = (sheets.kdi.get(person.key) || []);
  const mandalaOf = (k) => k.mandala || ((prev.find((x) => x.id === k.id) || {}).mandala || "");
  if (!sheets.hasKdi) await addSheets(CAREER_SHEET_ID, [KDI_SHEET]);
  // この人の行を除いて、新しい行を足して書き直す（減った行は空欄で上書き）
  const keep = sheets.kdiRawRows.slice(1).filter((r) => normName((r && r[0]) || "") !== person.key && (r && r[0]));
  const by = viewer.name || staff.name || "管理者", now = nowJst();
  const rows = [KDI_HEADER, ...keep.map((r) => KDI_HEADER.map((_, i) => r[i] ?? "")),
    ...list.map((k) => [person.key, person.name, k.id, k.label, k.target, k.unit, k.direction, by, now, mandalaOf(k)])];
  while (rows.length < sheets.kdiRowCount) rows.push(Array(KDI_HEADER.length).fill(""));
  await batchUpdate(CAREER_SHEET_ID, [{ range: `'${KDI_SHEET}'!A1:J${rows.length}`, values: rows }], "RAW");
}
async function savePayTable(body) {
  const table = validatePayTable(body.payTable);
  const sheets = await loadSheets();
  if (!sheets.hasPay) await addSheets(CAREER_SHEET_ID, [PAY_SHEET]);
  await batchUpdate(CAREER_SHEET_ID, [{ range: `'${PAY_SHEET}'!A1:F${payRows(table).length}`, values: payRows(table) }], "RAW");
}

// 総評（半期の総合評価＋コメント）を確定して「総評」シートに残す
async function saveReview({ model, np, viewer, isAdmin, staff, body, monthKey }) {
  const person = model.people.find((p) => p.key === normName(body.personKey));
  if (!person) throw new Error("評価する人が見つかりません");
  const pm = { ...person, clinics: clinicsAt(person, monthKey), grade: evalGradeAt(person, monthKey) };
  if (!canEvaluate(model, viewer, isAdmin, pm)) throw new Error("総評を書けるのは直属の上司です");
  const sheets = await loadSheets();
  const payload = buildPayload({ model, np, viewer: { ...viewer, scope: "all" }, isAdmin: true, sheets, monthKey });
  const p = payload.people.find((x) => x.key === person.key);
  if (!p || p.overall.total === null) throw new Error("半期査定・月次評価のどちらも無いため、総合評価が出せません");
  const ov = p.overall, halfId = halfIdOf(monthKey);
  const row = [halfId, person.key, person.name, ov.assessment ?? "", ov.monthly ?? "", ov.total, ov.rank, ov.salary, ov.raise ?? 0, ov.position,
    String(body.comment || "").slice(0, 2000), viewer.name || staff.name || "管理者", nowJst()];
  if (!sheets.hasReviews) {
    await addSheets(CAREER_SHEET_ID, [REVIEW_SHEET]);
    await batchUpdate(CAREER_SHEET_ID, [{ range: `'${REVIEW_SHEET}'!A1:M1`, values: [REVIEW_HEADER] }], "RAW");
  }
  const existing = sheets.reviews.get(`${halfId}|${person.key}`);
  if (existing) await batchUpdate(CAREER_SHEET_ID, [{ range: `'${REVIEW_SHEET}'!A${existing.row}:M${existing.row}`, values: [row] }], "RAW");
  else await appendRows(CAREER_SHEET_ID, `'${REVIEW_SHEET}'!A:M`, [row]);
}

async function saveOverallRules(body) {
  const rules = validateOverallRules(body.rules);
  const sheets = await loadSheets();
  if (!sheets.hasRules) await addSheets(CAREER_SHEET_ID, [OVERALL_RULE_SHEET]);
  const rows = overallRuleRows(rules);
  while (rows.length < sheets.ruleRowCount) rows.push(["", "", "", "", ""]);
  await batchUpdate(CAREER_SHEET_ID, [{ range: `'${OVERALL_RULE_SHEET}'!A1:E${rows.length}`, values: rows }], "RAW");
}

async function save({ model, np, viewer, isAdmin, staff, body }) {
  const monthKey = String(body.month || "");
  if (!parseMonthKey(monthKey)) throw new Error("対象月が正しくありません");
  const person = model.people.find((p) => p.key === normName(body.personKey));
  if (!person) throw new Error("評価する人が見つかりません");
  const sheets = await loadSheets();
  if (sheets.setupNeeded) throw new Error("先に管理者が「評価シートを準備」を押してください");
  const pm = { ...person, clinics: clinicsAt(person, monthKey), grade: trackGradeFor(evalGradeAt(person, monthKey), trackOf(sheets, person.key)) };
  const items = evalItems(sheets, np, pm, deptMembership(model, sheets.staffSettings, sheets.items).get(person.key) || [], kdiFor(sheets.kdi, person.key, pm.grade).items, person, monthKey, model);
  if (!items) throw new Error(`${pm.grade || "等級なし"} の評価項目がありません`);
  if (!canEvaluate(model, viewer, isAdmin, pm)) throw new Error("この人を評価できるのは直属の上司です");

  const auto = withReviewAuto(autoValues(model, pm, monthKey, np, laborBudgetsOf(sheets)), sheets, np, pm, monthKey);
  const values = {}, scores = {};
  for (const it of items) {
    if (isNumericKind(it.kind)) {
      if (it.auto && auto[it.auto] !== undefined) { values[it.id] = auto[it.auto]; continue; }
      const raw = body.values && body.values[it.id];
      if (raw === "" || raw === null || raw === undefined) continue;
      const v = Number(String(raw).replace(/[,，%％円¥\s]/g, ""));
      if (!Number.isFinite(v) || v < 0) throw new Error(`「${it.label}」は数字で入力してください`);
      values[it.id] = v;
    } else {
      const s = Number(body.scores && body.scores[it.id]);
      if (s) {
        if (!Number.isInteger(s) || s < 1 || s > 5) throw new Error(`「${it.label}」は1〜5で評価してください`);
        scores[it.id] = s;
      }
    }
  }
  const existing = sheets.records.get(`${monthKey}|${person.key}`) || null;
  const evaluator = viewer.name || staff.name || "管理者";
  const { updates, appends } = buildRecordRows({ monthKey, person: pm, items, values, scores, comment: String(body.comment || "").slice(0, 1000), evaluator, now: nowJst(), existing });
  if (updates.length) await batchUpdate(CAREER_SHEET_ID, updates.map((u) => ({ range: `'${RECORD_SHEET}'!A${u.row}:M${u.row}`, values: [u.values] })));
  if (appends.length) await appendRows(CAREER_SHEET_ID, `'${RECORD_SHEET}'!A:M`, appends);
}

export default async function handler(req, res) {
  // /api/mandala もこの関数で受ける（Vercelの無料プランは関数が12個までのため。vercel.json で振り替え）
  if (req.query && req.query.__mandala) return mandalaHandler(req, res);
  if (req.query && req.query.__manual) return manualHandler(req, res); // /api/manual も同じ理由で
  if (req.query && req.query.__nailsheets) return nailSheetsHandler(req, res);
  if (req.query && req.query.__reviews) return (await import("../lib/reviews-api.js")).reviewsHandler(req, res); // 院別口コミ管理・全社ダッシュボード // /api/nail-sheets（巻き爪分析表のスプレッドシート）も同じ理由で
  if (req.query && req.query.__freepass) return (await import("../lib/freepass-explain-api.js")).freepassExplainHandler(req, res); // /api/freepass-explain（事前アンケートのAI説明文）も同じ理由で
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "GET・POSTのみ対応しています" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  const staff = await authenticate(req, res);
  if (!staff) return;
  const isAdmin = staff.role === "admin";

  let model, np;
  try {
    model = await loadModel(req.query && req.query.refresh === "1");
    np = await loadNewPatients(model, req.query && req.query.refresh === "1");
  } catch (e) {
    res.status(500).json({ error: e.message || String(e) });
    return;
  }
  const viewer = resolveViewer(model, staff);
  if (!viewer) return viewerNotFound(res, staff);

  const body = req.body || {};
  let monthKey = (req.method === "POST" ? body.month : req.query && req.query.month) || monthKeyOf(new Date(Date.now() + 9 * 3600 * 1000));
  if (!parseMonthKey(monthKey)) monthKey = monthKeyOf(new Date());
  if (req.query && req.query.__trial) {
    if (!(isAdmin || viewer.scope === "all")) { res.status(403).json({ error: "上期の試算は社長・GMだけが見られます" }); return; }
    try {
      res.status(200).json(buildTrial({ model, np, sheets: await loadSheets(), monthKey }));
    } catch (e) {
      res.status(500).json({ error: e.message || String(e) });
    }
    return;
  }

  try {
    if (req.method === "POST") {
      if (body.action === "setup") {
        if (!isAdmin) { res.status(403).json({ error: "評価シートの準備は管理者のみ可能です" }); return; }
        await setup();
      } else if (body.action === "saveEvent" || body.action === "deleteEvent") {
        if (!(isAdmin || viewer.grade === "G6")) { res.status(403).json({ error: "全社イベントの登録は社長・GMのみ可能です" }); return; }
        if (body.action === "saveEvent") await saveEvent({ model, viewer, staff, body });
        else await deleteEvent({ model, body });
        model = await loadModel(true);
      } else if (body.action === "saveDeptMembers") {
        if (!(isAdmin || viewer.grade === "G6")) { res.status(403).json({ error: "部門の担当者の設定は社長・GMのみ可能です" }); return; }
        await saveDeptMembers({ model, body });
      } else if (body.action === "setCandidate") {
        await setCandidate({ model, viewer, isAdmin, staff, body });
      } else if (body.action === "resetItems") {
        if (!isAdmin) { res.status(403).json({ error: "初期値に戻すのは管理者のみ可能です" }); return; }
        await resetItems();
      } else if (body.action === "saveItems") {
        if (!(isAdmin || viewer.grade === "G6")) { res.status(403).json({ error: "評価項目の編集は管理者・GMのみ可能です" }); return; }
        await saveItems(body);
      } else if (body.action === "setTrack") {
        await setTrack({ model, viewer, isAdmin, staff, body, monthKey });
      } else if (body.action === "saveKdi") {
        await saveKdi({ model, viewer, isAdmin, staff, body, monthKey });
      } else if (body.action === "savePayTable") {
        if (!(isAdmin || viewer.grade === "G6")) { res.status(403).json({ error: "コース別給与の変更は社長・GMのみ可能です" }); return; }
        await savePayTable(body);
      } else if (body.action === "saveReview") {
        await saveReview({ model, np, viewer, isAdmin, staff, body, monthKey });
      } else if (body.action === "saveOverallRules") {
        if (!(isAdmin || viewer.grade === "G6")) { res.status(403).json({ error: "総合評価の基準の変更は社長・GMのみ可能です" }); return; }
        await saveOverallRules(body);
      } else if (body.action === "save") {
        await save({ model, np, viewer, isAdmin, staff, body });
      } else {
        res.status(400).json({ error: "action が正しくありません" });
        return;
      }
    }
    const sheets = await loadSheets();
    res.status(200).json(buildPayload({ model, np, viewer, isAdmin, sheets, monthKey }));
  } catch (e) {
    res.status(req.method === "POST" ? 400 : 500).json({ error: e.message || String(e) });
  }
}

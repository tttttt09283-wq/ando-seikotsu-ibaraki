// /manual に出す評価の数字を、月次評価と同じにする（評価項目シート → 口コミの評価の変更 → 個人売上は貢献度）
// ・個人売上：点数に入らない貢献度（参考）。自院の売上予算 ＝ 院の人件費×1.15×3
// ・口コミ：適用開始年月からは、副院長・院長の「自院口コミ獲得目標達成率」（前月の自院新患数×30%）
// ・マニュアルの説明文の「目標：…」は、評価項目の目標にそろえる（数字を2か所に書かない）
import { applyReviewPolicy, withContribution, withClinicVisitsItems, LABOR_BUDGET_TEXT } from "./evaluation.js";
import { CLINIC_VISITS_ID, KARTE_FREQUENCY } from "./clinic-visits.js";
import { CLINIC_REVIEW_ITEM_ID, REVIEW_GRADES, policyAppliesTo, reviewPolicy } from "./reviews.js";
import "../hq/ehms-calc.js";
const EHMS = globalThis.EHMS;

export const man = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return "-";
  return n >= 10000 && n % 1000 === 0 ? `${(n / 10000).toLocaleString("ja-JP")}万円` : `${Math.round(n).toLocaleString("ja-JP")}円`;
};
const PER_MONTH_UNITS = ["名", "件", "円", "人", "回", "時間"];

// 評価項目の目標の書き方（月次評価の画面と同じ値）
export function targetTextOf(it) {
  if (!it) return "";
  if (it.targetText) return it.targetText;
  if (it.target === null || it.target === undefined) return "";
  const v = it.unit === "円" ? man(it.target) : `${Number(it.target).toLocaleString("ja-JP")}${it.unit || ""}`;
  return `${PER_MONTH_UNITS.includes(it.unit) ? "月" : ""}${v}${it.direction || ""}`;
}

// クラスの個人売上の目標の説明（スタッフは勤続の段階）
export function productivityText(grade, settings) {
  const cls = EHMS.productivityClass({ grade });
  if (!cls) return null;
  const s = EHMS.productivitySettings(settings);
  if (cls === "manager" || cls === "sub_manager") return `月${man(s[cls])}（クラス別の個人生産性：${cls === "manager" ? "院長" : "副院長"}）`;
  if (/^S[1-3]$/.test(cls)) return `月${man(s.special[cls].target)}（クラス別の個人生産性：スペシャリスト${cls}）`;
  const label = (from) => (from <= 12 ? `${from}か月目〜` : `${Math.ceil(from / 12)}年目〜`);
  const steps = s.staff_steps.map((x) => `${label(x.from)} ${man(x.from <= 12 ? Math.min(x.target, s.first_year_cap) : x.target)}`).join("／");
  return `勤続で段階（入社した月＝1か月目）：${steps}。1年目は${man(s.first_year_cap)}が上限`;
}

// その月（ふつうは今月）の評価項目。口コミの変更と、個人売上の目標の説明を入れる
export function itemsForManual(items, { monthKey, reviewPolicy: policy, productivity }) {
  const src = withClinicVisitsItems(applyReviewPolicy(items, monthKey, policy), monthKey);
  const rate = reviewPolicy(policy).rate_pct;
  const out = {};
  for (const [g, list] of Object.entries(src || {})) {
    // 個人売上は点数に入らない貢献度（参考）。自院の売上予算達成率の予算は 院の人件費×1.15×3（月次評価と同じ）
    out[g] = withContribution(list).map((it) => {
      if (it.auto === "clinic_budget") return { ...it, targetText: `100%以上（${LABOR_BUDGET_TEXT}）` };
      if (it.id === CLINIC_VISITS_ID) return { ...it, targetText: `院のカルテ枚数 × ${KARTE_FREQUENCY}回（月）以上（院全体の延べ対応人数）` };
      if (it.id === CLINIC_REVIEW_ITEM_ID) return { ...it, targetText: `前月の自院新患数×${rate}%の件数を獲得（達成率100%）` };
      // 数字の目標は、札も説明文も同じ書き方にする（例：月20万円以上）
      return it.target !== null && it.target !== undefined ? { ...it, targetText: targetTextOf(it) } : it;
    });
  }
  return out;
}

// 説明文の最初の「目標：…」を、評価項目の目標にそろえる（「目標：」が無い説明は変えない）
export function syncBodyTarget(body, it, title = "") {
  const t = targetTextOf(it);
  if (!t || !body || !/目標：/.test(body)) return body;
  // 題名と評価項目の名前が同じ（または含む）なら、名前は付けない
  const same = it.label && title && (title.includes(it.label) || it.label.includes(title));
  if (same) return String(body).replace(/目標：[^。（(\n]*/, `目標：${t}`);
  // 数字の部分（「。」「（」の前まで）だけを置き換える。後ろのかっこ書き・文は残す
  return String(body).replace(/目標：[^。（(\n]*/, `目標：${it.label ? `${it.label} ` : ""}${t}`);
}

// 口コミの評価の変更の月からは、マニュアルの「口コミ」の項目のつながりも変える：
// 副院長・院長 → 自院口コミ獲得目標達成率、それ以外のクラス → 評価項目なし（行動の基準）
export function manualForMonth(manual, { monthKey, reviewPolicy: policy }) {
  // 個人売上は点数に入らない（貢献度）ので、マニュアルの個人売上の項目は自院の売上予算達成率につなぐ
  // 自院の人件費率も同じ（院の予算が人件費から決まるため、予算達成率にまとめた）
  manual = manual.map((m) => (m.evalId === "personal_sales" || m.evalId === "clinic_labor" ? { ...m, evalId: "clinic_budget" } : m));
  // 院長の「院の平均通院回数（6回への指導）」は「院の対応人数」（カルテ枚数×6回）に置き換えた
  manual = manual.map((m) => (m.evalId === "avg_visits" ? { ...m, evalId: CLINIC_VISITS_ID } : m));
  if (!policyAppliesTo(policy, monthKey)) return manual;
  return manual.map((m) => {
    if (m.id === "g4_reviews" && !m.evalId) return { ...m, evalId: CLINIC_REVIEW_ITEM_ID };
    if (m.evalId !== "reviews") return m;
    return { ...m, evalId: REVIEW_GRADES.includes(m.grade) ? CLINIC_REVIEW_ITEM_ID : "" };
  });
}

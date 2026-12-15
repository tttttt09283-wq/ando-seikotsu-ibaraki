// 院別の口コミ獲得（2027年1月〜の評価制度）
//
// ・口コミは個人の成果ではなく院全体の成果。数値評価の対象は G3 副院長・チーフ と G4 院長 だけ（自院口コミ獲得目標達成率）
// ・当月の目標件数 ＝ 前月の自院新患数 × 30%（小数点以下は切り上げ）。新患数は「あんど新規集客シート」（月次評価の「自院の新患数」と同じ）
// ・当月の獲得件数 ＝ 当月末の口コミ件数（累計）− 前月末の口コミ件数（累計）。件数は院別口コミ管理画面で月1回入力
// ・評価に使う達成率は100%が上限。画面の達成率は100%を超えて表示してよい
// ・前月の新患が0名 → 評価の対象外（その項目を満点の分母から外す）。前月の新患数が無い → 「前月実績未入力」（0名として扱わない）
// ・口コミは患者様の自由意思。投稿の強制・高評価の指定・投稿への特典は行わない
// 計算はここに集め、画面・評価で同じ関数を使う（テスト：test/reviews.test.js）

export const REVIEW_CLINICS = ["枚方", "田口山", "津田", "交野", "茨木", "大和田", "香里園"];
export const REVIEW_GRADES = ["G3", "G4"]; // 口コミを数値評価するクラス
export const DEFAULT_REVIEW_POLICY = { start_month: "2027-01", rate_pct: 30 };
export const REVIEW_RULE_TEXT = "口コミは患者様の自由意思に基づくものです。投稿の強制、高評価（星の数など）の指定、投稿に対する特典の提供は行いません。";
export const CLINIC_REVIEW_ITEM_ID = "clinic_review_rate";

const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ""));

// 管理者が決める設定（適用開始年月・新患数に対する割合）。おかしな値は既定値に戻す
export function reviewPolicy(raw) {
  const r = raw || {};
  const pct = Number(r.rate_pct);
  return {
    start_month: isMonth(r.start_month) ? r.start_month : DEFAULT_REVIEW_POLICY.start_month,
    rate_pct: Number.isFinite(pct) && pct > 0 && pct <= 100 ? pct : DEFAULT_REVIEW_POLICY.rate_pct,
  };
}
export const policyAppliesTo = (policy, monthKey) => isMonth(monthKey) && monthKey >= reviewPolicy(policy).start_month;

export function shiftMonthKey(key, d) {
  const [y, m] = String(key).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + d, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
}

// 目標件数：前月新患数 × 割合 を切り上げ。未入力（null）は null、0名は 0
export function reviewTarget(newPatientsPrev, ratePct = DEFAULT_REVIEW_POLICY.rate_pct) {
  if (newPatientsPrev === null || newPatientsPrev === undefined || !Number.isFinite(Number(newPatientsPrev))) return null;
  const n = Math.max(0, Math.round(Number(newPatientsPrev)));
  return Math.ceil((n * ratePct) / 100); // 整数の掛け算のあとで割る（20×30÷100＝6 がずれない）
}

// totals: { "YYYY-MM": 月末の累計件数 }。当月の獲得件数（前月末か当月末が無ければ null）
export function monthGain(totals, monthKey) {
  const cur = totals ? totals[monthKey] : undefined, prev = totals ? totals[shiftMonthKey(monthKey, -1)] : undefined;
  if (cur === undefined || cur === null || prev === undefined || prev === null) return null;
  return cur - prev;
}
// その月までの最新の累計件数
export function cumulativeAt(totals, monthKey) {
  const keys = Object.keys(totals || {}).filter((k) => k <= monthKey).sort();
  return keys.length ? totals[keys[keys.length - 1]] : null;
}

// 進捗の色：100%以上 緑・70%以上 黄・70%未満 赤・未入力や対象外 灰
export function rateColor(rate) {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return "gray";
  return rate >= 1 ? "green" : rate >= 0.7 ? "yellow" : "red";
}

// 1つの院・1か月の状況
export function clinicReviewMonth({ monthKey, newPatientsPrev, totals, ratePct = DEFAULT_REVIEW_POLICY.rate_pct }) {
  const prevMonth = shiftMonthKey(monthKey, -1);
  const target = reviewTarget(newPatientsPrev, ratePct);
  const actual = monthGain(totals, monthKey);
  const base = { month: monthKey, prevMonth, newPatientsPrev: target === null ? null : Number(newPatientsPrev), target, actual, cumulative: cumulativeAt(totals, monthKey) };
  if (target === null) return { ...base, status: "missing_new", displayRate: null, evalRate: null, remaining: null, color: "gray", label: "前月実績未入力" };
  if (target === 0) return { ...base, status: "excluded", displayRate: null, evalRate: null, remaining: 0, color: "gray", label: "評価対象外（前月の新患0名）" };
  if (actual === null) return { ...base, status: "missing_count", displayRate: null, evalRate: null, remaining: null, color: "gray", label: totals && totals[monthKey] !== undefined ? "前月末の口コミ件数が未入力" : "当月末の口コミ件数が未入力" };
  const displayRate = actual / target;
  const evalRate = Math.max(0, Math.min(1, displayRate));
  const remaining = Math.max(0, target - actual);
  return { ...base, status: "ok", displayRate, evalRate, remaining, color: rateColor(displayRate), label: remaining ? `あと${remaining}件` : "達成" };
}

// 兼務（複数の院）の院長・副院長：対象外の院を除いて目標・実績を合計する。1つでも未入力があれば未入力
export function combineClinicReviews(list) {
  const items = (list || []).filter(Boolean);
  if (!items.length) return { status: "missing_new", label: "前月実績未入力", color: "gray", target: null, actual: null, evalRate: null, displayRate: null, clinics: [] };
  const missing = items.find((x) => x.status === "missing_new" || x.status === "missing_count");
  if (missing) return { ...missing, clinics: items };
  const active = items.filter((x) => x.status === "ok");
  if (!active.length) return { ...items[0], status: "excluded", label: "評価対象外（前月の新患0名）", clinics: items };
  const target = active.reduce((a, x) => a + x.target, 0), actual = active.reduce((a, x) => a + x.actual, 0);
  const displayRate = actual / target, remaining = Math.max(0, target - actual);
  return { status: "ok", target, actual, displayRate, evalRate: Math.max(0, Math.min(1, displayRate)), remaining, color: rateColor(displayRate), label: remaining ? `あと${remaining}件` : "達成", clinics: items };
}

// 全院の合計：達成率は「実績の合計 ÷ 目標の合計」（院ごとの率の平均にはしない）。目標・実績がそろった院だけを合計する
export function companyReviewTotal(list) {
  const ok = (list || []).filter((x) => x && x.status === "ok");
  const target = ok.reduce((a, x) => a + x.target, 0), actual = ok.reduce((a, x) => a + x.actual, 0);
  const newPatients = (list || []).reduce((a, x) => a + (x && x.newPatientsPrev ? x.newPatientsPrev : 0), 0);
  const rate = target ? actual / target : null;
  return {
    newPatientsPrev: newPatients, target, actual, displayRate: rate, remaining: Math.max(0, target - actual), color: rateColor(rate),
    counted: ok.length, missing: (list || []).filter((x) => x && (x.status === "missing_new" || x.status === "missing_count")).length,
    excluded: (list || []).filter((x) => x && x.status === "excluded").length,
  };
}

// 院別の口コミ：データの読み書き（Supabase。サービスキーで読むのでサーバーだけが使う）
//   clinic_review_counts … 院・月ごとの月末の口コミ件数（累計）
//   ehms_settings の review_policy … 適用開始年月・新患数に対する割合（社長・GMが画面から変更）
// 新患数は「あんど新規集客シート」（loadNewPatients の byClinic）を使う
import { REVIEW_CLINICS, clinicReviewMonth, combineClinicReviews, reviewPolicy, shiftMonthKey } from "./reviews.js";

const SUPABASE_URL = "https://dctlirxcwitcupaewiyt.supabase.co";
const key = () => {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw new Error("サーバー側に SUPABASE_SERVICE_ROLE_KEY が設定されていません");
  return k;
};
async function rest(path, opt = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: opt.method || "GET",
    headers: { apikey: key(), Authorization: `Bearer ${key()}`, "Content-Type": "application/json", ...(opt.headers || {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  const text = await r.text();
  const json = text ? JSON.parse(text) : null;
  if (!r.ok) throw new Error((json && (json.message || json.error)) || `HTTP ${r.status}`);
  return json;
}

// { policy, totals: { 院: { "YYYY-MM": 件数 } }, rows: [記録], error }
export async function loadReviewData() {
  try {
    const [settings, rows] = await Promise.all([
      rest("ehms_settings?key=eq.review_policy&select=value"),
      rest("clinic_review_counts?select=clinic,month,review_total,recorded_on,memo,updated_by,created_by,updated_at&order=month.asc"),
    ]);
    const totals = Object.fromEntries(REVIEW_CLINICS.map((c) => [c, {}]));
    for (const r of rows || []) if (totals[r.clinic]) totals[r.clinic][String(r.month).slice(0, 7)] = r.review_total;
    return { policy: reviewPolicy(settings && settings[0] && settings[0].value), totals, rows: rows || [], error: null };
  } catch (e) {
    return { policy: reviewPolicy(null), totals: Object.fromEntries(REVIEW_CLINICS.map((c) => [c, {}])), rows: [], error: `口コミの記録を読み込めませんでした（${e.message}）` };
  }
}

// 院の前月の新患数（新規集客シート）。その月の行が1つも無ければ null（未入力。0名とは扱わない）
export function newPatientsOf(np, clinic, monthKey) {
  const st = np && np.byClinic && np.byClinic.get(clinic) && np.byClinic.get(clinic)[monthKey];
  return st ? st.count : null;
}

export function clinicReview(data, np, clinic, monthKey) {
  return { clinic, ...clinicReviewMonth({ monthKey, newPatientsPrev: newPatientsOf(np, clinic, shiftMonthKey(monthKey, -1)), totals: (data.totals || {})[clinic] || {}, ratePct: data.policy.rate_pct }) };
}
// 院長・副院長（兼務は合計）
export function reviewForClinics(data, np, clinics, monthKey) {
  return combineClinicReviews((clinics || []).filter((c) => REVIEW_CLINICS.includes(c)).map((c) => clinicReview(data, np, c, monthKey)));
}

export async function saveReviewCount({ clinic, month, total, recordedOn, memo, by }) {
  await rest("clinic_review_counts?on_conflict=clinic,month", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: { clinic, month: `${month}-01`, review_total: total, recorded_on: recordedOn || null, memo: memo || null, created_by: by, updated_by: by, updated_at: new Date().toISOString() },
  });
}
export async function saveReviewPolicy(policy, by) {
  await rest("ehms_settings?on_conflict=key", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: { key: "review_policy", value: policy, updated_by: by },
  });
}

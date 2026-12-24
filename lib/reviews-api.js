// /api/evaluation?__reviews=1 … 院別口コミ管理・全社ダッシュボード（関数の数を12以内に保つため、評価の関数で受ける）
//
//   GET  ?__reviews=1&month=YYYY-MM          … 見られる院の、その月の状況・月別推移（12か月）・全院合計（社長・GM・BM）
//   POST { action: "saveCount", clinic, month, total, recordedOn, memo } … 月末の口コミ件数（累計）を記録
//   POST { action: "savePolicy", start_month, rate_pct }                 … 適用開始年月・割合（社長・GMだけ）
//   POST { action: "saveKarte", clinic, month, count, memo }              … 月末のカルテ枚数（院の対応人数の目標＝カルテ枚数×6回）
//
// 見られる院：社長・GM＝全院、BM＝担当エリア、それ以外＝自分の院
// 記録できる人：社長・GM・BM（担当の院）・院長と副院長（自分の院）
import { resolveViewer } from "./incentive-calc.js";
import { loadModel, loadNewPatients, authenticate, viewerNotFound } from "./incentive-data.js";
import { REVIEW_CLINICS, REVIEW_RULE_TEXT, companyReviewTotal, reviewPolicy, shiftMonthKey } from "./reviews.js";
import { loadReviewData, clinicReview, saveReviewCount, saveReviewPolicy, newPatientsOf, karteOf, saveKarteCount } from "./reviews-data.js";
import { clinicVisitsStatus, KARTE_FREQUENCY, CLINIC_VISITS_TEXT } from "./clinic-visits.js";

const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ""));
const thisMonth = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);

export function reviewAccess(viewer, isAdmin) {
  const top = isAdmin || viewer.scope === "all";
  const clinics = top ? [...REVIEW_CLINICS] : REVIEW_CLINICS.filter((c) => (viewer.clinics || []).includes(c));
  const canEdit = (clinic) => clinics.includes(clinic) && (top || viewer.scope === "block" || ["G3", "G4"].includes(viewer.grade));
  return { top, dashboard: top || viewer.scope === "block", clinics, canEdit, canEditPolicy: top };
}

export function buildReviewPayload({ data, np, access, monthKey, model }) {
  const npError = np && np.error ? np.error : null;
  const months = Array.from({ length: 12 }, (_, i) => shiftMonthKey(monthKey, i - 11));
  const clinics = access.clinics.map((clinic) => {
    const cur = clinicReview(data, np, clinic, monthKey);
    const history = months.map((m) => {
      const r = clinicReview(data, np, clinic, m);
      return { month: m, target: r.target, actual: r.actual, cumulative: r.cumulative, displayRate: r.displayRate, status: r.status, newPatients: newPatientsOf(np, clinic, m) };
    });
    const rows = data.rows.filter((r) => r.clinic === clinic).map((r) => ({ month: String(r.month).slice(0, 7), total: r.review_total, recordedOn: r.recorded_on, memo: r.memo, by: r.updated_by || r.created_by }));
    // 院の対応人数：目標 ＝ カルテ枚数 × 6回、実績 ＝ 院のスタッフの延べ対応人数
    const visitsAt = (m) => clinicVisitsStatus({ model, clinics: [clinic], monthKey: m, karteOf: (c) => karteOf(data, c, m) });
    const visits = { ...visitsAt(monthKey), history: months.map((m) => ({ month: m, ...visitsAt(m) })),
      records: (data.karteRows || []).filter((r) => r.clinic === clinic).map((r) => ({ month: String(r.month).slice(0, 7), count: r.karte_count, memo: r.memo, by: r.updated_by || r.created_by })).slice(-24) };
    return { ...cur, canEdit: access.canEdit(clinic), history, records: rows.slice(-24), visits };
  });
  const total = access.dashboard ? companyReviewTotal(clinics) : null;
  const totalHistory = access.dashboard ? months.map((m) => ({ month: m, ...companyReviewTotal(clinics.map((c) => ({ ...c.history.find((h) => h.month === m), newPatientsPrev: null }))) })) : null;
  return {
    month: monthKey, policy: data.policy, applies: monthKey >= data.policy.start_month, rule: REVIEW_RULE_TEXT,
    dashboard: access.dashboard, canEditPolicy: access.canEditPolicy, clinics, total, totalHistory, error: data.error, npError,
    karteFrequency: KARTE_FREQUENCY, visitsRule: CLINIC_VISITS_TEXT, karteError: data.karteError || null,
  };
}

export async function reviewsHandler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") { res.status(405).json({ error: "GET・POSTのみ対応しています" }); return; }
  const staff = await authenticate(req, res);
  if (!staff) return;
  try {
    const model = await loadModel(req.query && req.query.refresh === "1");
    const viewer = resolveViewer(model, staff);
    if (!viewer) return viewerNotFound(res, staff);
    const access = reviewAccess(viewer, staff.role === "admin");
    const body = req.body || {};
    const by = viewer.name || staff.name || "不明";
    if (req.method === "POST") {
      if (body.action === "saveCount") {
        const clinic = String(body.clinic || "");
        if (!access.canEdit(clinic)) { res.status(403).json({ error: "この院の口コミ件数を記録できるのは、院長・副院長・担当のBM・GM・社長です" }); return; }
        if (!isMonth(body.month)) throw new Error("月を正しく選んでください");
        const total = Number(String(body.total ?? "").replace(/[,，\s件]/g, ""));
        if (!Number.isInteger(total) || total < 0 || total > 100000) throw new Error("口コミ件数は0以上の整数で入れてください");
        const recordedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(body.recordedOn || "")) ? body.recordedOn : null;
        await saveReviewCount({ clinic, month: body.month, total, recordedOn, memo: String(body.memo || "").slice(0, 200), by });
      } else if (body.action === "saveKarte") {
        const clinic = String(body.clinic || "");
        if (!access.canEdit(clinic)) { res.status(403).json({ error: "この院のカルテ枚数を記録できるのは、院長・副院長・担当のBM・GM・社長です" }); return; }
        if (!isMonth(body.month)) throw new Error("月を正しく選んでください");
        const count = Number(String(body.count ?? "").replace(/[,，\s枚]/g, ""));
        if (!Number.isInteger(count) || count < 0 || count > 100000) throw new Error("カルテ枚数は0以上の整数で入れてください");
        await saveKarteCount({ clinic, month: body.month, count, memo: String(body.memo || "").slice(0, 200), by });
      } else if (body.action === "savePolicy") {
        if (!access.canEditPolicy) { res.status(403).json({ error: "設定を変えられるのは社長・GMです" }); return; }
        if (!isMonth(body.start_month)) throw new Error("適用開始年月を正しく選んでください");
        const policy = reviewPolicy({ start_month: body.start_month, rate_pct: body.rate_pct });
        await saveReviewPolicy(policy, by);
      } else { res.status(400).json({ error: "action が正しくありません" }); return; }
    }
    const monthKey = isMonth(body.month || (req.query && req.query.month)) ? (body.month || req.query.month) : thisMonth();
    const [data, np] = await Promise.all([loadReviewData(), loadNewPatients(model, req.query && req.query.refresh === "1")]);
    res.status(200).json(buildReviewPayload({ data, np, access, monthKey, model }));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || String(e) });
  }
}

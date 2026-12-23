// 月次評価の「院の予算」：院の人件費 ×1.15（社保分）× 3 ＋ 巻き爪などの上乗せ（人ごとに30〜50万円）。計算は hq/ehms-calc.js の laborBudget。
// 人件費は本部システムの人件費台帳（hq_private_docs の labor：1人ずつの給与の平均・所属院）を院ごとに合計する。
// 台帳は給与の機密なので、サーバーで院ごとの予算（合計）にしてから使い、1人ずつの金額は画面に送らない。
// 所属院が空の人（本部など）はどの院にも入れない。読めないときは null（台帳の予算のまま評価する）。
import "../hq/ehms-calc.js";
import { canonClinic } from "./incentive-calc.js";
const EHMS = globalThis.EHMS;
const SUPABASE_URL = "https://dctlirxcwitcupaewiyt.supabase.co";
const CACHE_MS = 60 * 1000;
let cache = null;

export const LABOR_SOCIAL_RATE = 0.15;
export const LABOR_MULTIPLE = 3;

// 巻き爪など、人ごとの上乗せ（ehms_employees.productivity_add・30〜50万円）を所属院の予算に足す
// employees：[{ productivity_add, store_id, active }]、stores：[{ id, name }] → { 院: 上乗せの合計 }
export const ADD_MIN = 300000, ADD_MAX = 500000;
export function clinicBudgetAdds(employees, stores) {
  const nameOf = Object.fromEntries((stores || []).map((s) => [s.id, canonClinic(s.name)]));
  const adds = {};
  for (const e of employees || []) {
    const v = Number(e && e.productivity_add);
    const c = nameOf[e && e.store_id];
    if (!c || !Number.isFinite(v) || v <= 0 || (e.active === false)) continue;
    adds[c] = (adds[c] || 0) + Math.round(v);
  }
  return adds;
}
// 院の予算 ＋ 上乗せ。予算が無い院（人件費台帳に人がいない）には足さない
export function withBudgetAdds(budgets, adds) {
  if (!budgets) return budgets;
  const out = { ...budgets };
  for (const [c, a] of Object.entries(adds || {})) if (out[c] !== undefined && out[c] !== null) out[c] += a;
  return out;
}

// doc：hq_private_docs の labor の data（{ people: [{ name, clinic, avg }] }）→ { budgets: { 院: 予算 }, labor: { 院: 人件費 }, people: { 院: 人数 } }
export function clinicLaborBudgets(doc, { socialRate = LABOR_SOCIAL_RATE, multiple = LABOR_MULTIPLE } = {}) {
  const labor = {}, people = {};
  for (const p of (doc && doc.people) || []) {
    const c = canonClinic(p && p.clinic);
    const v = Number(p && p.avg);
    if (!c || !Number.isFinite(v) || v <= 0) continue;
    labor[c] = (labor[c] || 0) + v;
    people[c] = (people[c] || 0) + 1;
  }
  const budgets = {};
  for (const [c, l] of Object.entries(labor)) budgets[c] = EHMS.laborBudget({ labor: l, socialRate, multiple }).value;
  return { budgets, labor, people };
}

export async function loadLaborBudgets(force) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let data;
  try {
    if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY がありません");
    const get = (path) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const [r, er, sr] = await Promise.all([get("hq_private_docs?key=eq.labor&select=data"), get("ehms_employees?select=productivity_add,store_id,active&productivity_add=gt.0"), get("ehms_stores?select=id,name")]);
    if (!r.ok) throw new Error(`hq_private_docs（HTTP ${r.status}）`);
    const rows = await r.json();
    const doc = rows && rows[0] && rows[0].data;
    if (!doc) throw new Error("人件費台帳がありません");
    const base = clinicLaborBudgets(doc).budgets;
    // 巻き爪などの上乗せ（読めなければ上乗せなしで続ける）
    const adds = er.ok && sr.ok ? clinicBudgetAdds(await er.json(), await sr.json()) : {};
    // 店舗数（人件費台帳に人がいる院の数）：会社の人件費率の目安（10店舗まで40〜45%、11店舗から45〜50%）に使う
    data = { budgets: withBudgetAdds(base, adds), base, adds, stores: Object.keys(base).length, error: null };
  } catch (e) {
    data = { budgets: null, stores: null, error: `院の予算（人件費×1.15×3）を計算できませんでした（${e.message}）。台帳の予算で評価しています` };
  }
  cache = { at: Date.now(), data };
  return data;
}

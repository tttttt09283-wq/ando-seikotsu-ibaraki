// 月次評価の「院の予算」：院の人件費 ×1.15（社保分）× 3（計算は hq/ehms-calc.js の laborBudget）。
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
    const r = await fetch(`${SUPABASE_URL}/rest/v1/hq_private_docs?key=eq.labor&select=data`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) throw new Error(`hq_private_docs（HTTP ${r.status}）`);
    const rows = await r.json();
    const doc = rows && rows[0] && rows[0].data;
    if (!doc) throw new Error("人件費台帳がありません");
    const b = clinicLaborBudgets(doc).budgets;
    // 店舗数（人件費台帳に人がいる院の数）：会社の人件費率の目安（10店舗まで40〜45%、11店舗から45〜50%）に使う
    data = { budgets: b, stores: Object.keys(b).length, error: null };
  } catch (e) {
    data = { budgets: null, stores: null, error: `院の予算（人件費×1.15×3）を計算できませんでした（${e.message}）。台帳の予算で評価しています` };
  }
  cache = { at: Date.now(), data };
  return data;
}

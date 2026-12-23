// 月次評価で使う「クラス別の個人生産性」の入力：EHMS の設定（ehms_settings の productivity）と、
// スタッフの入社日・常勤換算（ehms_employees）。目標の計算そのものは hq/ehms-calc.js（EHMS.productivityTarget）。
// 読めないとき（テーブルが無い・通信エラー）は既定値で計算し、入社日・常勤換算は無しとして扱う。
const SUPABASE_URL = "https://dctlirxcwitcupaewiyt.supabase.co";
const CACHE_MS = 60 * 1000;
let cache = null; // { at, data }

// 氏名の照合（空白を除き、﨑は崎に）。台帳と EHMS で表記が少し違っても合わせる
export const nameKey = (s) => String(s ?? "").replace(/[\s　]/g, "").replace(/﨑/g, "崎");

export async function loadProductivityInputs(force) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let data;
  try {
    if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY がありません");
    const get = async (path) => {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
      if (!r.ok) throw new Error(`${path.split("?")[0]}（HTTP ${r.status}）`);
      return r.json();
    };
    const [settings, employees] = await Promise.all([
      get("ehms_settings?key=eq.productivity&select=value"),
      get("ehms_employees?select=name,joined_on,fte,active,productivity_class,productivity_add,employment_type,position"),
    ]);
    data = { settings: (settings && settings[0] && settings[0].value) || null, employees: employees || [], error: null };
  } catch (e) {
    data = { settings: null, employees: [], error: `クラス別の個人生産性の設定・入社日を読み込めませんでした（${e.message}）。既定の目標で計算しています` };
  }
  cache = { at: Date.now(), data };
  return data;
}

// その人の EHMS のスタッフ（入社日・常勤換算）。同じ名前が在籍中にいればそれを優先
export function employeeFor(employees, name) {
  const n = nameKey(name);
  if (!n) return null;
  const hits = (employees || []).filter((e) => { const k = nameKey(e.name); return k === n || (n.length >= 2 && k.startsWith(n)) || (k.length >= 2 && n.startsWith(k)); });
  return hits.find((e) => nameKey(e.name) === n && e.active) || hits.find((e) => nameKey(e.name) === n) || (hits.length === 1 ? hits[0] : null);
}

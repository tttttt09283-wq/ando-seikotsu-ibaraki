// Vercel Serverless Function: /api/send-reminders
// 毎日 18時（日本時間）に Vercel Cron から自動で呼ばれる。
// ① 「明日」来院予定で、LINE とつながっていて、まだお知らせしていない予約に「前日のお知らせ」（ボタン付き）を送る
// ② 来院後のフォロー（管理画面の 設定 → 患者様のLINE で ON にしたものだけ）
//    ・来院の翌日のお声かけ（次の予約がまだ無い方だけ・14日に1回まで）
//    ・回数券の残りが少ない／フリーパスの期限が近い（1枚につき1回）
//    送る相手はデータベースの line_followup_claim() が選んで記録する（同じ内容を二度送らない）
//
// 事前準備: Vercelの環境変数に LINE_CHANNEL_ACCESS_TOKEN が必要（他のLINE送信機能と共通）
// 手動で試す：ブラウザで https://（ドメイン）/api/send-reminders を開く（GET/POSTどちらでも動作）
import { reminderCard, afterVisitCard, passCard, pushLine } from "./_line.mjs";

const SUPABASE_URL = "https://dctlirxcwitcupaewiyt.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRjdGxpcnhjd2l0Y3VwYWV3aXl0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIzOTI1NTgsImV4cCI6MjA5Nzk2ODU1OH0.ym1WINmz3W7T2HWvtzWkQcKs96RB5JU1JZL7EiMz704";
const H = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" };

// 「今日（JST）」から offsetDays 日後の日付を YYYY-MM-DD で返す
function jstDateStr(offsetDays) {
  const jst = new Date(Date.now() + 9 * 3600e3 + (offsetDays || 0) * 86400e3);
  return jst.toISOString().slice(0, 10);
}
const rpc = (fn, args) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(args || {}) });

async function sendReminders(token) {
  const tomorrowStr = jstDateStr(1);
  const filter =
    `?date=eq.${tomorrowStr}&reminded=eq.false&line_notify=eq.true&cancelled=eq.false&is_training=not.is.true&line_user_id=not.is.null` +
    `&select=id,patient_name,date,time,menu,store_id,line_user_id&order=time.asc`;
  const bookings = await (await fetch(`${SUPABASE_URL}/rest/v1/bookings${filter}`, { headers: H })).json();
  if (!Array.isArray(bookings)) throw new Error("予約データの取得に失敗しました：" + JSON.stringify(bookings));

  // 同じ方が明日2枠（柔整＋鍼灸など）とっている時は1通にまとめる
  const byUser = new Map();
  for (const b of bookings) {
    const g = byUser.get(b.line_user_id);
    if (g) g.push(b); else byUser.set(b.line_user_id, [b]);
  }
  let success = 0, failed = 0;
  const errors = [];
  for (const [uid, list] of byUser) {
    const first = list[0];
    const menu = [...new Set(list.map((b) => b.menu).filter(Boolean))].join("・");
    try {
      const r = await pushLine(token, uid, reminderCard({ patientName: first.patient_name, date: first.date, time: first.time, menu, storeId: first.store_id }));
      if (r.ok) {
        success++;
        const ids = list.map((b) => b.id).join(",");
        await fetch(`${SUPABASE_URL}/rest/v1/bookings?id=in.(${ids})`, { method: "PATCH", headers: H, body: JSON.stringify({ reminded: true }) });
      } else {
        failed++;
        errors.push(`booking#${first.id}: HTTP ${r.status} ${r.error}`);
      }
    } catch (e) {
      failed++;
      errors.push(`booking#${first.id}: ${e.message || String(e)}`);
    }
  }
  return { target_date: tomorrowStr, total: bookings.length, sent: success, failed, errors: errors.length ? errors : undefined };
}

export function followupMessage(f) {
  const p = f.payload || {};
  if (f.kind === "after_visit") return afterVisitCard({ storeId: f.store_id });
  if (f.kind === "pass_low") return passCard({ kind: "pass_low", passType: p.passType, remaining: p.remaining, storeId: f.store_id });
  if (f.kind === "pass_expiry") return passCard({ kind: "pass_expiry", passType: p.passType, expiry: p.expiry, storeId: f.store_id });
  return null;
}

async function sendFollowups(token) {
  const r = await rpc("line_followup_claim");
  const list = await r.json().catch(() => null);
  if (!Array.isArray(list)) return { error: "フォローの対象を読めませんでした", detail: list };
  const out = { total: list.length, sent: 0, failed: 0 };
  for (const f of list) {
    const msg = followupMessage(f);
    let ok = false, err = null;
    try {
      if (msg) {
        const s = await pushLine(token, f.line_user_id, msg);
        ok = s.ok;
        if (!ok) err = `HTTP ${s.status} ${s.error}`;
      } else err = "不明な種類";
    } catch (e) { err = e.message || String(e); }
    if (ok) out.sent++; else out.failed++;
    await rpc("line_followup_result", { p_id: f.id, p_ok: ok, p_error: err }).catch(() => {});
  }
  return out;
}

export default async function handler(req, res) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    res.status(500).json({ error: "サーバー側にLINE_CHANNEL_ACCESS_TOKENが設定されていません" });
    return;
  }
  const result = {};
  try { result.reminders = await sendReminders(token); } catch (e) { result.reminders = { error: e.message || String(e) }; }
  try { result.followups = await sendFollowups(token); } catch (e) { result.followups = { error: e.message || String(e) }; }
  res.status(200).json(result);
}

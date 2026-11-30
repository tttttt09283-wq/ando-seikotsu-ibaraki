// Vercel Serverless Function: /api/send-confirmation
// 予約が入った・変わった直後に、患者様の LINE へ「予約確認」（ボタン付きのカード）を送る。
// ・ネット予約（booking.html など）：予約した直後に呼ぶ
// ・管理画面：LINE とつながっている患者様の予約をスタッフが入れた・変えたときに呼ぶ（kind: "change" で変更の文面）
// bookingId があれば、日時・院・送り先はデータベースの予約から読む（画面から送られた値より優先）。
//
// 事前準備: Vercelの環境変数に LINE_CHANNEL_ACCESS_TOKEN が必要（ほかの LINE 送信と共通）
import { bookingCard, pushLine } from "./_line.mjs";

const SUPABASE_URL = "https://dctlirxcwitcupaewiyt.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRjdGxpcnhjd2l0Y3VwYWV3aXl0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIzOTI1NTgsImV4cCI6MjA5Nzk2ODU1OH0.ym1WINmz3W7T2HWvtzWkQcKs96RB5JU1JZL7EiMz704";

async function loadBooking(id) {
  if (!/^\d+$/.test(String(id || ""))) return null;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/bookings?id=eq.${id}&select=id,patient_name,date,time,menu,store_id,line_user_id,cancelled,is_training`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  });
  const rows = await r.json().catch(() => null);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "POSTのみ対応しています" });
    return;
  }
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    res.status(500).json({ error: "サーバー側にLINE_CHANNEL_ACCESS_TOKENが設定されていません" });
    return;
  }

  const { userId, bookingId, patientName, date, time, kind } = req.body || {};
  const b = bookingId ? await loadBooking(bookingId).catch(() => null) : null;
  if (b && (b.cancelled || b.is_training)) {
    res.status(200).json({ skipped: "キャンセル・練習の予約には送りません" });
    return;
  }
  const to = (b && b.line_user_id) || userId;
  if (!to) {
    res.status(400).json({ error: "送り先（LINE）がありません" });
    return;
  }

  const message = bookingCard({
    patientName: (b && b.patient_name) || patientName,
    date: (b && b.date) || date,
    time: (b && b.time) || time,
    menu: b && b.menu,
    storeId: b && b.store_id,
    kind: kind === "change" ? "change" : "new",
  });

  try {
    const r = await pushLine(token, to, message);
    if (!r.ok) {
      res.status(500).json({ error: `LINE送信に失敗しました（HTTP ${r.status}）: ${r.error}` });
      return;
    }
    res.status(200).json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message || String(e) });
  }
}

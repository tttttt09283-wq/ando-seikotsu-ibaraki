// 患者様へ送る LINE メッセージ（ボタン付きのカード）をまとめて作る
// ファイル名が「_」で始まるので Vercel の API（関数の数）には数えられない。send-confirmation / send-reminders から使う
// 文面の確認テストは test/line-messages.test.js

export const MYPAGE_URL = "https://liff.line.me/2010529910-xlDqckoY"; // マイページ（予約の確認・変更・キャンセル）
export const BOOKING_URL = "https://liff.line.me/2010529910-NlBCzfsM"; // ネット予約（香里園）

export const STORES = {
  1: { name: "あんど整骨院 香里園駅前院", short: "香里園駅前院", tel: "072-812-2181", booking: BOOKING_URL },
  2: { name: "あんど整骨院 茨木院", short: "茨木院", tel: "072-665-9985", booking: MYPAGE_URL },
};
export const storeOf = (id) => STORES[id] || STORES[1];

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
// "2026-12-03" → "12月3日(木)"。すでに日本語の日付ならそのまま
export function fmtDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ""));
  if (!m) return String(d || "");
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${+m[2]}月${+m[3]}日(${WEEK[dt.getUTCDay()]})`;
}
const telUri = (tel) => "tel:" + String(tel).replace(/[^\d]/g, "");
const mapUri = (s) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(s.name);

const text = (t, o = {}) => ({ type: "text", text: String(t), wrap: true, size: "sm", color: "#334155", ...o });
const btn = (label, uri, style = "secondary", color) => ({
  type: "button", style, height: "sm", ...(color ? { color } : {}),
  action: { type: "uri", label, uri },
});
const row = (label, value) => ({
  type: "box", layout: "baseline", spacing: "sm",
  contents: [text(label, { color: "#94a3b8", flex: 2 }), text(value, { flex: 5, weight: "bold", color: "#1e293b" })],
});

// カード1枚（見出しの色・本文・ボタン）
function card({ altText, title, color, body, buttons }) {
  return {
    type: "flex",
    altText,
    contents: {
      type: "bubble",
      header: {
        type: "box", layout: "vertical", backgroundColor: color, paddingAll: "14px",
        contents: [text(title, { color: "#ffffff", weight: "bold", size: "md" })],
      },
      body: { type: "box", layout: "vertical", spacing: "md", contents: body },
      footer: { type: "box", layout: "vertical", spacing: "sm", contents: buttons },
    },
  };
}

// 予約の確認（kind: "new" 新しい予約 / "change" 変更）
export function bookingCard({ patientName, date, time, menu, storeId, kind = "new" }) {
  const s = storeOf(storeId);
  const changed = kind === "change";
  const name = patientName ? `${patientName}様` : "お客様";
  return card({
    altText: `${changed ? "【予約変更】" : "【予約確認】"}${fmtDate(date)} ${time || ""} ${s.short}`,
    title: changed ? "✏️ ご予約を変更しました" : "✅ ご予約を承りました",
    color: changed ? "#d97706" : "#059669",
    body: [
      text(`${name}\n${changed ? "ご予約の変更を承りました。" : "ご予約ありがとうございます。"}`),
      { type: "box", layout: "vertical", spacing: "xs", backgroundColor: "#f8fafc", cornerRadius: "8px", paddingAll: "10px",
        contents: [row("日時", `${fmtDate(date)} ${time || ""}`), ...(menu ? [row("内容", menu)] : []), row("院", s.short)] },
      text("前日にもLINEでお知らせします。変更・キャンセルは下のボタンからできます（前日18時まで）。", { size: "xs", color: "#64748b" }),
    ],
    buttons: [
      btn("予約の確認・変更・キャンセル", MYPAGE_URL, "primary", "#1e3a5f"),
      btn("道順（地図）", mapUri(s)),
      btn(`電話する ${s.tel}`, telUri(s.tel)),
    ],
  });
}

// 前日のお知らせ
export function reminderCard({ patientName, date, time, menu, storeId }) {
  const s = storeOf(storeId);
  return card({
    altText: `【明日のご予約】${fmtDate(date)} ${time || ""} ${s.short}`,
    title: "📅 明日のご予約のお知らせ",
    color: "#2563eb",
    body: [
      text(`${patientName ? patientName + "様" : "お客様"}\n明日のご予約のお知らせです。お会いできるのを楽しみにしております😊`),
      { type: "box", layout: "vertical", spacing: "xs", backgroundColor: "#f8fafc", cornerRadius: "8px", paddingAll: "10px",
        contents: [row("日時", `${fmtDate(date)} ${time || ""}`), ...(menu ? [row("内容", menu)] : []), row("院", s.short)] },
      text("ご都合が悪くなった場合は、下のボタンから変更・キャンセルできます。当日の変更はお電話でお願いします。", { size: "xs", color: "#64748b" }),
    ],
    buttons: [
      btn("予約の変更・キャンセル", MYPAGE_URL, "primary", "#1e3a5f"),
      btn("道順（地図）", mapUri(s)),
      btn(`電話する ${s.tel}`, telUri(s.tel)),
    ],
  });
}

// 来院の翌日のお声かけ（次の予約がまだ無い方だけ）
export function afterVisitCard({ storeId }) {
  const s = storeOf(storeId);
  return card({
    altText: `${s.short}です。昨日はご来院ありがとうございました`,
    title: "🌿 昨日はありがとうございました",
    color: "#0d9488",
    body: [
      text("昨日はご来院いただきありがとうございました。その後、お身体の調子はいかがですか？"),
      text("良い状態を保つには、間をあけすぎずに通っていただくのがおすすめです。次回のご予約はこちらからどうぞ。", { size: "xs", color: "#64748b" }),
    ],
    buttons: [
      btn("次の予約をとる", s.booking, "primary", "#0d9488"),
      btn(`電話する ${s.tel}`, telUri(s.tel)),
    ],
  });
}

// 回数券の残りが少ない／フリーパスの期限が近い
export function passCard({ kind, passType, remaining, expiry, storeId }) {
  const s = storeOf(storeId);
  const low = kind === "pass_low";
  const msg = low
    ? `${passType || "回数券"}の残りが あと${remaining}回 になりました。`
    : `${passType || "フリーパス"}の期限が ${fmtDate(expiry)} までです。`;
  return card({
    altText: `${s.short}より：${msg}`,
    title: low ? "🎫 回数券の残りのお知らせ" : "⏰ フリーパスの期限のお知らせ",
    color: "#7c3aed",
    body: [
      text(msg, { weight: "bold", color: "#1e293b" }),
      text(low ? "続けて通っていただけるよう、次回のご来院時に更新もご案内できます。" : "期限内にぜひご利用ください。更新のご相談も受け付けています。", { size: "xs", color: "#64748b" }),
    ],
    buttons: [
      btn("予約する", s.booking, "primary", "#7c3aed"),
      btn("マイページで確認", MYPAGE_URL),
    ],
  });
}

// LINE に送る（1人）
export async function pushLine(token, to, messages) {
  const r = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ to, messages: Array.isArray(messages) ? messages : [messages] }),
  });
  if (r.ok) return { ok: true };
  return { ok: false, status: r.status, error: await r.text().catch(() => "") };
}

// データベースの関数（rpc）を呼ぶ。Vercel に SUPABASE_SERVICE_ROLE_KEY があればそれで（患者様の名前も受け取れる）、
// なければ公開キーで（名前なし）。予約の表はログインなしでは直接読めないため、必ずこの関数を通す
const SUPABASE_URL = "https://dctlirxcwitcupaewiyt.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRjdGxpcnhjd2l0Y3VwYWV3aXl0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIzOTI1NTgsImV4cCI6MjA5Nzk2ODU1OH0.ym1WINmz3W7T2HWvtzWkQcKs96RB5JU1JZL7EiMz704";
export async function dbRpc(fn, args) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(args || {}),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status} ${JSON.stringify(data)}`);
  return data;
}

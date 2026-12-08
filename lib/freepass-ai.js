// フリーパス判定の「提案理由・説明文」を生成AI（Claude）に書いてもらうための部品（/api/freepass-explain が使う）
// ・判定（どのプランか・期間・金額）はルール（freepass-logic.js）で決まったものをそのまま渡し、AIには変えさせない
// ・氏名・電話番号などは渡さない（aiPayload で作った匿名の内容だけ）
// ・AIの文章がルールの判定と食い違う（別のプラン名・別の金額を書いた）ときは使わず、ルールの文章を出す

export const AI_MODEL = "claude-opus-5-5";

export const SYSTEM_PROMPT = `あなたは整骨院の受付で、アンケートの結果を患者様にやさしく説明する担当です。
院内で承認したルールで決まった判定（おすすめの通い方・期間・金額）が渡されます。
- 判定（プラン名・期間・回数・金額）は変えないでください。渡された数字だけを使い、新しい数字や割引を作らないでください。
- 病名を断定したり、治ると約束したりしないでください（「〜が考えられます」「目安です」）。
- 押し売りに聞こえないように、患者様が自分で選べることを伝えてください。
- 日本語のです・ます調。reason は2〜3文、explanation は3〜5文。`;

export const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    reason: { type: "string", description: "このプランをおすすめする理由（患者様ごとの事情にふれる）" },
    explanation: { type: "string", description: "改善計画と通い方の説明" },
  },
  required: ["reason", "explanation"],
  additionalProperties: false,
};

// 受け取った内容をそのまま信用しない（長さ・型をそろえる）
export function sanitizePayload(p) {
  if (!p || typeof p !== "object") return null;
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : null);
  const num = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v) : null);
  const arr = (v, n, m) => (Array.isArray(v) ? v.slice(0, n).map((x) => String(x).slice(0, m)) : []);
  if (!["ok", "hold"].includes(p.status)) return null; // 受診のご案内（refer）はAIに書かせない
  const rec = p.recommended && typeof p.recommended === "object" ? p.recommended : null;
  return {
    status: p.status,
    region: str(p.region, 20),
    pain: num(p.pain),
    goal: str(p.goal, 40),
    typeLabel: str(p.typeLabel, 40),
    issues: arr(p.issues, 8, 60),
    summary: arr(p.summary, 20, 80),
    improvementMonths: num(p.improvementMonths),
    phases: Array.isArray(p.phases)
      ? p.phases.slice(0, 4).map((x) => ({ name: str(x && x.name, 10), weeks: num(x && x.weeks), freq: str(x && x.freq, 20), goal: str(x && x.goal, 60) }))
      : [],
    recommended: rec ? { label: str(rec.label, 30), total: num(rec.total), monthly: num(rec.monthly) } : null,
    ruleReasons: arr(p.ruleReasons, 8, 160),
  };
}

export function buildUserMessage(p) {
  return `次のアンケート結果と判定をもとに、提案理由（reason）と説明文（explanation）を書いてください。\n\n${JSON.stringify(p, null, 2)}`;
}

const PLAN_LABELS = ["フリーパス 3ヶ月", "フリーパス 6ヶ月", "フリーパス 12ヶ月", "都度払い"];
// AIの文章が判定と合っているか（別のプランをすすめていない・渡していない金額を書いていない）
export function checkAiText(p, out) {
  if (!out || typeof out.reason !== "string" || typeof out.explanation !== "string") return false;
  const text = out.reason + out.explanation;
  if (!out.reason.trim() || !out.explanation.trim() || text.length > 900) return false;
  const rec = (p.recommended && p.recommended.label) || "";
  for (const l of PLAN_LABELS) {
    const short = l.replace("フリーパス ", "");
    if (l !== rec && (text.includes(l) || (l.startsWith("フリーパス") && text.includes("フリーパス" + short)))) return false;
  }
  const allowed = new Set([p.recommended && p.recommended.total, p.recommended && p.recommended.monthly].filter((x) => x != null));
  const yen = text.match(/[¥￥]\s?[0-9,]+|[0-9,]{4,}\s?円/g) || [];
  for (const y of yen) {
    const n = Number(y.replace(/[^0-9]/g, ""));
    if (!allowed.has(n)) return false;
  }
  return true;
}

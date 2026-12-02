// /api/freepass-explain の中身（Vercel の無料プランは関数が12個までのため、api/evaluation.js で受けて vercel.json で振り替え）
// アンケート結果（ルールで判定済み・匿名）から、提案理由と説明文を Claude に書いてもらう。
// ・判定（プラン・期間・金額）は変えさせない。食い違ったら使わない（画面はルールの文章を出す）
// ・管理画面「フリーパス料金」で「AIで説明文を作る」を ON にしたときだけ画面から呼ばれる
// 事前準備：Vercel の環境変数 ANTHROPIC_API_KEY（/api/analyze-meal と同じもの）
import { AI_MODEL, SYSTEM_PROMPT, OUTPUT_SCHEMA, sanitizePayload, buildUserMessage, checkAiText } from "./freepass-ai.js";

export async function freepassExplainHandler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POSTのみ対応しています" }); return; }
  if (!process.env.ANTHROPIC_API_KEY) { res.status(503).json({ error: "AIは準備中です" }); return; }
  const payload = sanitizePayload(req.body && req.body.payload);
  if (!payload) { res.status(400).json({ error: "内容が正しくありません" }); return; }

  // SDK は使うときだけ読み込む（評価などほかの API の起動を重くしない）
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: AI_MODEL,
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildUserMessage(payload) }],
    });
    if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") {
      res.status(502).json({ error: "AIの文章を作れませんでした" }); return;
    }
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    let out = null;
    try { out = JSON.parse(text); } catch (e) { out = null; }
    if (!checkAiText(payload, out)) { res.status(502).json({ error: "AIの文章が判定と合わなかったため使いません" }); return; }
    res.status(200).json({ reason: out.reason.trim(), explanation: out.explanation.trim(), model: response.model });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) res.status(429).json({ error: "混み合っています" });
    else if (error instanceof Anthropic.APIError) res.status(502).json({ error: `AIのエラー（${error.status}）` });
    else res.status(500).json({ error: "AIに接続できませんでした" });
  }
}

// 自動同期（Supabase Cron・外部スケジューラーから5分ごとに呼ぶ）。合言葉（CRON_SECRET）が必要。
import crypto from "node:crypto";
import { runDueSyncs } from "@/lib/sheets/sync";

export const dynamic = "force-dynamic";
// PDF作成・同期は時間がかかることがあるため（サーバーレスの実行時間の上限）
export const maxDuration = 60;
export async function POST(req: Request) { return handle(req); }
export async function GET(req: Request) { return handle(req); }

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (secret.length < 32 || got.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret))) return new Response("unauthorized", { status: 401 });
  const r = await runDueSyncs();
  return Response.json({ ran: r.length, results: r.map((x) => ({ status: x.status, message: x.message })) });
}

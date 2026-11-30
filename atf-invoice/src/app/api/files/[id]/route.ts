// 保存済みファイル（請求書PDF・角印など）を表示・ダウンロードする。DBに記録されたファイルだけを返す。
import fs from "node:fs/promises";
import { prisma } from "@/lib/db";
import { sha256 } from "@/lib/bank-csv";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return new Response("not found", { status: 404 });
  const f = await prisma.fileRecord.findUnique({ where: { id } });
  if (!f) return new Response("ファイルが登録されていません", { status: 404 });
  const buf = await fs.readFile(f.absPath).catch(() => null);
  if (!buf) return new Response(`ファイルが見つかりません（移動または削除された可能性があります）：${f.absPath}`, { status: 410, headers: { "content-type": "text/plain; charset=utf-8" } });
  const changed = sha256(buf) !== f.sha256;
  const download = new URL(req.url).searchParams.get("download") === "1";
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": f.mime,
      "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...(changed ? { "x-atf-warning": "hash-mismatch" } : {}),
    },
  });
}

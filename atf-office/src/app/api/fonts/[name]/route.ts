import { readFont } from "@/lib/server/services/pdf";
export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const b = readFont((await params).name);
  return b ? new Response(new Uint8Array(b), { headers: { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable" } }) : new Response("not found", { status: 404 });
}

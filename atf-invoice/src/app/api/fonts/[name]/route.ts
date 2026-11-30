import { readFontFile } from "@/lib/services/pdf";

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const buf = readFontFile((await params).name);
  if (!buf) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(buf), { headers: { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable" } });
}

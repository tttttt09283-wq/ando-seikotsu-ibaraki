// ローカル専用：localhost 以外の Host からのアクセスを拒否する（DNSリバインディング対策）
import { NextResponse, type NextRequest } from "next/server";

const ALLOWED = new Set(["localhost", "127.0.0.1", "[::1]", ...(process.env.ATF_ALLOWED_HOSTS ?? "").split(",").filter(Boolean)]);

export function middleware(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").replace(/:\d+$/, "");
  if (!ALLOWED.has(host)) return new NextResponse("このアプリはこのパソコンからのみ利用できます（localhost）", { status: 403 });
  // 変更を伴うAPI呼び出しは同じ画面からのものだけ受け付ける（CSRF対策）
  if (req.method !== "GET" && req.method !== "HEAD" && req.nextUrl.pathname.startsWith("/api/")) {
    const origin = req.headers.get("origin");
    if (origin) {
      try {
        const o = new URL(origin);
        if (!ALLOWED.has(o.hostname) && !ALLOWED.has(`[${o.hostname}]`)) return new NextResponse("不正なリクエストです", { status: 403 });
      } catch {
        return new NextResponse("不正なリクエストです", { status: 403 });
      }
    }
  }
  return NextResponse.next();
}

export const config = { matcher: "/:path*" };

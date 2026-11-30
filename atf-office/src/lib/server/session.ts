// ログイン状態。本番は Supabase Auth、開発・テストはローカル認証（auth.users の bcrypt パスワード）。
import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql, asUser, AccessError, type Tx } from "./db";

export type Role = "admin" | "accountant";
export interface CurrentUser { id: string; email: string; displayName: string; role: Role; canViewSalary: boolean }

const COOKIE = "atf_session";
export function authMode(): "local" | "supabase" {
  const m = process.env.AUTH_MODE ?? "supabase";
  if (m === "local" && process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_AUTH_IN_PRODUCTION !== "1") {
    throw new Error("本番環境ではローカル認証を使えません（AUTH_MODE=supabase にしてください）");
  }
  return m === "local" ? "local" : "supabase";
}
function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET（32文字以上）が設定されていません");
  return s;
}
function sign(payload: string) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}
export function makeLocalToken(uid: string, ttlSec = 60 * 60 * 12) {
  const p = Buffer.from(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${p}.${sign(p)}`;
}
export function readLocalToken(token: string | undefined): string | null {
  if (!token) return null;
  const [p, s] = token.split(".");
  if (!p || !s) return null;
  const expected = sign(p);
  if (s.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(p, "base64url").toString());
    return typeof uid === "string" && exp > Date.now() / 1000 ? uid : null;
  } catch {
    return null;
  }
}

async function supabaseServer() {
  const { createServerClient } = await import("@supabase/ssr");
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* サーバーコンポーネントからは書けない */ }
      },
    },
  });
}

async function currentUserId(): Promise<{ id: string; email: string } | null> {
  if (authMode() === "local") {
    const uid = readLocalToken((await cookies()).get(COOKIE)?.value);
    if (!uid) return null;
    const r = await sql()`select id, email from auth.users where id = ${uid}`;
    return r[0] ? { id: r[0].id, email: r[0].email } : null;
  }
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  return data.user ? { id: data.user.id, email: data.user.email ?? "" } : null;
}

export async function getUser(): Promise<CurrentUser | null> {
  const u = await currentUserId();
  if (!u) return null;
  const p = await asUser(u.id, (tx) => tx`select display_name, role, can_view_salary, active from profiles where id = ${u.id}`);
  if (!p[0] || !p[0].active) return null;
  return { id: u.id, email: u.email, displayName: p[0].display_name, role: p[0].role, canViewSalary: p[0].can_view_salary };
}

/** ログイン必須。role を指定するとその権限が必要 */
export async function requireUser(role?: Role): Promise<CurrentUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (role === "admin" && u.role !== "admin") throw new AccessError("この操作は管理者だけが行えます");
  return u;
}

/** 画面・操作から使う：ログイン確認＋利用者としてDB処理（RLS適用） */
export async function withUser<T>(fn: (tx: Tx, user: CurrentUser) => Promise<T>, role?: Role): Promise<T> {
  const u = await requireUser(role);
  return asUser(u.id, (tx) => fn(tx, u));
}

export async function loginLocal(email: string, password: string): Promise<boolean> {
  const r = await sql()`select id from auth.users where lower(email) = lower(${email}) and encrypted_password = crypt(${password}, encrypted_password)`;
  if (!r[0]) return false;
  (await cookies()).set(COOKIE, makeLocalToken(r[0].id), { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "1", path: "/", maxAge: 60 * 60 * 12 });
  return true;
}
export async function loginSupabase(email: string, password: string): Promise<string | null> {
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  return error ? error.message : null;
}
export async function logout() {
  if (authMode() === "local") (await cookies()).delete(COOKIE);
  else await (await supabaseServer()).auth.signOut();
}

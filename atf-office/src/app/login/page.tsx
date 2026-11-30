import { redirect } from "next/navigation";
import { getUser, authMode, loginLocal, loginSupabase } from "@/lib/server/session";
import { Card, Field, Input, Button, Alert } from "@/components/ui";

export const dynamic = "force-dynamic";

async function login(fd: FormData) {
  "use server";
  const email = String(fd.get("email") ?? "").trim();
  const password = String(fd.get("password") ?? "");
  if (authMode() === "local") {
    if (!(await loginLocal(email, password))) redirect("/login?e=1");
  } else {
    const err = await loginSupabase(email, password);
    if (err) redirect("/login?e=1");
  }
  redirect("/");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  if (await getUser()) redirect("/");
  const e = (await searchParams).e;
  return (
    <div className="flex min-h-screen items-center justify-center bg-navy-700 p-4">
      <Card className="w-full max-w-md">
        <h1 className="mb-1 text-2xl font-bold text-navy-700">ATF OFFICE</h1>
        <p className="mb-4 text-sm text-slate-600">本部 業務・経営管理システム</p>
        {e && <Alert tone="red" className="mb-3">メールアドレスまたはパスワードが違います。もう一度入力してください。</Alert>}
        <form action={login} className="space-y-4">
          <Field label="メールアドレス"><Input name="email" type="email" autoComplete="username" required /></Field>
          <Field label="パスワード"><Input name="password" type="password" autoComplete="current-password" required /></Field>
          <Button size="lg" className="w-full" type="submit">ログイン</Button>
        </form>
        {authMode() === "local" && <p className="mt-4 text-xs text-slate-500">開発用のログイン方式（ローカル）で動いています。本番では Supabase のログインを使います。</p>}
      </Card>
    </div>
  );
}

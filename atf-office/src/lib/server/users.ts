import "server-only";
import { sql, UserError } from "./db";
import { authMode } from "./session";

/** ログイン用の利用者を作る（ローカル：auth.users、本番：Supabase Auth 管理API） */
export async function createAuthUser(email: string, password: string): Promise<string> {
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new UserError("メールアドレスの形式が正しくありません");
  if (password.length < 10) throw new UserError("パスワードは10文字以上にしてください");
  if (authMode() === "local") {
    const [u] = await sql()`insert into auth.users (email, encrypted_password) values (${email}, crypt(${password}, gen_salt('bf'))) returning id`;
    return u.id;
  }
  const { createClient } = await import("@supabase/supabase-js");
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new UserError(`利用者を作成できませんでした：${error?.message}`);
  return data.user.id;
}

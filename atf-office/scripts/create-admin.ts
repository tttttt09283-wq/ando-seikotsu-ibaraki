// 最初の管理者を作る：npx tsx scripts/create-admin.ts メールアドレス パスワード 名前
import postgres from "postgres";

async function main() {
  const [email, password, name = "管理者"] = process.argv.slice(2);
  if (!email || !password || password.length < 10) throw new Error("使い方：npx tsx scripts/create-admin.ts メールアドレス パスワード(10文字以上) 名前");
  let uid: string;
  if ((process.env.AUTH_MODE ?? "supabase") === "local") {
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
    const [u] = await sql`insert into auth.users (email, encrypted_password) values (${email}, crypt(${password}, gen_salt('bf'))) on conflict (email) do update set encrypted_password = excluded.encrypted_password returning id`;
    uid = u.id;
    await sql`insert into profiles (id, display_name, role, can_view_salary) values (${uid}, ${name}, 'admin', true) on conflict (id) do update set role = 'admin', can_view_salary = true, active = true`;
    await sql.end();
  } else {
    const { createClient } = await import("@supabase/supabase-js");
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw new Error(error?.message);
    uid = data.user.id;
    const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
    await sql`insert into profiles (id, display_name, role, can_view_salary) values (${uid}, ${name}, 'admin', true) on conflict (id) do update set role = 'admin'`;
    await sql.end();
  }
  console.log(`管理者を作成しました：${email}`);
}
main().catch((e) => { console.error("失敗：", e.message); process.exit(1); });

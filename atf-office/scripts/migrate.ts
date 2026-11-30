// データベースのマイグレーション（既存データを消さない。適用済みのファイルは再実行しない）
// ローカル（auth スキーマがないDB）では supabase/local の auth 再現ファイルを先に適用する。
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

export async function migrate(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL が設定されていません（.env を確認してください）");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const hasAuth = (await sql`select to_regclass('auth.users') as t`)[0].t !== null;
    if (!hasAuth) {
      console.log("ローカル用の auth スキーマを作成します（Supabase 本番では作成しません）");
      await sql.unsafe(fs.readFileSync(path.join(process.cwd(), "supabase/local/000_auth_stub.sql"), "utf8"));
    }
    await sql`create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const dir = path.join(process.cwd(), "supabase/migrations");
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const done = new Set((await sql`select name from public.schema_migrations`).map((r) => r.name as string));
    for (const f of files) {
      if (done.has(f)) continue;
      console.log(`適用：${f}`);
      await sql.begin(async (tx) => {
        await tx.unsafe(fs.readFileSync(path.join(dir, f), "utf8"));
        await tx`insert into public.schema_migrations (name) values (${f})`;
      });
    }
    console.log("マイグレーション完了");
  } finally {
    await sql.end();
  }
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  migrate().catch((e) => {
    console.error("マイグレーション失敗：", e.message);
    process.exit(1);
  });
}

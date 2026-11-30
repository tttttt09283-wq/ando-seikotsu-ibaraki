// データベース接続。利用者の操作は「その利用者として」実行し、RLS（行レベルセキュリティ）を必ず通す。
import "server-only";
import postgres from "postgres";

type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

const g = globalThis as unknown as { __atfSql?: Sql };
export function sql(): Sql {
  if (!g.__atfSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL が設定されていません");
    g.__atfSql = postgres(url, {
      max: Number(process.env.DB_POOL_MAX ?? 5),
      prepare: !/pooler\.supabase\.com:6543/.test(url), // Supabase のトランザクションプーラーでは prepared statement を使わない
      onnotice: () => {},
      // bigint（金額）は number で受け取る（円の範囲では安全な整数）。numeric（人工数など）は文字列のまま受け取る
      types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number | bigint) => x.toString() } },
      transform: { undefined: null },
    });
  }
  return g.__atfSql;
}

export class AccessError extends Error {}
export class UserError extends Error {}

/** 利用者として実行する（authenticated ロール＋JWTクレームを設定するので RLS が効く） */
export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql().begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true), set_config('role', 'authenticated', true)`;
    return fn(tx);
  }) as Promise<T>;
}

/** システム処理（自動同期など）。RLS を通らないので、呼び出し側で権限を確認すること */
export async function asSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql().begin(async (tx) => fn(tx)) as Promise<T>;
}

/** bigint を number に（金額は安全な整数範囲内で扱う） */
export function n(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const x = typeof v === "bigint" ? Number(v) : Number(v);
  if (!Number.isSafeInteger(Math.round(x))) throw new Error("金額が大きすぎます");
  return x;
}

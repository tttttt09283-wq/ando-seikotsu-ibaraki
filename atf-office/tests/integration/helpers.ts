// 統合テスト用：ローカルの PostgreSQL に専用DBを作り直す（本番・開発データには触れない）
import postgres from "postgres";
import { migrate } from "../../scripts/migrate";

export const ADMIN_URL = process.env.TEST_PG_ADMIN_URL ?? "postgres://postgres@127.0.0.1:54322/postgres";
export async function freshDb(name: string) {
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`drop database if exists ${name} with (force)`);
  await admin.unsafe(`create database ${name}`);
  await admin.end();
  const url = ADMIN_URL.replace(/\/[^/]+$/, `/${name}`);
  process.env.DATABASE_URL = url;
  await migrate(url);
  return url;
}

export async function seedBasics(sql: postgres.Sql) {
  const [client] = await sql`insert into clients (name) values ('城本設備') returning id`;
  const [trade] = await sql`insert into trades (name) values ('配管') returning id`;
  const emps = await sql`insert into employees (name, employment_type) values ('山田 太郎', 'manday'), ('佐藤 次郎', 'daily'), ('鈴木 花子', 'monthly'), ('田中 外注', 'outsource') returning id, name`;
  const [p1] = await sql`insert into projects (client_id, name, sheet_label, contract_type) values (${client.id}, '松原現場', '松原現場', 'manday') returning id`;
  const [p2] = await sql`insert into projects (client_id, name, sheet_label, contract_type, contract_amount) values (${client.id}, '摂津現場', '摂津現場', 'lump', 1000000) returning id`;
  await sql`insert into project_rate_history (project_id, effective_from, bill_manday_rate, bill_overtime_rate) values (${p1.id}, '2026-11-01', 18000, 2500)`;
  await sql`insert into expense_categories (name, kind, cost_type, sort) values ('材料費','project_cost','material',1),('高速代','project_cost','highway',2),('燃料費','sga',null,3),('外注費','project_cost','outsource',4)`;
  return { clientId: client.id as string, tradeId: trade.id as string, emps: Object.fromEntries(emps.map((e) => [e.name, e.id])) as Record<string, string>, p1: p1.id as string, p2: p2.id as string };
}

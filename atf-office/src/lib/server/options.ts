import "server-only";
import type { Tx } from "./db";
export async function options(tx: Tx) {
  const employees = (await tx`select id, name from employees order by status, kana, name`).map((r) => ({ id: r.id as string, name: r.name as string }));
  const projects = (await tx`select id, sheet_label as name from projects order by (status = 'active') desc, sheet_label`).map((r) => ({ id: r.id as string, name: r.name as string }));
  const trades = (await tx`select id, name from trades where active order by sort, name`).map((r) => ({ id: r.id as string, name: r.name as string }));
  const clients = (await tx`select id, name from clients where status = 'active' order by kana, name`).map((r) => ({ id: r.id as string, name: r.name as string }));
  const categories = (await tx`select id, name, kind from expense_categories where active order by kind, sort, name`).map((r) => ({ id: r.id as string, name: r.name as string, kind: r.kind as string }));
  return { employees, projects, trades, clients, categories };
}

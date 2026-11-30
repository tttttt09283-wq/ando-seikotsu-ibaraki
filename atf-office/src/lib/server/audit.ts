import "server-only";
import type { Tx } from "./db";

export async function audit(tx: Tx, actor: string | null, action: string, entity: string, entityId: string, data: { before?: unknown; after?: unknown; reason?: string } = {}) {
  await tx`insert into audit_logs (actor, action, entity, entity_id, before, after, reason)
    values (${actor}, ${action}, ${entity}, ${entityId}, ${data.before === undefined ? null : tx.json(data.before as never)}, ${data.after === undefined ? null : tx.json(data.after as never)}, ${data.reason ?? ""})`;
}

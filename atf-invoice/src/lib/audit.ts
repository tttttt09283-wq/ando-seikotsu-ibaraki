import type { Tx } from "./db";
import { prisma } from "./db";

export async function audit(
  action: string,
  entity: string,
  entityId: string | number,
  data: { before?: unknown; after?: unknown; reason?: string } = {},
  tx: Tx = prisma,
) {
  await tx.auditLog.create({
    data: {
      action,
      entity,
      entityId: String(entityId),
      before: data.before === undefined ? null : JSON.stringify(data.before),
      after: data.after === undefined ? null : JSON.stringify(data.after),
      reason: data.reason ?? "",
    },
  });
}

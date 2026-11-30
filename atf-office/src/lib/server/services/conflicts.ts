// 「確認が必要な変更」（承認済みデータの現場変更・シートからの削除・反映の競合）を管理者が判断する
import "server-only";
import { type Tx, UserError } from "../db";
import { audit } from "../audit";
import { lockReason } from "@/lib/sheets/sync";

export async function resolveConflict(tx: Tx, uid: string, id: string, decision: "accept" | "reject", note = "") {
  const [c] = await tx`select * from sync_conflicts where id = ${id} and status = 'open' for update`;
  if (!c) throw new UserError("対応済みか、見つかりません");
  const tab = c.entity === "daily_report" ? "report" : "expense";
  const table = c.entity === "daily_report" ? tx`daily_reports` : tx`expenses`;
  if (decision === "accept") {
    if (c.kind === "approved_changed" || c.kind === "locked_changed") {
      const reason = await lockReason(tx, tab, c.entity_id);
      if (reason === "closed") throw new UserError("締め済みの月のデータです。採用するには、先に管理者が月の締めを解除してください");
      if (reason === "billed") throw new UserError("請求済みの日報です。採用するには、先に請求書を取り消してください");
      if (reason === "reimbursed") throw new UserError("立替精算済みの経費です。採用するには、先に精算を取り消してください");
      const a = c.after as Record<string, unknown>;
      if (c.entity === "daily_report") {
        await tx`update daily_reports set work_date = ${a.work_date as string}, employee_id = ${a.employee_id as string}, project_id = ${a.project_id as string}, trade_id = ${(a.trade_id as string) ?? null},
          man_days = ${a.man_days as string}, overtime_hours = ${a.overtime_hours as string}, description = ${a.description as string}, notes = ${a.notes as string},
          status = 'pending', approved_by = null, approved_at = null where id = ${c.entity_id}`;
      } else {
        const amt = Number(a.amount_incl);
        const tax = Math.round((amt * 10) / 110);
        await tx`update expenses set used_on = ${a.used_on as string}, employee_id = ${(a.employee_id as string) ?? null}, project_id = ${(a.project_id as string) ?? null}, category_id = ${a.category_id as string},
          classification = ${a.classification as string}, payee = ${a.payee as string}, amount_incl = ${amt}, amount_excl = ${amt - tax}, tax_amount = ${tax}, payment_method = ${a.payment_method as string},
          receipt_url = ${a.receipt_url as string}, notes = ${a.notes as string}, approval_status = 'pending' where id = ${c.entity_id}`;
      }
      await tx`update sheet_sync_records set content_hash = ${a._hash as string}, state = 'active' where tab = ${tab} and sheet_record_id = ${c.sheet_record_id}`;
    } else if (c.kind === "deleted") {
      const reason = await lockReason(tx, tab, c.entity_id);
      if (reason) throw new UserError("承認済み・請求済み・精算済み・締め済みのデータは削除できません。本部に残したままにする場合は「本部のデータを残す」を選んでください");
      await tx`delete from sheet_sync_records where tab = ${tab} and sheet_record_id = ${c.sheet_record_id}`;
      await tx`delete from ${table} where id = ${c.entity_id}`;
    }
  } else if ((c.kind === "approved_changed" || c.kind === "locked_changed") && c.after?._hash) {
    // 本部の内容を残す：同じ現場の変更で何度も通知しないよう、現場側の内容ハッシュを記録しておく
    await tx`update sheet_sync_records set content_hash = ${c.after._hash}, state = 'active' where tab = ${tab} and sheet_record_id = ${c.sheet_record_id}`;
  }
  await tx`update sync_conflicts set status = ${decision === "accept" ? "accepted" : "rejected"}, resolved_by = ${uid}, resolved_at = now(), note = ${note} where id = ${id}`;
  await audit(tx, uid, decision === "accept" ? "CONFLICT_ACCEPT" : "CONFLICT_REJECT", c.entity, c.entity_id ?? c.sheet_record_id, { before: c.before, after: c.after, reason: note });
}

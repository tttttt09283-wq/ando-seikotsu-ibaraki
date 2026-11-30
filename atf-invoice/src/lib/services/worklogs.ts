// 日報・取引先・現場の登録と、日報からの請求書作成（月末一括を含む）
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { audit } from "../audit";
import { customerSchema, siteSchema, workLogSchema, firstError, type WorkLogInput } from "../schemas";
import { parseQuantity, qtyString } from "../money";
import { normalizePayer } from "../bank-csv";
import { aggregateWorkLogs, workLogTotal, type AggregationMode } from "../worklog-calc";
import { calcDueDate, closingPeriod, todayJST, monthEnd, monthStart } from "../dates";
import { UserError, saveDraft } from "./invoices";
import { getSettings, defaultBankAccount } from "./settings";
import { calcInvoice } from "../money";

// ---------- 取引先 ----------
export async function saveCustomer(id: number | null, raw: Record<string, unknown>) {
  const r = customerSchema.safeParse(raw);
  if (!r.success) throw new UserError(firstError(r.error));
  const { aliases, code, ...d } = r.data;
  const aliasList = [...new Set(aliases.split(/[\n,、]/).map((a) => a.trim()).filter(Boolean))];
  return prisma.$transaction(async (tx) => {
    let cid: number;
    if (id) {
      const before = await tx.customer.findUnique({ where: { id } });
      if (!before) throw new UserError("取引先が見つかりません");
      await tx.customer.update({ where: { id }, data: { ...d, ...(code ? { code } : {}) } });
      await audit("UPDATE", "Customer", id, { before, after: d }, tx);
      cid = id;
    } else {
      const count = await tx.customer.count();
      let newCode = code || `C${String(count + 1).padStart(4, "0")}`;
      while (await tx.customer.findUnique({ where: { code: newCode } })) newCode = `C${String(Number(newCode.replace(/\D/g, "") || 0) + 1).padStart(4, "0")}`;
      const c = await tx.customer.create({ data: { ...d, code: newCode } });
      await audit("CREATE", "Customer", c.id, { after: d }, tx);
      cid = c.id;
    }
    await tx.customerPayerAlias.deleteMany({ where: { customerId: cid } });
    for (const a of aliasList) {
      const n = normalizePayer(a);
      if (n) await tx.customerPayerAlias.upsert({ where: { customerId_normalized: { customerId: cid, normalized: n } }, update: { alias: a }, create: { customerId: cid, alias: a, normalized: n } });
    }
    return cid;
  });
}

/** 過去の請求書がある取引先は削除せず「取引停止」にする */
export async function deactivateCustomer(id: number, active: boolean) {
  await prisma.customer.update({ where: { id }, data: { status: active ? "ACTIVE" : "INACTIVE" } });
  await audit(active ? "ACTIVATE" : "DEACTIVATE", "Customer", id);
}
export async function deleteCustomer(id: number) {
  const n = (await prisma.invoice.count({ where: { customerId: id } })) + (await prisma.workLog.count({ where: { customerId: id, deletedAt: null } }));
  if (n) throw new UserError("請求書や日報がある取引先は削除できません。「取引停止」にしてください。");
  await prisma.customer.update({ where: { id }, data: { deletedAt: new Date(), status: "INACTIVE" } });
  await audit("DELETE", "Customer", id);
}

// ---------- 現場 ----------
export async function saveSite(id: number | null, raw: Record<string, unknown>) {
  const r = siteSchema.safeParse(raw);
  if (!r.success) throw new UserError(firstError(r.error));
  const d = r.data;
  if (id) {
    const before = await prisma.site.findUnique({ where: { id } });
    await prisma.site.update({ where: { id }, data: d });
    await audit("UPDATE", "Site", id, { before, after: d });
    return id;
  }
  const count = await prisma.site.count();
  let code = `S${String(count + 1).padStart(4, "0")}`;
  while (await prisma.site.findUnique({ where: { code } })) code = `S${String(Number(code.slice(1)) + 1).padStart(4, "0")}`;
  const s = await prisma.site.create({ data: { ...d, code } });
  await audit("CREATE", "Site", s.id, { after: d });
  return s.id;
}

// ---------- 日報 ----------
function expensesFrom(d: { transport: number; highway: number; parking: number; material: number; other: number; otherLabel: string }) {
  return [
    { kind: "TRANSPORT", label: "", amount: d.transport },
    { kind: "HIGHWAY", label: "", amount: d.highway },
    { kind: "PARKING", label: "", amount: d.parking },
    { kind: "MATERIAL", label: "", amount: d.material },
    { kind: "OTHER", label: d.otherLabel, amount: d.other },
  ].filter((e) => e.amount > 0);
}

/** 日報を登録（複数日まとめて登録にも対応）。新しい現場名が入力された場合は現場も作る。 */
export async function createWorkLogs(input: WorkLogInput): Promise<number[]> {
  const r = workLogSchema.safeParse(input);
  if (!r.success) throw new UserError(firstError(r.error));
  const d = r.data;
  const manDaysX1000 = parseQuantity(d.manDays);
  const customer = await prisma.customer.findUnique({ where: { id: d.customerId } });
  if (!customer) throw new UserError("取引先が見つかりません");
  let siteId = d.siteId;
  if (!siteId && d.newSiteName.trim()) siteId = await saveSite(null, { name: d.newSiteName.trim(), customerId: d.customerId, status: "ACTIVE" });
  if (siteId) {
    const site = await prisma.site.findUnique({ where: { id: siteId } });
    if (!site || site.customerId !== d.customerId) throw new UserError("現場と取引先の組み合わせが正しくありません");
  }
  const ids: number[] = [];
  await prisma.$transaction(async (tx) => {
    for (const date of [...new Set(d.workDates)].sort()) {
      const w = await tx.workLog.create({
        data: {
          workDate: date,
          customerId: d.customerId,
          siteId,
          description: d.description,
          manDaysX1000,
          unitPrice: d.unitPrice,
          workMinutes: d.workHours === "" || d.workHours === undefined ? null : Math.round(Number(d.workHours) * 60),
          taxCategory: d.taxCategory,
          notes: d.notes,
          expenses: { create: expensesFrom(d) },
        },
      });
      ids.push(w.id);
      await audit("CREATE", "WorkLog", w.id, { after: { ...d, workDate: date } }, tx);
    }
  });
  return ids;
}

/** 日報の修正。請求済み・下書き中の日報は確認（confirm）と理由が必要で、修正履歴を残す。 */
export async function updateWorkLog(id: number, input: WorkLogInput, opts: { confirm?: boolean; reason?: string } = {}) {
  const r = workLogSchema.safeParse(input);
  if (!r.success) throw new UserError(firstError(r.error));
  const d = r.data;
  const cur = await prisma.workLog.findUnique({ where: { id }, include: { expenses: true } });
  if (!cur || cur.deletedAt) throw new UserError("日報が見つかりません");
  if (cur.billingStatus !== "UNBILLED") {
    if (!opts.confirm || !opts.reason?.trim()) throw new UserError("請求書に含まれている日報です。修正する場合は確認のうえ理由を入力してください。");
    if (d.customerId !== cur.customerId) throw new UserError("請求書に含まれている日報の取引先は変更できません");
  }
  await prisma.$transaction(async (tx) => {
    await tx.workLogExpense.deleteMany({ where: { workLogId: id } });
    await tx.workLog.update({
      where: { id },
      data: {
        workDate: d.workDates[0],
        customerId: d.customerId,
        siteId: d.siteId,
        description: d.description,
        manDaysX1000: parseQuantity(d.manDays),
        unitPrice: d.unitPrice,
        workMinutes: d.workHours === "" || d.workHours === undefined ? null : Math.round(Number(d.workHours) * 60),
        taxCategory: d.taxCategory,
        notes: d.notes,
        revision: { increment: 1 },
        expenses: { create: expensesFrom(d) },
      },
    });
    await audit("UPDATE", "WorkLog", id, { before: cur, after: d, reason: opts.reason ?? "" }, tx);
  });
}

export async function deleteWorkLog(id: number, reason: string) {
  const cur = await prisma.workLog.findUnique({ where: { id } });
  if (!cur || cur.deletedAt) throw new UserError("日報が見つかりません");
  if (cur.billingStatus !== "UNBILLED") throw new UserError("請求書に含まれている日報は削除できません。先に請求書から外すか、請求書を取り消してください。");
  await prisma.workLog.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit("DELETE", "WorkLog", id, { before: cur, reason });
}

// ---------- 日報から請求書 ----------
export async function unbilledWorkLogs(where: Prisma.WorkLogWhereInput) {
  return prisma.workLog.findMany({
    where: { deletedAt: null, billingStatus: { in: ["UNBILLED", "IN_DRAFT"] }, ...where },
    include: { site: true, expenses: true, customer: true, invoiceLinks: { include: { invoice: { select: { id: true, status: true } } } } },
    orderBy: [{ workDate: "asc" }, { id: "asc" }],
  });
}

function toLike(w: Awaited<ReturnType<typeof unbilledWorkLogs>>[number]) {
  return { id: w.id, workDate: w.workDate, siteId: w.siteId, siteName: w.site?.name ?? "", description: w.description, manDaysX1000: w.manDaysX1000, unitPrice: w.unitPrice, taxCategory: w.taxCategory, expenses: w.expenses };
}

/** 取引先ごとの締め期間を求める（対象年月の締め日） */
export function periodForMonth(year: number, month: number, closingDay: number) {
  const end = closingDay >= 31 ? monthEnd(year, month) : `${year}-${String(month).padStart(2, "0")}-${String(closingDay).padStart(2, "0")}`;
  return closingPeriod(end, closingDay);
}

export interface BulkPreviewRow {
  customerId: number;
  customerName: string;
  period: { start: string; end: string };
  logs: { id: number; workDate: string; siteName: string; manDaysX1000: number; total: number; inOtherDraft: boolean }[];
  subtotal: number;
  tax: number;
  total: number;
  dueDate: string;
}

/** 月末一括：対象年月の未請求日報を取引先別に集計（まだ何も作らない） */
export async function bulkPreview(year: number, month: number, mode: "MONTH" | "CLOSING" = "CLOSING"): Promise<BulkPreviewRow[]> {
  const s = await getSettings();
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const out: BulkPreviewRow[] = [];
  for (const c of customers) {
    const period = mode === "MONTH" ? { start: monthStart(year, month), end: monthEnd(year, month) } : periodForMonth(year, month, c.closingDay);
    const logs = await unbilledWorkLogs({ customerId: c.id, workDate: { gte: period.start, lte: period.end } });
    if (!logs.length) continue;
    const items = aggregateWorkLogs(logs.map(toLike), s.aggregationMode as AggregationMode);
    const t = calcInvoice(items, { rounding: s.taxRounding as "ROUND" });
    out.push({
      customerId: c.id,
      customerName: c.name,
      period,
      logs: logs.map((l) => ({ id: l.id, workDate: l.workDate, siteName: l.site?.name ?? "", manDaysX1000: l.manDaysX1000, total: workLogTotal(l), inOtherDraft: l.invoiceLinks.some((x) => x.invoice.status === "DRAFT") })),
      subtotal: t.subtotal - t.discountTotal,
      tax: t.taxTotal,
      total: t.total,
      dueDate: calcDueDate(period.end, c),
    });
  }
  return out;
}

/** 日報から下書き請求書を作る（正式発行はしない） */
export async function draftFromWorkLogs(customerId: number, workLogIds: number[], opts: { issueDate?: string; periodStart?: string; periodEnd?: string; mode?: AggregationMode } = {}) {
  if (!workLogIds.length) throw new UserError("日報を選んでください");
  const s = await getSettings();
  const c = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!c) throw new UserError("取引先が見つかりません");
  const logs = await unbilledWorkLogs({ id: { in: workLogIds }, customerId });
  if (logs.length !== workLogIds.length) throw new UserError("請求済み、または別の取引先の日報が含まれています");
  const items = aggregateWorkLogs(logs.map(toLike), opts.mode ?? (s.aggregationMode as AggregationMode));
  const dates = logs.map((l) => l.workDate).sort();
  const periodStart = opts.periodStart ?? dates[0];
  const periodEnd = opts.periodEnd ?? dates[dates.length - 1];
  const issueDate = opts.issueDate ?? todayJST();
  const bank = await defaultBankAccount();
  const [, m] = periodEnd.split("-").map(Number);
  return saveDraft(
    null,
    {
      customerId,
      billToName: c.name,
      honorific: c.honorific as "御中",
      contactName: c.contactName,
      issueDate,
      subject: `${m}月分 工事代金`,
      periodStart,
      periodEnd,
      dueDate: calcDueDate(periodEnd, c),
      paymentMethodText: s.defaultPaymentText,
      issuerName: s.issuerName,
      bankAccountId: bank?.id ?? null,
      notes: s.defaultNotes,
      priceMode: "EXCLUSIVE",
      items: items.map((i) => ({ siteName: i.siteName, workDateText: i.workDateText, description: i.description, unit: i.unit, unitPrice: i.unitPrice, taxCategory: i.taxCategory as "T10", quantity: qtyString(i.quantityX1000), isDiscount: false })),
      workLogIds,
    },
    { sourceType: "WORKLOG" },
  );
}

/** 月末一括：確認画面で選んだ取引先の下書きをまとめて作る */
export async function bulkCreateDrafts(year: number, month: number, customerIds: number[], mode: "MONTH" | "CLOSING", issueDate: string) {
  const preview = await bulkPreview(year, month, mode);
  const created: { customerName: string; invoiceId: number }[] = [];
  for (const row of preview.filter((p) => customerIds.includes(p.customerId))) {
    const ids = row.logs.filter((l) => !l.inOtherDraft).map((l) => l.id);
    if (!ids.length) continue;
    const id = await draftFromWorkLogs(row.customerId, ids, { issueDate, periodStart: row.period.start, periodEnd: row.period.end });
    created.push({ customerName: row.customerName, invoiceId: id });
  }
  return created;
}

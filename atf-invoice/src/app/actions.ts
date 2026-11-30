"use server";
// 画面から呼ぶサーバー処理。Next.js のサーバーアクションは同一オリジン確認（CSRF対策）が組み込まれています。
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assetsDir, defaultRootDir } from "@/lib/env";
import { STANDARD_FOLDERS, safeJoin, looksLikeCloudSync } from "@/lib/paths";
import { parseYen } from "@/lib/money";
import type { InvoiceInput, PaymentInput, WorkLogInput } from "@/lib/schemas";
import type { ColumnMapping } from "@/lib/bank-csv";
import * as inv from "@/lib/services/invoices";
import * as pay from "@/lib/services/payments";
import * as wl from "@/lib/services/worklogs";
import * as bank from "@/lib/services/bank";
import * as backup from "@/lib/services/backup";
import { dismissNotice } from "@/lib/services/notices";
import { recordFile, validateImage, validatePdf } from "@/lib/services/files";
import { getSettings, rootDir, backupDir } from "@/lib/services/settings";
import { sha256 } from "@/lib/bank-csv";

type S = { ok?: boolean; error?: string; message?: string; data?: unknown } | null;

async function run(fn: () => Promise<S | void>): Promise<S> {
  try {
    const r = await fn();
    revalidatePath("/", "layout");
    return r ?? { ok: true, message: "保存しました" };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    console.error(e);
    const msg = e instanceof inv.UserError ? e.message : `処理に失敗しました：${(e as Error).message}`;
    return { error: msg };
  }
}
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const int = (fd: FormData, k: string) => Number(fd.get(k) ?? 0);
const obj = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));

// ---------------- 設定・初回セットアップ ----------------
const COMPANY_FIELDS = ["companyName", "tradeName", "representative", "issuerName", "postalCode", "address", "phone", "fax", "email", "invoiceRegNo"] as const;

export async function saveCompanyAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const data: Record<string, string> = {};
    for (const k of COMPANY_FIELDS) data[k] = str(fd, k).slice(0, 200);
    if (!data.companyName) throw new inv.UserError("会社名を入力してください");
    if (data.invoiceRegNo && !/^T\d{13}$/.test(data.invoiceRegNo.normalize("NFKC"))) throw new inv.UserError("登録番号は「T」＋13桁の数字で入力してください（未登録なら空欄のまま）");
    data.invoiceRegNo = data.invoiceRegNo.normalize("NFKC");
    const before = await getSettings();
    await prisma.companySettings.update({ where: { id: 1 }, data });
    await audit("UPDATE", "CompanySettings", 1, { before, after: data });
    await nextStep(fd);
  });
}

async function nextStep(fd: FormData) {
  const step = int(fd, "$step");
  if (step) {
    await prisma.companySettings.update({ where: { id: 1 }, data: { setupStep: step + 1 } });
    redirect(`/setup?step=${step + 1}`);
  }
}

export async function uploadImageAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const kind = str(fd, "kind") === "LOGO" ? "LOGO" : "SEAL";
    const file = fd.get("file") as File | null;
    if (!file || file.size === 0) throw new inv.UserError("画像ファイルを選んでください");
    const buf = Buffer.from(await file.arrayBuffer());
    const { mime, ext } = validateImage(buf);
    const dir = path.join(assetsDir(), kind.toLowerCase());
    await fs.mkdir(dir, { recursive: true });
    const p = path.join(dir, `${kind.toLowerCase()}_${sha256(buf).slice(0, 16)}${ext}`);
    await fs.writeFile(p, buf).catch(() => {});
    const existing = await prisma.fileRecord.findUnique({ where: { absPath: p } });
    const f = existing ?? (await recordFile({ kind, absPath: p, buf, mime }));
    await prisma.companySettings.update({ where: { id: 1 }, data: kind === "SEAL" ? { sealFileId: f.id } : { logoFileId: f.id } });
    await audit("UPLOAD", "CompanySettings", 1, { after: { kind, file: p } });
    await nextStep(fd);
    return { ok: true, message: kind === "SEAL" ? "角印を登録しました" : "ロゴを登録しました" };
  });
}

export async function removeImageAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const kind = str(fd, "kind");
    await prisma.companySettings.update({ where: { id: 1 }, data: kind === "LOGO" ? { logoFileId: null } : { sealFileId: null } });
    await audit("REMOVE_IMAGE", "CompanySettings", 1, { after: { kind } });
  });
}

export async function saveBankAccountAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const id = int(fd, "id");
    const data = {
      bankName: str(fd, "bankName"),
      branchName: str(fd, "branchName"),
      branchCode: str(fd, "branchCode"),
      accountType: str(fd, "accountType") || "普通",
      accountNumber: str(fd, "accountNumber").normalize("NFKC"),
      accountHolder: str(fd, "accountHolder"),
      isDefault: fd.get("isDefault") === "on",
    };
    if (!data.bankName || !data.accountNumber || !data.accountHolder) {
      if (int(fd, "$step") && !data.bankName && !data.accountNumber) return nextStep(fd);
      throw new inv.UserError("金融機関名・口座番号・口座名義を入力してください");
    }
    if (!/^\d{1,8}$/.test(data.accountNumber)) throw new inv.UserError("口座番号は数字で入力してください");
    if (data.isDefault) await prisma.bankAccount.updateMany({ data: { isDefault: false } });
    if (!(await prisma.bankAccount.count({ where: { active: true } }))) data.isDefault = true;
    if (id) await prisma.bankAccount.update({ where: { id }, data });
    else await prisma.bankAccount.create({ data });
    await audit(id ? "UPDATE" : "CREATE", "BankAccount", id || "new", { after: data });
    await nextStep(fd);
  });
}

export async function toggleBankAccountAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const id = int(fd, "id");
    const b = await prisma.bankAccount.findUniqueOrThrow({ where: { id } });
    await prisma.bankAccount.update({ where: { id }, data: { active: !b.active, isDefault: b.active ? false : b.isDefault } });
    await audit(b.active ? "DEACTIVATE" : "ACTIVATE", "BankAccount", id);
  });
}

export async function saveInvoiceSettingsAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const data: Record<string, unknown> = {};
    const intFields = ["defaultTaxRate", "defaultUnitPrice", "defaultClosingDay", "defaultPayMonths", "defaultPayDay", "numberDigits", "fiscalStartMonth", "backupKeepDaily", "backupKeepWeekly", "backupKeepMonthly"];
    const strFields = ["taxRounding", "defaultHolidayAdjust", "numberFormat", "numberPrefix", "pdfTemplate", "defaultNotes", "defaultSendMessage", "defaultPaymentText", "aggregationMode", "notifyDaysBefore"];
    for (const k of intFields) if (fd.has(k)) {
      const v = k === "defaultUnitPrice" ? parseYen(str(fd, k)) : Number(str(fd, k));
      if (!Number.isInteger(v) || v < 0) throw new inv.UserError("数値の設定を確認してください");
      data[k] = v;
    }
    for (const k of strFields) if (fd.has(k)) data[k] = str(fd, k).slice(0, 2000);
    if (data.taxRounding && !["ROUND", "FLOOR", "CEIL"].includes(String(data.taxRounding))) throw new inv.UserError("端数処理を選んでください");
    if (data.numberPrefix !== undefined && !/^[A-Za-z0-9_-]{0,10}$/.test(String(data.numberPrefix))) throw new inv.UserError("請求書番号の接頭辞は半角英数字10文字以内です");
    if (data.notifyDaysBefore !== undefined && !/^(\d{1,2})(,\s*\d{1,2})*$/.test(String(data.notifyDaysBefore))) throw new inv.UserError("通知タイミングは「7,3,0」のように入力してください");
    const before = await getSettings();
    await prisma.companySettings.update({ where: { id: 1 }, data });
    await audit("UPDATE", "CompanySettings", 1, { before, after: data });
    await nextStep(fd);
  });
}

export async function saveFoldersAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const data: Record<string, string> = {};
    for (const k of ["pdfRootDir", "backupDir"]) {
      if (!fd.has(k)) continue;
      let v = str(fd, k);
      if (v.startsWith("~/")) v = path.join(process.env.HOME ?? "", v.slice(2));
      if (v && !path.isAbsolute(v)) throw new inv.UserError("フォルダは / から始まる絶対パスで入力してください（例：/Users/名前/Google Drive/ATFサービス_業務管理）");
      if (v) {
        try {
          await fs.mkdir(v, { recursive: true });
          const probe = path.join(v, `.atf_write_test_${Date.now()}`);
          await fs.writeFile(probe, "ok");
          await fs.rm(probe);
        } catch (e) {
          throw new inv.UserError(`フォルダに書き込めません：${v}（${(e as NodeJS.ErrnoException).code ?? (e as Error).message}）`);
        }
      }
      data[k] = v;
    }
    await prisma.companySettings.update({ where: { id: 1 }, data });
    const root = await rootDir();
    for (const f of STANDARD_FOLDERS) await fs.mkdir(safeJoin(root, f), { recursive: true });
    await audit("UPDATE_FOLDERS", "CompanySettings", 1, { after: data });
    await nextStep(fd);
    return { ok: true, message: `保存しました。保存先：${root}${looksLikeCloudSync(root) ? "（クラウド同期フォルダ）" : ""}` };
  });
}

export async function completeSetupAction(): Promise<void> {
  await prisma.companySettings.update({ where: { id: 1 }, data: { setupCompleted: true } });
  const root = await rootDir();
  for (const f of STANDARD_FOLDERS) await fs.mkdir(safeJoin(root, f), { recursive: true }).catch(() => {});
  await audit("SETUP_COMPLETE", "CompanySettings", 1);
  redirect("/");
}
export async function setupGotoAction(fd: FormData): Promise<void> {
  const step = Math.min(Math.max(int(fd, "step"), 1), 10);
  await prisma.companySettings.update({ where: { id: 1 }, data: { setupStep: step } });
  redirect(`/setup?step=${step}`);
}

export async function saveItemMasterAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const id = int(fd, "id");
    const name = str(fd, "name");
    if (!name) throw new inv.UserError("品目名を入力してください");
    const data = { name, unit: str(fd, "unit") || "式", unitPrice: parseYen(str(fd, "unitPrice")), taxCategory: str(fd, "taxCategory") || "T10", kind: str(fd, "kind") || "OTHER", active: fd.get("active") !== "off" };
    if (id) await prisma.itemMaster.update({ where: { id }, data });
    else await prisma.itemMaster.create({ data: { ...data, sortOrder: await prisma.itemMaster.count() } });
  });
}
export async function toggleItemMasterAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const id = int(fd, "id");
    const it = await prisma.itemMaster.findUniqueOrThrow({ where: { id } });
    await prisma.itemMaster.update({ where: { id }, data: { active: !it.active } });
  });
}

export async function saveTemplateAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const id = int(fd, "id");
    const data = { kind: str(fd, "kind"), name: str(fd, "name"), body: String(fd.get("body") ?? "").slice(0, 3000) };
    if (!["NOTES", "SEND_LINE", "SEND_MAIL", "REMIND_LINE", "REMIND_MAIL"].includes(data.kind) || !data.name) throw new inv.UserError("種類と名前を入力してください");
    if (id) await prisma.textTemplate.update({ where: { id }, data });
    else await prisma.textTemplate.create({ data });
  });
}
export async function deleteTemplateAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await prisma.textTemplate.delete({ where: { id: int(fd, "id") } });
  });
}

export async function saveTargetsAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const year = int(fd, "year");
    if (year < 2000 || year > 2100) throw new inv.UserError("年を確認してください");
    for (let m = 0; m <= 12; m++) {
      const raw = str(fd, `m${m}`);
      if (!raw) {
        await prisma.salesTarget.deleteMany({ where: { year, month: m } });
        continue;
      }
      const amount = parseYen(raw);
      await prisma.salesTarget.upsert({ where: { year_month: { year, month: m } }, update: { amount }, create: { year, month: m, amount } });
    }
  });
}

export async function togglePlannedDayAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const date = str(fd, "date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new inv.UserError("日付が正しくありません");
    const ex = await prisma.plannedWorkDay.findUnique({ where: { date } });
    if (ex) await prisma.plannedWorkDay.delete({ where: { date } });
    else await prisma.plannedWorkDay.create({ data: { date } });
  });
}

// ---------------- 取引先・現場 ----------------
export async function saveCustomerAction(_: S, fd: FormData): Promise<S> {
  let id = 0;
  const r = await run(async () => {
    id = await wl.saveCustomer(int(fd, "id") || null, obj(fd));
    if (int(fd, "$step")) {
      await nextStep(fd);
    }
  });
  if (r?.ok && !int(fd, "$step") && fd.get("$redirect") !== "no") redirect(`/customers/${id}`);
  return r;
}
export async function toggleCustomerAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await wl.deactivateCustomer(int(fd, "id"), str(fd, "active") === "1");
  });
}
export async function deleteCustomerAction(_: S, fd: FormData): Promise<S> {
  const r = await run(async () => {
    await wl.deleteCustomer(int(fd, "id"));
  });
  if (r?.ok) redirect("/customers");
  return r;
}
export async function saveSiteAction(_: S, fd: FormData): Promise<S> {
  let id = 0;
  const r = await run(async () => {
    id = await wl.saveSite(int(fd, "id") || null, obj(fd));
  });
  if (r?.ok) redirect(`/sites/${id}`);
  return r;
}

// ---------------- 日報 ----------------
export async function createWorkLogsAction(input: WorkLogInput): Promise<S> {
  return run(async () => {
    const ids = await wl.createWorkLogs(input);
    return { ok: true, message: `${ids.length}件の日報を登録しました`, data: ids };
  });
}
export async function updateWorkLogAction(id: number, input: WorkLogInput, confirm: boolean, reason: string): Promise<S> {
  return run(async () => {
    await wl.updateWorkLog(id, input, { confirm, reason });
    return { ok: true, message: "日報を修正しました" };
  });
}
export async function deleteWorkLogAction(_: S, fd: FormData): Promise<S> {
  const r = await run(async () => {
    await wl.deleteWorkLog(int(fd, "id"), str(fd, "reason"));
  });
  if (r?.ok) redirect("/worklogs");
  return r;
}

// ---------------- 請求書 ----------------
export async function saveDraftAction(id: number | null, input: InvoiceInput): Promise<S> {
  return run(async () => {
    const newId = await inv.saveDraft(id, input);
    return { ok: true, message: "下書きを保存しました", data: newId };
  });
}
export async function reviseAction(id: number, input: InvoiceInput, reason: string): Promise<S> {
  return run(async () => {
    const r = await inv.reviseInvoice(id, input, reason);
    return { ok: true, message: `修正版を発行しました：${r.path}`, data: id };
  });
}
export async function issueAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const r = await inv.issueInvoice(int(fd, "id"));
    return { ok: true, message: `発行しました。PDFを保存しました：${r.path}` };
  });
}
export async function retryIssueAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const r = await inv.finalizeIssue(int(fd, "id"), "PDF作成の再実行");
    return { ok: true, message: `PDFを保存して発行を完了しました：${r.path}` };
  });
}
export async function reissueAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const r = await inv.reviseInvoice(int(fd, "id"), null, str(fd, "reason"));
    return { ok: true, message: `再発行しました（新しい版のPDF）：${r.path}` };
  });
}
export async function cancelInvoiceAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await inv.cancelInvoice(int(fd, "id"), str(fd, "reason"));
    return { ok: true, message: "取り消しました" };
  });
}
export async function copyInvoiceAction(_: S, fd: FormData): Promise<S> {
  let id = 0;
  const r = await run(async () => {
    id = await inv.copyInvoice(int(fd, "id"));
  });
  if (r?.ok) redirect(`/invoices/${id}/edit`);
  return r;
}
export async function draftFromWorkLogsAction(_: S, fd: FormData): Promise<S> {
  let id = 0;
  const r = await run(async () => {
    const ids = fd.getAll("workLogId").map(Number).filter(Boolean);
    id = await wl.draftFromWorkLogs(int(fd, "customerId"), ids, { issueDate: str(fd, "issueDate") || undefined, mode: (str(fd, "mode") || undefined) as never });
  });
  if (r?.ok) redirect(`/invoices/${id}/edit`);
  return r;
}
export async function bulkCreateAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const ids = fd.getAll("customerId").map(Number).filter(Boolean);
    if (!ids.length) throw new inv.UserError("請求書を作る取引先を選んでください");
    const created = await wl.bulkCreateDrafts(int(fd, "year"), int(fd, "month"), ids, str(fd, "mode") === "MONTH" ? "MONTH" : "CLOSING", str(fd, "issueDate"));
    return { ok: true, message: `${created.length}件の下書きを作成しました。内容を確認してから発行してください。`, data: created };
  });
}
export async function bulkIssueAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const ids = fd.getAll("invoiceId").map(Number).filter(Boolean);
    if (!ids.length) throw new inv.UserError("発行する請求書を選んでください");
    const results: string[] = [];
    for (const id of ids) {
      try {
        const r = await inv.issueInvoice(id);
        results.push(`✓ ${path.basename(r.path)}`);
      } catch (e) {
        results.push(`✗ #${id}：${(e as Error).message}`);
      }
    }
    return { ok: true, message: results.join("\n") };
  });
}
export async function importPastAction(_: S, fd: FormData): Promise<S> {
  let id = 0;
  const r = await run(async () => {
    const file = fd.get("file") as File | null;
    if (!file || file.size === 0) throw new inv.UserError("PDFファイルを選んでください");
    const buf = Buffer.from(await file.arrayBuffer());
    validatePdf(buf);
    id = await inv.importPastInvoice({
      customerId: int(fd, "customerId"),
      invoiceNumber: str(fd, "invoiceNumber"),
      issueDate: str(fd, "issueDate"),
      dueDate: str(fd, "dueDate") || null,
      subtotal: parseYen(str(fd, "subtotal")),
      taxTotal: parseYen(str(fd, "taxTotal")),
      total: parseYen(str(fd, "total")),
      subject: str(fd, "subject"),
      pdf: buf,
      fileName: path.basename(file.name),
    });
  });
  if (r?.ok) redirect(`/invoices/${id}`);
  return r;
}
export async function recordDeliveryAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const id = int(fd, "invoiceId");
    const i = await prisma.invoice.findUniqueOrThrow({ where: { id } });
    if (i.status !== "ISSUED") throw new inv.UserError("発行済みの請求書だけ送付記録できます");
    const sentDate = str(fd, "sentDate");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sentDate)) throw new inv.UserError("送付日を入力してください");
    await prisma.$transaction(async (tx) => {
      const d = await tx.deliveryLog.create({ data: { invoiceId: id, version: i.version, sentDate, method: str(fd, "method"), recipient: str(fd, "recipient"), sender: str(fd, "sender"), message: String(fd.get("message") ?? ""), notes: str(fd, "notes") } });
      await tx.invoice.update({ where: { id }, data: { sendStatus: "SENT" } });
      await audit("DELIVERY", "Invoice", id, { after: d }, tx);
    });
    return { ok: true, message: "送付済みとして記録しました" };
  });
}
export async function cancelDeliveryAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const d = await prisma.deliveryLog.update({ where: { id: int(fd, "id") }, data: { cancelledAt: new Date() } });
    const left = await prisma.deliveryLog.count({ where: { invoiceId: d.invoiceId, cancelledAt: null } });
    if (!left) await prisma.invoice.update({ where: { id: d.invoiceId }, data: { sendStatus: "UNSENT" } });
    await audit("DELIVERY_CANCEL", "Invoice", d.invoiceId, { before: d, reason: str(fd, "reason") });
  });
}

// ---------------- 入金 ----------------
export async function registerPaymentAction(input: PaymentInput): Promise<S> {
  return run(async () => {
    const id = await pay.registerPayment(input);
    if (input.bankTransactionId) await bank.recordMatch(input.bankTransactionId, id, input);
    return { ok: true, message: "入金を登録しました", data: id };
  });
}
export async function cancelPaymentAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await pay.cancelPayment(int(fd, "id"), str(fd, "reason"));
    return { ok: true, message: "入金を取り消しました（履歴は残っています）" };
  });
}
export async function editPaymentAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await pay.editPayment(int(fd, "id"), { paymentDate: str(fd, "paymentDate"), amount: parseYen(str(fd, "amount")), method: str(fd, "method"), notes: str(fd, "notes") }, str(fd, "reason"));
    return { ok: true, message: "入金を修正しました" };
  });
}
export async function applyUnappliedAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await pay.applyUnapplied(int(fd, "paymentId"), int(fd, "invoiceId"), parseYen(str(fd, "amount")));
    return { ok: true, message: "充当しました" };
  });
}
export async function refundAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await pay.refundPayment(int(fd, "paymentId"), parseYen(str(fd, "amount")), str(fd, "date"), str(fd, "notes"));
    return { ok: true, message: "返金を記録しました" };
  });
}
export async function decideAdjustmentAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const d = str(fd, "decision");
    if (!["APPROVED", "REJECTED", "CANCELLED"].includes(d)) throw new inv.UserError("操作が正しくありません");
    await pay.decideAdjustment(int(fd, "id"), d as "APPROVED");
    return { ok: true, message: d === "APPROVED" ? "承認しました" : "却下しました" };
  });
}
export async function addAdjustmentAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await pay.addAdjustment(int(fd, "invoiceId"), str(fd, "type"), parseYen(str(fd, "amount")), str(fd, "notes"));
    return { ok: true, message: "調整を登録しました（確認待ち）。承認すると未入金残高から差し引かれます。" };
  });
}

// ---------------- 銀行CSV ----------------
export async function stageCsvAction(fd: FormData): Promise<S> {
  return run(async () => {
    const file = fd.get("file") as File | null;
    if (!file || !file.size) throw new inv.UserError("CSVファイルを選んでください");
    const token = await bank.stageCsv(Buffer.from(await file.arrayBuffer()), file.name);
    return { ok: true, data: { token, fileName: file.name } };
  });
}
export async function previewCsvAction(token: string, opts: { mapping?: ColumnMapping; hasHeader?: boolean; encoding?: string; accountKey?: string }): Promise<S> {
  return run(async () => ({ ok: true, data: await bank.previewImport(token, opts) }));
}
export async function commitCsvAction(token: string, fileName: string, opts: { mapping: ColumnMapping; hasHeader: boolean; encoding?: string; accountKey: string; rowIndexes: number[]; templateName?: string }): Promise<S> {
  return run(async () => {
    const id = await bank.commitImport(token, fileName, opts);
    return { ok: true, message: "銀行明細を登録しました", data: id };
  });
}
export async function ignoreBankTxAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await bank.setIgnored(int(fd, "id"), str(fd, "ignored") === "1");
  });
}

// ---------------- バックアップ ----------------
export async function backupAction(): Promise<S> {
  return run(async () => {
    const b = await backup.createBackup("MANUAL");
    return { ok: true, message: `バックアップを作成しました：${b.path}${b.missing.length ? `（見つからないファイル ${b.missing.length}件は含まれていません）` : ""}` };
  });
}
export async function restoreAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    if (str(fd, "confirmText") !== "復元") throw new inv.UserError("確認のため「復元」と入力してください");
    const r = await backup.restoreBackup(str(fd, "name"));
    return { ok: true, message: `復元しました。復元前の状態は ${r.preBackup} に保存しています。戻したファイル：${r.restoredFiles}件` };
  });
}

// ---------------- その他 ----------------
export async function dismissNoticeAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    await dismissNotice(str(fd, "key"));
  });
}

/** 保存フォルダを開く（このパソコンで動いているときだけ。Mac: open / Windows: explorer） */
export async function openFolderAction(_: S, fd: FormData): Promise<S> {
  return run(async () => {
    const root = await rootDir();
    const backups = await backupDir();
    const target = path.resolve(str(fd, "path") || root);
    const rel = path.relative(root, target);
    const relB = path.relative(backups, target);
    if ((rel.startsWith("..") || path.isAbsolute(rel)) && (relB.startsWith("..") || path.isAbsolute(relB))) throw new inv.UserError("保存先フォルダの外は開けません");
    const dir = (await fs.stat(target).catch(() => null))?.isDirectory() ? target : path.dirname(target);
    const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
    await new Promise<void>((resolve, reject) => execFile(cmd, [dir], (err) => (err && process.platform !== "win32" ? reject(new inv.UserError(`フォルダを開けませんでした（${dir}）。この環境では対応していない可能性があります。`)) : resolve())));
    return { ok: true, message: `フォルダを開きました：${dir}` };
  });
}

export async function getDefaultRoot(): Promise<string> {
  return defaultRootDir();
}

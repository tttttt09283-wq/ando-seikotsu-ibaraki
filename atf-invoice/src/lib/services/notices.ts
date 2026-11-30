// 画面内のお知らせ（アプリ起動中に画面を開いたときに計算して表示。アプリ停止中は通知されません）
import { prisma } from "../db";
import { todayJST, diffDays, parts, monthEnd } from "../dates";
import { yen } from "../money";
import { listInvoices, ISSUED_WHERE } from "./queries";
import { lastBackup } from "./backup";
import { getSettings } from "./settings";

export interface Notice {
  key: string;
  level: "red" | "orange" | "blue" | "gray";
  title: string;
  body: string;
  href: string;
}

export async function buildNotices(today = todayJST()): Promise<Notice[]> {
  const s = await getSettings();
  const days = s.notifyDaysBefore.split(",").map((d) => Number(d.trim())).filter((d) => Number.isInteger(d) && d >= 0);
  const out: Notice[] = [];
  const invs = await listInvoices({ status: { in: ["ISSUED", "ISSUING", "DRAFT"] } }, today);
  for (const i of invs) {
    if (i.status === "ISSUING") {
      out.push({ key: `issuing-${i.id}`, level: "red", title: "発行処理が完了していない請求書", body: `${i.invoiceNumber}（${i.billToName}）のPDF作成・保存が完了していません。`, href: `/invoices/${i.id}` });
      continue;
    }
    if (i.status === "DRAFT") continue;
    if (i.sendStatus === "UNSENT") out.push({ key: `unsent-${i.id}-v${i.version}`, level: "orange", title: "未送付の請求書", body: `${i.invoiceNumber} ${i.billToName} ${yen(i.total)}`, href: `/invoices/${i.id}` });
    if (i.bal.outstanding > 0 && i.dueDate) {
      const left = diffDays(today, i.dueDate);
      if (left < 0) out.push({ key: `overdue-${i.id}-${i.dueDate}`, level: "red", title: `支払期限超過（${-left}日）`, body: `${i.invoiceNumber} ${i.billToName} 未入金 ${yen(i.bal.outstanding)}`, href: `/payments?filter=overdue` });
      else if (days.includes(left)) out.push({ key: `due${left}-${i.id}-${i.dueDate}`, level: left === 0 ? "red" : "orange", title: left === 0 ? "本日が支払期限" : `支払期限まであと${left}日`, body: `${i.invoiceNumber} ${i.billToName} 未入金 ${yen(i.bal.outstanding)}`, href: `/invoices/${i.id}` });
    }
  }
  const drafts = invs.filter((i) => i.status === "DRAFT").length;
  if (drafts) out.push({ key: `drafts-${today}`, level: "gray", title: "下書きの請求書", body: `${drafts}件の下書きがあります（まだ発行されていません）`, href: "/invoices?status=DRAFT" });
  // 月末の未請求日報
  const [y, m] = parts(today);
  const unbilled = await prisma.workLog.count({ where: { deletedAt: null, billingStatus: "UNBILLED", workDate: { lte: monthEnd(y, m) } } });
  if (unbilled && diffDays(today, monthEnd(y, m)) <= 5) out.push({ key: `unbilled-${y}-${m}`, level: "orange", title: "月末の未請求日報", body: `請求書を作っていない日報が${unbilled}件あります`, href: "/invoices/bulk" });
  else if (unbilled) out.push({ key: `unbilled-info-${today}`, level: "gray", title: "未請求の日報", body: `${unbilled}件`, href: "/worklogs?billing=UNBILLED" });
  const pendingFee = await prisma.paymentAdjustment.count({ where: { status: "PENDING" } });
  if (pendingFee) out.push({ key: `adj-${today}`, level: "orange", title: "確認待ちの差額（振込手数料など）", body: `${pendingFee}件。負担区分を確認して承認または却下してください`, href: "/payments?filter=partial" });
  const unmatched = await prisma.bankTransaction.count({ where: { status: { in: ["UNMATCHED", "PARTIAL"] }, deposit: { gt: 0 } } });
  if (unmatched) out.push({ key: `bank-${today}`, level: "blue", title: "入金確認が必要な銀行明細", body: `未照合の入金明細が${unmatched}件あります`, href: "/bank" });
  const last = await lastBackup();
  if (!last || diffDays(todayJST(last.createdAt), today) >= 1) {
    out.push({ key: `backup-${today}`, level: last ? "orange" : "red", title: "バックアップ未実施", body: last ? `最終バックアップ：${todayJST(last.createdAt)}` : "まだ一度もバックアップしていません", href: "/settings/backup" });
  }
  const dismissed = new Set((await prisma.notification.findMany({ where: { key: { in: out.map((o) => o.key) } } })).map((n) => n.key));
  return out.filter((o) => !dismissed.has(o.key));
}

export async function dismissNotice(key: string) {
  await prisma.notification.upsert({ where: { key }, update: { dismissedAt: new Date() }, create: { key } });
}

void ISSUED_WHERE;

// 送付文・入金確認依頼文の自動作成（送信はしない。コピーして使う）
import { jpDate, parts } from "./dates";
import { yen } from "./money";

export interface MsgInvoice {
  billToName: string;
  honorific: string;
  contactName: string;
  invoiceNumber: string | null;
  issueDate: string;
  total: number;
  outstanding: number;
  dueDate: string | null;
  periodEnd: string | null;
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{\{([^{}]+)\}\}/g, (_, k: string) => vars[k.trim()] ?? "");

function vars(inv: MsgInvoice, company: string) {
  const [, m] = parts(inv.periodEnd ?? inv.issueDate);
  return {
    取引先: `${inv.billToName} ${inv.honorific}`.trim(),
    担当者: inv.contactName ? `${inv.contactName}様` : "",
    会社名: company,
    月: String(m),
    請求日: jpDate(inv.issueDate),
    請求書番号: inv.invoiceNumber ?? "",
    請求金額: yen(inv.total),
    未入金額: yen(inv.outstanding),
    支払期限: jpDate(inv.dueDate),
  };
}

export const DEFAULT_SEND_LINE = `{{取引先}}
いつもお世話になっております。
{{会社名}}です。

{{月}}月分の請求書をお送りいたします。
請求書番号：{{請求書番号}}
ご請求金額：{{請求金額}}（税込）
お支払期限：{{支払期限}}

ご確認のほど、よろしくお願いいたします。`;

export const DEFAULT_SEND_MAIL = `件名：【{{会社名}}】{{月}}月分 請求書送付のご案内（{{請求書番号}}）

{{取引先}}
{{担当者}}

いつもお世話になっております。
{{会社名}}です。

{{月}}月分の請求書をお送りいたします。
添付のPDFをご確認ください。

・請求書番号：{{請求書番号}}
・請求日：{{請求日}}
・ご請求金額：{{請求金額}}（税込）
・お支払期限：{{支払期限}}

ご確認のほど、よろしくお願いいたします。`;

export const DEFAULT_REMIND_LINE = `{{取引先}}
いつもお世話になっております。
{{会社名}}です。

先日お送りいたしました請求書につきまして、
現時点でご入金の確認ができておりません。

請求書番号：{{請求書番号}}（{{請求日}}発行）
ご請求金額：{{請求金額}}
未入金額：{{未入金額}}
お支払期限：{{支払期限}}

お手数をおかけいたしますが、
ご確認いただけますと幸いです。

なお、行き違いでご入金いただいている場合は
何卒ご容赦ください。

よろしくお願いいたします。`;

export const DEFAULT_REMIND_MAIL = `件名：【{{会社名}}】ご入金確認のお願い（{{請求書番号}}）

{{取引先}}
{{担当者}}

いつもお世話になっております。
{{会社名}}です。

先日お送りいたしました請求書につきまして、
現時点でご入金の確認ができておりません。

・請求書番号：{{請求書番号}}
・請求日：{{請求日}}
・ご請求金額：{{請求金額}}
・未入金額：{{未入金額}}
・お支払期限：{{支払期限}}

お手数をおかけいたしますが、ご確認いただけますと幸いです。
なお、行き違いでご入金いただいている場合は何卒ご容赦ください。

よろしくお願いいたします。`;

export function buildMessage(tpl: string, inv: MsgInvoice, company: string): string {
  return fill(tpl, vars(inv, company)).replace(/\n{3,}/g, "\n\n").trim();
}

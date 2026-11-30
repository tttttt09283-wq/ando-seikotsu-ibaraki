// 銀行CSVの読み込み・列の対応付け・振込人名の正規化・照合候補の計算（純粋な関数のみ）
import Papa from "papaparse";
import iconv from "iconv-lite";
import crypto from "node:crypto";
import { isValidDate, ymd } from "./dates";
import { FEE_MIN, FEE_MAX, type BankField, type ColumnMapping, type MatchKind } from "./bank-labels";
export * from "./bank-labels";

export type Encoding = "UTF-8" | "UTF-8-BOM" | "SHIFT_JIS";

/** 文字コードを判定して文字列にする（UTF-8 BOM → UTF-8 として正しいか → CP932） */
export function decodeCsv(buf: Buffer, forced?: string): { text: string; encoding: Encoding } {
  if (forced === "SHIFT_JIS" || forced === "CP932") return { text: iconv.decode(buf, "cp932"), encoding: "SHIFT_JIS" };
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.subarray(3).toString("utf8"), encoding: "UTF-8-BOM" };
  }
  if (forced === "UTF-8") return { text: buf.toString("utf8"), encoding: "UTF-8" };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return { text, encoding: "UTF-8" };
  } catch {
    return { text: iconv.decode(buf, "cp932"), encoding: "SHIFT_JIS" };
  }
}

export function parseCsvRows(text: string): string[][] {
  const r = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
  return (r.data as string[][]).map((row) => row.map((c) => (c ?? "").trim()));
}

/**
 * 三菱UFJ銀行（三菱UFJダイレクトの入出金明細CSV）の想定ヘッダー。
 * 実際のCSVサンプルで未確認のため「推定」として扱い、取込時はプレビューで必ず確認する。
 */
export const MUFG_HEADER_GUESS = ["日付", "摘要", "摘要内容", "支払い金額", "預かり金額", "差引残高", "メモ", "未資金化区分", "入払区分"];

const HEADER_HINTS: Record<BankField, RegExp> = {
  txDate: /^(日付|取引日|年月日|お取引日|取引年月日|勘定日)$/,
  valueDate: /(起算日|入金日)/,
  payerName: /(振込依頼人|依頼人名|振込人|摘要内容|お取引内容|取引内容|内容)/,
  description: /^(摘要|メモ|備考|お取引区分)$/,
  deposit: /(預かり金額|預入金額|入金金額|入金額|お預入れ|入金|預り)/,
  withdrawal: /(支払い金額|支払金額|出金金額|出金額|お引出し|出金|引出)/,
  balance: /(残高)/,
  bankTxId: /(取引ID|取引番号|照会番号)/,
  direction: /(入払区分|入出金区分)/,
};

/** ヘッダー行から列の対応を推測する */
export function guessMapping(header: string[]): ColumnMapping {
  const map: ColumnMapping = {};
  const used = new Set<number>();
  const order: BankField[] = ["balance", "bankTxId", "direction", "valueDate", "txDate", "withdrawal", "deposit", "payerName", "description"];
  for (const f of order) {
    const idx = header.findIndex((h, i) => !used.has(i) && HEADER_HINTS[f].test(h.replace(/\s/g, "")));
    if (idx >= 0) {
      map[f] = idx;
      used.add(idx);
    }
  }
  return map;
}

/** 「2026/11/30」「2026年11月30日」「20261130」「R8.11.30」などを YYYY-MM-DD に */
export function parseBankDate(s: string): string | null {
  const t = (s ?? "").normalize("NFKC").trim();
  let m = t.match(/^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?/);
  if (m) {
    const d = ymd(+m[1], +m[2], +m[3]);
    return isValidDate(d) ? d : null;
  }
  m = t.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const d = ymd(+m[1], +m[2], +m[3]);
    return isValidDate(d) ? d : null;
  }
  m = t.match(/^(R|令和)\s*(\d{1,2}|元)[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/);
  if (m) {
    const y = (m[2] === "元" ? 1 : +m[2]) + 2018;
    const d = ymd(y, +m[3], +m[4]);
    return isValidDate(d) ? d : null;
  }
  return null;
}

export function parseBankAmount(s: string | undefined): number {
  const t = (s ?? "").normalize("NFKC").replace(/[,\s円¥]/g, "");
  if (!t || t === "-") return 0;
  const v = Number(t);
  if (!Number.isFinite(v)) return NaN;
  return Math.round(v);
}

export interface ParsedBankRow {
  rowIndex: number;
  txDate: string;
  valueDate: string | null;
  payerName: string;
  description: string;
  deposit: number;
  withdrawal: number;
  balance: number | null;
  bankTxId: string | null;
  error?: string;
}

export function mapRows(rows: string[][], mapping: ColumnMapping, hasHeader: boolean): ParsedBankRow[] {
  const out: ParsedBankRow[] = [];
  const get = (r: string[], f: BankField) => {
    const i = mapping[f];
    return i === undefined || i < 0 ? "" : (r[i] ?? "");
  };
  rows.forEach((r, i) => {
    if (hasHeader && i === 0) return;
    const txDate = parseBankDate(get(r, "txDate"));
    let deposit = parseBankAmount(get(r, "deposit"));
    let withdrawal = parseBankAmount(get(r, "withdrawal"));
    const dir = get(r, "direction");
    if (dir && mapping.deposit !== undefined && mapping.deposit === mapping.withdrawal) {
      const amt = parseBankAmount(get(r, "deposit"));
      deposit = /入/.test(dir) ? amt : 0;
      withdrawal = /出|払/.test(dir) ? amt : 0;
    }
    const balRaw = get(r, "balance");
    const balance = balRaw ? parseBankAmount(balRaw) : null;
    const payer = get(r, "payerName") || "";
    const row: ParsedBankRow = {
      rowIndex: i,
      txDate: txDate ?? "",
      valueDate: parseBankDate(get(r, "valueDate")),
      payerName: payer,
      description: get(r, "description"),
      deposit: Number.isNaN(deposit) ? 0 : deposit,
      withdrawal: Number.isNaN(withdrawal) ? 0 : withdrawal,
      balance: balance === null || Number.isNaN(balance) ? null : balance,
      bankTxId: get(r, "bankTxId") || null,
    };
    if (!txDate) row.error = "日付を読み取れません";
    else if (Number.isNaN(deposit) || Number.isNaN(withdrawal)) row.error = "金額を読み取れません";
    out.push(row);
  });
  return out;
}

/**
 * 重複判定キー。銀行取引IDがあればそれを使い、なければ 日付・金額・摘要・振込人・残高 を組み合わせる。
 * 同じ内容の行が同じファイルに複数ある場合（同日・同額・同一振込人の正当な複数入金）は、
 * 出現順の番号を加えて別の取引として扱う。
 */
export function dedupeKeys(rows: ParsedBankRow[], accountKey: string): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = r.bankTxId
      ? `${accountKey}|ID|${r.bankTxId}`
      : `${accountKey}|${r.txDate}|${r.deposit}|${r.withdrawal}|${normalizePayer(r.payerName)}|${r.description}|${r.balance ?? ""}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return crypto.createHash("sha256").update(`${base}#${n}`).digest("hex");
  });
}

const CORP_WORDS = [
  "カブシキガイシャ", "カブシキカイシャ", "ユウゲンガイシャ", "ユウゲンカイシャ", "ゴウドウガイシャ", "ゴウドウカイシャ",
  "株式会社", "有限会社", "合同会社", "合資会社", "合名会社", "一般社団法人", "社会福祉法人", "医療法人",
  "(カ)", "(ユ)", "(ド)", "(シヤ)", "(イ)", "カ)", "ユ)", "ド)", "(カ", "(ユ", "(ド", "㈱", "㈲", "(株)", "(有)", "(同)",
];

/** 振込人名の正規化：全角/半角・空白・ひらがな/カタカナ・小書き文字・法人略称の違いを吸収する */
export function normalizePayer(s: string): string {
  let t = (s ?? "").normalize("NFKC").toUpperCase();
  t = t.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)); // ひらがな→カタカナ
  t = t.replace(/[（]/g, "(").replace(/[）]/g, ")");
  for (const w of CORP_WORDS) t = t.split(w).join("");
  t = t.replace(/[ァィゥェォッャュョヮ]/g, (c) => ({ ァ: "ア", ィ: "イ", ゥ: "ウ", ェ: "エ", ォ: "オ", ッ: "ツ", ャ: "ヤ", ュ: "ユ", ョ: "ヨ", ヮ: "ワ" })[c] ?? c);
  t = t.replace(/[\s　・.,、。\-ー－()「」]/g, "");
  return t;
}

export interface MatchInvoice {
  id: number;
  invoiceNumber: string | null;
  customerId: number;
  customerName: string;
  outstanding: number;
  dueDate: string | null;
  issueDate: string;
}

export interface MatchCustomerName {
  customerId: number;
  names: string[]; // 正規化済みの 会社名・フリガナ・振込人名・別名
}

export interface MatchCandidate {
  kind: MatchKind;
  invoiceIds: number[];
  fee?: number;
  diff?: number;
  score: number;
  reason: string;
}

export function nameMatches(payerNorm: string, names: string[]): boolean {
  if (!payerNorm) return false;
  return names.some((n) => n && (n === payerNorm || (n.length >= 3 && payerNorm.includes(n)) || (payerNorm.length >= 3 && n.includes(payerNorm))));
}

/**
 * 1件の入金明細に対する照合候補を作る。候補を示すだけで、入金確定はユーザーの確認後に行う。
 */
export function findCandidates(
  tx: { deposit: number; payerName: string; description: string; txDate: string },
  invoices: MatchInvoice[],
  customers: MatchCustomerName[],
): { kind: MatchKind; candidates: MatchCandidate[] } {
  const amount = tx.deposit;
  const payerNorm = normalizePayer(tx.payerName || tx.description);
  const descNorm = (tx.description + " " + tx.payerName).normalize("NFKC").toUpperCase();
  const nameCustomerIds = new Set(customers.filter((c) => nameMatches(payerNorm, c.names)).map((c) => c.customerId));
  const open = invoices.filter((i) => i.outstanding > 0);
  const cands: MatchCandidate[] = [];

  // 摘要に請求書番号が含まれる
  for (const inv of open) {
    if (inv.invoiceNumber && descNorm.includes(inv.invoiceNumber.toUpperCase())) {
      const diff = inv.outstanding - amount;
      cands.push({ kind: diff === 0 ? "EXACT" : "AMOUNT_DIFF", invoiceIds: [inv.id], diff, score: 100, reason: "摘要に請求書番号あり" });
    }
  }
  for (const inv of open) {
    if (cands.some((c) => c.invoiceIds.length === 1 && c.invoiceIds[0] === inv.id)) continue;
    const nameOk = nameCustomerIds.has(inv.customerId);
    const diff = inv.outstanding - amount;
    if (diff === 0) {
      cands.push({ kind: "EXACT", invoiceIds: [inv.id], diff: 0, score: nameOk ? 90 : 40, reason: nameOk ? "振込人名・金額が一致" : "金額のみ一致（振込人名は不一致）" });
    } else if (diff >= FEE_MIN && diff <= FEE_MAX) {
      cands.push({ kind: "FEE_DEDUCTED", invoiceIds: [inv.id], fee: diff, diff, score: nameOk ? 80 : 30, reason: `差額${diff}円（振込手数料の可能性）` });
    } else if (nameOk) {
      cands.push({ kind: "AMOUNT_DIFF", invoiceIds: [inv.id], diff, score: 50, reason: `振込人名は一致・金額差 ${diff.toLocaleString()}円` });
    }
  }
  // 合算入金：同じ取引先の未入金請求書の組み合わせ（最大5件、支払期限の古い順）
  const byCustomer = new Map<number, MatchInvoice[]>();
  for (const inv of open) {
    if (!nameCustomerIds.has(inv.customerId)) continue;
    const arr = byCustomer.get(inv.customerId) ?? [];
    arr.push(inv);
    byCustomer.set(inv.customerId, arr);
  }
  for (const [, list] of byCustomer) {
    const sorted = [...list].sort((a, b) => (a.dueDate ?? a.issueDate).localeCompare(b.dueDate ?? b.issueDate)).slice(0, 12);
    const combos = subsets(sorted, 2, 5);
    for (const combo of combos) {
      const sum = combo.reduce((s, i) => s + i.outstanding, 0);
      const diff = sum - amount;
      if (diff === 0 || (diff >= FEE_MIN && diff <= FEE_MAX)) {
        cands.push({
          kind: "COMBINED",
          invoiceIds: combo.map((c) => c.id),
          diff,
          fee: diff || undefined,
          score: diff === 0 ? 85 : 70,
          reason: `${combo.length}件の合算${diff ? `（差額${diff}円）` : ""}`,
        });
      }
      if (cands.length > 30) break;
    }
  }
  cands.sort((a, b) => b.score - a.score);
  let kind: MatchKind = "NONE";
  if (cands.length === 0) kind = "NONE";
  else if (cands.filter((c) => c.score >= 80).length > 1 || (cands[0].score < 80 && cands.length > 1)) kind = "MULTIPLE";
  else kind = cands[0].kind;
  return { kind, candidates: cands.slice(0, 10) };
}

function subsets<T>(arr: T[], minSize: number, maxSize: number): T[][] {
  const out: T[][] = [];
  const rec = (start: number, cur: T[]) => {
    if (cur.length >= minSize) out.push([...cur]);
    if (cur.length === maxSize || out.length > 2000) return;
    for (let i = start; i < arr.length; i++) {
      cur.push(arr[i]);
      rec(i + 1, cur);
      cur.pop();
    }
  };
  rec(0, []);
  return out;
}

export function sha256(buf: Buffer | string): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

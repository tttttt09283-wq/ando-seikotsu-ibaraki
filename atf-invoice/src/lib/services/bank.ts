// 銀行CSVの取込・重複確認・照合（銀行のID・パスワードは扱わない。明細は外部へ送らない）
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../db";
import { audit } from "../audit";
import { dataDir } from "../env";
import { bankCsvFolderSegments } from "../paths";
import {
  decodeCsv,
  parseCsvRows,
  guessMapping,
  mapRows,
  dedupeKeys,
  normalizePayer,
  findCandidates,
  sha256,
  type ColumnMapping,
  type ParsedBankRow,
} from "../bank-csv";
import { UserError } from "./invoices";
import { rootDir } from "./settings";
import { recordFile, writeNoOverwrite } from "./files";
import { listInvoices, ISSUED_WHERE } from "./queries";

const MAX_CSV = 5 * 1024 * 1024;
const tmpDir = () => path.join(dataDir(), "tmp");

export async function stageCsv(buf: Buffer, fileName: string) {
  if (buf.length === 0) throw new UserError("ファイルが空です");
  if (buf.length > MAX_CSV) throw new UserError("CSVは5MB以下にしてください");
  if (!/\.(csv|txt)$/i.test(fileName)) throw new UserError("CSVファイル（.csv）を選んでください");
  if (buf.includes(0)) throw new UserError("CSVファイルではないようです（バイナリが含まれています）");
  const token = sha256(buf);
  await fs.mkdir(tmpDir(), { recursive: true });
  await fs.writeFile(path.join(tmpDir(), `${token}.csv`), buf);
  return token;
}

async function readStaged(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new UserError("取込データが不正です");
  try {
    return await fs.readFile(path.join(tmpDir(), `${token}.csv`));
  } catch {
    throw new UserError("取込データが見つかりません。もう一度ファイルを選んでください。");
  }
}

export interface ImportPreview {
  token: string;
  encoding: string;
  header: string[];
  sample: string[][];
  mapping: ColumnMapping;
  rows: (ParsedBankRow & { dedupeKey: string; duplicate: boolean })[];
  fileSeenBefore: boolean;
}

export async function previewImport(token: string, opts: { mapping?: ColumnMapping; hasHeader?: boolean; encoding?: string; accountKey?: string } = {}): Promise<ImportPreview> {
  const buf = await readStaged(token);
  const { text, encoding } = decodeCsv(buf, opts.encoding && opts.encoding !== "AUTO" ? opts.encoding : undefined);
  const all = parseCsvRows(text);
  if (!all.length) throw new UserError("CSVに行がありません");
  const hasHeader = opts.hasHeader ?? true;
  const header = hasHeader ? all[0] : all[0].map((_, i) => `列${i + 1}`);
  const mapping = opts.mapping ?? guessMapping(header);
  const rows = mapRows(all, mapping, hasHeader);
  const keys = dedupeKeys(rows, opts.accountKey ?? "");
  const existing = new Set((await prisma.bankTransaction.findMany({ where: { dedupeKey: { in: keys } }, select: { dedupeKey: true } })).map((t) => t.dedupeKey));
  const fileSeenBefore = !!(await prisma.bankImportBatch.findFirst({ where: { fileHash: token } }));
  return {
    token,
    encoding,
    header,
    sample: all.slice(0, 6),
    mapping,
    rows: rows.map((r, i) => ({ ...r, dedupeKey: keys[i], duplicate: existing.has(keys[i]) })),
    fileSeenBefore,
  };
}

/** 確認後に銀行明細として登録する（選ばれた行だけ）。CSV原本も保存する。 */
export async function commitImport(token: string, fileName: string, opts: { mapping: ColumnMapping; hasHeader: boolean; encoding?: string; accountKey: string; rowIndexes: number[]; templateName?: string }) {
  const p = await previewImport(token, opts);
  const chosen = p.rows.filter((r) => opts.rowIndexes.includes(r.rowIndex) && !r.error);
  if (!chosen.length) throw new UserError("登録する明細を選んでください");
  const buf = await readStaged(token);
  // 原本は明細の対象年月（最も多い年月）のフォルダへ保存
  const months = new Map<string, number>();
  for (const r of chosen) months.set(r.txDate.slice(0, 7), (months.get(r.txDate.slice(0, 7)) ?? 0) + 1);
  const ym = [...months.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const safeName = path.basename(fileName).replace(/[^\w.\-　-鿿＀-￯]/g, "_");
  const target = await writeNoOverwrite(await rootDir(), bankCsvFolderSegments(ym), `${ym.replace("-", "")}_${safeName}`, buf);
  const batchId = await prisma.$transaction(async (tx) => {
    const f = await recordFile({ kind: "BANK_CSV", absPath: target, buf, mime: "text/csv", docDate: `${ym}-01` }, tx);
    const batch = await tx.bankImportBatch.create({
      data: { fileName, fileHash: token, encoding: p.encoding, accountKey: opts.accountKey, rowCount: p.rows.length, importedCount: chosen.length, skippedCount: p.rows.length - chosen.length, originalFileId: f.id },
    });
    for (const r of chosen) {
      await tx.bankTransaction.create({
        data: {
          batchId: batch.id,
          accountKey: opts.accountKey,
          txDate: r.txDate,
          valueDate: r.valueDate,
          payerName: r.payerName,
          payerNormalized: normalizePayer(r.payerName),
          description: r.description,
          deposit: r.deposit,
          withdrawal: r.withdrawal,
          balance: r.balance,
          bankTxId: r.bankTxId,
          dedupeKey: r.dedupeKey,
          status: r.deposit > 0 ? "UNMATCHED" : "IGNORED",
        },
      });
    }
    if (opts.templateName?.trim()) {
      const name = opts.templateName.trim().slice(0, 50);
      await tx.bankCsvTemplate.upsert({
        where: { name },
        update: { mappingJson: JSON.stringify(opts.mapping), hasHeader: opts.hasHeader, encoding: opts.encoding ?? "AUTO", accountKey: opts.accountKey },
        create: { name, mappingJson: JSON.stringify(opts.mapping), hasHeader: opts.hasHeader, encoding: opts.encoding ?? "AUTO", accountKey: opts.accountKey },
      });
    }
    await audit("IMPORT", "BankImportBatch", batch.id, { after: { fileName, rows: chosen.length, file: target } }, tx);
    return batch.id;
  });
  await fs.rm(path.join(tmpDir(), `${token}.csv`), { force: true });
  return batchId;
}

/** 照合候補（ユーザーが確認してから入金登録する） */
export async function candidatesFor(txIds: number[]) {
  const txs = await prisma.bankTransaction.findMany({ where: { id: { in: txIds } }, include: { payments: { where: { status: "ACTIVE" } } } });
  const invoices = (await listInvoices(ISSUED_WHERE)).filter((i) => i.bal.outstanding > 0);
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, include: { aliases: true } });
  const names = customers.map((c) => ({
    customerId: c.id,
    names: [c.name, c.nameKana, c.payerName, ...c.aliases.map((a) => a.alias)].filter(Boolean).map(normalizePayer).filter(Boolean),
  }));
  const minv = invoices.map((i) => ({ id: i.id, invoiceNumber: i.invoiceNumber, customerId: i.customerId, customerName: i.customer.name, outstanding: i.bal.outstanding, dueDate: i.dueDate, issueDate: i.issueDate }));
  return txs.map((t) => {
    const remaining = t.deposit - t.payments.reduce((s, p) => s + p.amount, 0);
    const res = findCandidates({ deposit: remaining, payerName: t.payerName, description: t.description, txDate: t.txDate }, minv, names);
    return { tx: t, remaining, ...res, invoices: minv.filter((i) => res.candidates.some((c) => c.invoiceIds.includes(i.id))) };
  });
}

export async function setIgnored(txId: number, ignored: boolean) {
  const t = await prisma.bankTransaction.findUnique({ where: { id: txId }, include: { payments: { where: { status: "ACTIVE" } } } });
  if (!t) throw new UserError("明細が見つかりません");
  if (ignored && t.payments.length) throw new UserError("入金登録済みの明細です。先に照合を取り消してください。");
  await prisma.bankTransaction.update({ where: { id: txId }, data: { status: ignored ? "IGNORED" : "UNMATCHED" } });
  await prisma.bankReconciliation.create({ data: { bankTransactionId: txId, action: ignored ? "IGNORE" : "UNIGNORE" } });
}

export async function recordMatch(txId: number, paymentId: number, detail: unknown) {
  await prisma.bankReconciliation.create({ data: { bankTransactionId: txId, paymentId, action: "MATCH", detailJson: JSON.stringify(detail) } });
}

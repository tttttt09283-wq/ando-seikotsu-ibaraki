// ファイル保存の共通処理：上書き禁止・ハッシュ記録・存在確認
import fs from "node:fs/promises";
import path from "node:path";
import { sha256 } from "../bank-csv";
import { prisma, type Tx } from "../db";
import { safeJoin } from "../paths";

export class SaveError extends Error {}

/** 既存ファイルを上書きせずに保存する。同名があれば「_2」「_3」…を付ける。 */
export async function writeNoOverwrite(root: string, segments: string[], fileName: string, data: Buffer): Promise<string> {
  const dir = safeJoin(root, ...segments);
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch (e) {
    throw new SaveError(`フォルダを作成できませんでした：${dir}（${(e as Error).message}）。保存先の設定と、フォルダへの書き込み権限を確認してください。`);
  }
  const ext = path.extname(fileName);
  const stem = fileName.slice(0, fileName.length - ext.length);
  for (let i = 1; i < 1000; i++) {
    const name = i === 1 ? fileName : `${stem}_${i}${ext}`;
    const target = safeJoin(dir, name);
    try {
      await fs.writeFile(target, data, { flag: "wx" });
      // 書き込み後に読み直して内容を確認する
      const check = await fs.readFile(target);
      if (sha256(check) !== sha256(data)) throw new SaveError("保存したファイルの内容が一致しません");
      return target;
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.code === "EEXIST") continue;
      if (e instanceof SaveError) throw e;
      throw new SaveError(`ファイルを保存できませんでした：${target}（${err.code ?? err.message}）。保存先が存在するか、容量・権限を確認してください。`);
    }
  }
  throw new SaveError("同じ名前のファイルが多すぎます");
}

export async function recordFile(
  data: { kind: string; absPath: string; buf: Buffer; mime: string; invoiceId?: number | null; version?: number | null; customerId?: number | null; docDate?: string | null },
  tx: Tx = prisma,
) {
  return tx.fileRecord.create({
    data: {
      kind: data.kind,
      absPath: data.absPath,
      fileName: path.basename(data.absPath),
      sha256: sha256(data.buf),
      size: data.buf.length,
      mime: data.mime,
      invoiceId: data.invoiceId ?? null,
      version: data.version ?? null,
      customerId: data.customerId ?? null,
      docDate: data.docDate ?? null,
    },
  });
}

export type FileState = "OK" | "MISSING" | "CHANGED";
/** PDFが移動・削除・書き換えされていないか確認する */
export async function checkFile(f: { absPath: string; sha256: string }): Promise<FileState> {
  try {
    const buf = await fs.readFile(f.absPath);
    return sha256(buf) === f.sha256 ? "OK" : "CHANGED";
  } catch {
    return "MISSING";
  }
}

export async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

const IMAGE_SIGS: { mime: string; ext: string; sig: number[] }[] = [
  { mime: "image/png", ext: ".png", sig: [0x89, 0x50, 0x4e, 0x47] },
  { mime: "image/jpeg", ext: ".jpg", sig: [0xff, 0xd8, 0xff] },
];
/** アップロード画像の検査（拡張子ではなく中身で判定。PNG/JPEGのみ・2MBまで） */
export function validateImage(buf: Buffer): { mime: string; ext: string } {
  if (buf.length === 0) throw new Error("ファイルが空です");
  if (buf.length > 2 * 1024 * 1024) throw new Error("画像は2MB以下にしてください");
  const hit = IMAGE_SIGS.find((s) => s.sig.every((b, i) => buf[i] === b));
  if (!hit) throw new Error("PNG または JPEG の画像を選んでください");
  return hit;
}
export function validatePdf(buf: Buffer, maxMb = 20) {
  if (buf.length > maxMb * 1024 * 1024) throw new Error(`PDFは${maxMb}MB以下にしてください`);
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("PDFファイルではありません");
}

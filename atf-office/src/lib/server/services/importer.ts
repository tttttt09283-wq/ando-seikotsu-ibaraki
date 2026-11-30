// 既存の Excel / スプレッドシート（CSVで保存したもの）からのデータ移行。取込前にプレビューと重複チェックを行う。
import "server-only";
import Papa from "papaparse";
import iconv from "iconv-lite";
import type { Tx } from "../db";

export type ImportKind = "staff" | "clients";
const TYPE: Record<string, string> = { 人工単価: "manday", 日当: "daily", 固定給: "monthly", 月給: "monthly", 外注: "outsource" };

export function decode(buf: Buffer): string {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString("utf8");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return iconv.decode(buf, "cp932"); }
}

export async function previewImport(tx: Tx, kind: ImportKind, text: string) {
  const rows = (Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data as string[][]).map((r) => r.map((c) => String(c ?? "").normalize("NFKC").trim()));
  const body = rows.slice(1);
  const existing = new Set((kind === "staff" ? await tx`select name from employees` : await tx`select name from clients`).map((r) => r.name as string));
  const seen = new Set<string>();
  return body.map((r, i) => {
    const name = (r[0] ?? "").replace(/\s+/g, " ");
    let status: "new" | "duplicate" | "error" = "new";
    let note = "";
    if (!name) { status = "error"; note = "名前が空欄です"; }
    else if (existing.has(name)) { status = "duplicate"; note = "すでに登録されています（取り込みません）"; }
    else if (seen.has(name)) { status = "duplicate"; note = "ファイルの中で重複しています"; }
    if (kind === "staff" && status === "new" && r[2] && !TYPE[r[2]]) { status = "error"; note = `形態「${r[2]}」は 人工単価・日当・固定給・外注 のどれかにしてください`; }
    seen.add(name);
    return { row: i + 2, name, kana: r[1] ?? "", extra: r[2] ?? "", status, note };
  });
}

export async function commitImport(tx: Tx, kind: ImportKind, text: string) {
  const p = (await previewImport(tx, kind, text)).filter((r) => r.status === "new");
  for (const r of p) {
    if (kind === "staff") await tx`insert into employees (name, kana, employment_type) values (${r.name}, ${r.kana}, ${TYPE[r.extra] ?? "manday"})`;
    else await tx`insert into clients (name, kana) values (${r.name}, ${r.kana})`;
  }
  return p.length;
}

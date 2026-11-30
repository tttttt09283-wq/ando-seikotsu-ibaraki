// CSV出力（Excelで文字化けしないよう UTF-8 BOM 付き、CSVインジェクション対策あり）

/** =, +, -, @, タブ, 改行で始まるセルは式として実行されないよう先頭に ' を付ける */
export function neutralize(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (typeof v === "number") return s; // 数値（負の数を含む）はそのまま
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

export function csvCell(v: unknown): string {
  const s = neutralize(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  return "﻿" + lines.join("\r\n") + "\r\n";
}

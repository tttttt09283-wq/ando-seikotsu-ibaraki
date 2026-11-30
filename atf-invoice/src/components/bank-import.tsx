"use client";
// 銀行CSV取込：ファイル選択 → 文字コード判定 → 列の確認 → プレビュー → 重複チェック → 登録
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Alert, TableWrap, Badge } from "./ui";
import { stageCsvAction, previewCsvAction, commitCsvAction } from "@/app/actions";
import { BANK_FIELD_LABELS, type BankField, type ColumnMapping } from "@/lib/bank-labels";
import type { ImportPreview } from "@/lib/services/bank";
import { yen } from "@/lib/money";

const FIELDS = Object.keys(BANK_FIELD_LABELS) as BankField[];

export function BankImport({ templates }: { templates: { id: number; name: string; mappingJson: string; hasHeader: boolean; encoding: string; accountKey: string }[] }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [fileName, setFileName] = useState("");
  const [p, setP] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [hasHeader, setHasHeader] = useState(true);
  const [encoding, setEncoding] = useState("AUTO");
  const [accountKey, setAccountKey] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [chosen, setChosen] = useState<number[]>([]);
  const [msg, setMsg] = useState<{ tone: "red" | "green"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh(next: { mapping?: ColumnMapping; hasHeader?: boolean; encoding?: string; accountKey?: string } = {}, tk = token) {
    const opts = { mapping: next.mapping ?? (Object.keys(mapping).length ? mapping : undefined), hasHeader: next.hasHeader ?? hasHeader, encoding: next.encoding ?? encoding, accountKey: next.accountKey ?? accountKey };
    const r = await previewCsvAction(tk, opts);
    if (r?.error) return setMsg({ tone: "red", text: r.error });
    const pv = r?.data as ImportPreview;
    setP(pv);
    setMapping(pv.mapping);
    setChosen(pv.rows.filter((x) => !x.error && !x.duplicate).map((x) => x.rowIndex));
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    setMsg(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const r = await stageCsvAction(fd);
      if (r?.error) return setMsg({ tone: "red", text: r.error });
      const d = r?.data as { token: string; fileName: string };
      setToken(d.token);
      setFileName(d.fileName);
      await refresh({}, d.token);
    } finally {
      setBusy(false);
    }
  }

  const applyTemplate = async (id: string) => {
    const t = templates.find((x) => x.id === Number(id));
    if (!t) return;
    const m = JSON.parse(t.mappingJson) as ColumnMapping;
    setHasHeader(t.hasHeader);
    setEncoding(t.encoding);
    setAccountKey(t.accountKey);
    setTemplateName(t.name);
    if (token) await refresh({ mapping: m, hasHeader: t.hasHeader, encoding: t.encoding, accountKey: t.accountKey });
    else setMapping(m);
  };

  async function commit() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await commitCsvAction(token, fileName, { mapping, hasHeader, encoding, accountKey, rowIndexes: chosen, templateName });
      if (r?.error) return setMsg({ tone: "red", text: r.error });
      setMsg({ tone: "green", text: `${chosen.length}件の明細を登録しました。下の一覧で照合してください。` });
      setP(null);
      setToken("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const dupCount = p?.rows.filter((r) => r.duplicate).length ?? 0;
  return (
    <div className="space-y-3">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="1. CSVファイルを選ぶ" hint="UTF-8・UTF-8(BOM付き)・Shift-JIS(CP932)に対応。5MBまで"><input type="file" accept=".csv,.txt,text/csv" onChange={(e) => onFile(e.target.files?.[0])} disabled={busy} className="block w-full rounded-lg border border-slate-300 bg-white p-2" /></Field>
        {templates.length > 0 && <Field label="保存した列設定（銀行ごと）"><Select value="" onChange={(e) => applyTemplate(e.target.value)}><option value="">選ぶ…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>}
        <Field label="口座の識別名" hint="例：三菱UFJ 普通1234567。重複判定に使います"><Input value={accountKey} onChange={(e) => setAccountKey(e.target.value)} onBlur={() => token && refresh({ accountKey })} /></Field>
      </div>
      {p && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Badge tone="blue">判定した文字コード：{p.encoding === "SHIFT_JIS" ? "Shift-JIS（CP932）" : p.encoding === "UTF-8-BOM" ? "UTF-8（BOM付き）" : "UTF-8"}</Badge>
            <Field label="文字コード"><Select value={encoding} onChange={(e) => { setEncoding(e.target.value); refresh({ encoding: e.target.value }); }} className="w-44"><option value="AUTO">自動判定</option><option value="UTF-8">UTF-8</option><option value="SHIFT_JIS">Shift-JIS</option></Select></Field>
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={hasHeader} onChange={(e) => { setHasHeader(e.target.checked); refresh({ hasHeader: e.target.checked }); }} className="h-5 w-5" />1行目は見出し</label>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-bold">2. 列の対応を確認（各項目がCSVのどの列か）</h3>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {FIELDS.map((f) => (
                <Field key={f} label={BANK_FIELD_LABELS[f]}>
                  <Select value={mapping[f] ?? -1} onChange={(e) => { const m = { ...mapping, [f]: Number(e.target.value) }; setMapping(m); refresh({ mapping: m }); }}>
                    <option value={-1}>（使わない）</option>
                    {p.header.map((h, i) => <option key={i} value={i}>{i + 1}列目：{h}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-500">三菱UFJ銀行の明細CSV（日付・摘要・摘要内容・支払い金額・預かり金額・差引残高…）の見出しは自動で推測します。実際のCSVで正しく対応しているか必ず確認してください。</p>
          </div>
          {p.fileSeenBefore && <Alert tone="orange">このファイルは以前にも取り込まれています。重複に注意してください。</Alert>}
          {dupCount > 0 && <Alert tone="orange">登録済みの明細と同じ内容が {dupCount}件 あります（重複の疑い）。初期状態では選択を外しています。同日・同額の別の入金であれば、チェックを入れて登録できます。</Alert>}
          <div>
            <h3 className="mb-1 text-sm font-bold">3. 取込プレビュー（登録する行を選択）</h3>
            <TableWrap>
              <table className="data">
                <thead><tr><th><input type="checkbox" className="h-5 w-5" aria-label="すべて選択" checked={chosen.length === p.rows.filter((r) => !r.error).length} onChange={(e) => setChosen(e.target.checked ? p.rows.filter((r) => !r.error).map((r) => r.rowIndex) : [])} /></th><th>行</th><th>取引日</th><th>振込人名</th><th>摘要</th><th className="num">入金</th><th className="num">出金</th><th className="num">残高</th><th>確認</th></tr></thead>
                <tbody>
                  {p.rows.map((r) => (
                    <tr key={r.rowIndex} className={r.error ? "bg-red-50" : r.duplicate ? "bg-orange-50" : ""}>
                      <td><input type="checkbox" disabled={!!r.error} checked={chosen.includes(r.rowIndex)} onChange={(e) => setChosen(e.target.checked ? [...chosen, r.rowIndex] : chosen.filter((x) => x !== r.rowIndex))} className="h-5 w-5" aria-label={`${r.rowIndex + 1}行目`} /></td>
                      <td>{r.rowIndex + 1}</td><td>{r.txDate}</td><td>{r.payerName}</td><td>{r.description}</td>
                      <td className="num">{r.deposit ? yen(r.deposit) : ""}</td><td className="num">{r.withdrawal ? yen(r.withdrawal) : ""}</td><td className="num">{r.balance !== null ? yen(r.balance) : ""}</td>
                      <td>{r.error ? <Badge tone="red">{r.error}</Badge> : r.duplicate ? <Badge tone="orange">重複の疑い</Badge> : <Badge tone="green">新規</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="この列設定を保存する名前（任意）"><Input value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="例：三菱UFJ銀行" /></Field>
            <Button size="lg" onClick={commit} disabled={busy || !chosen.length}>選んだ{chosen.length}件を銀行明細として登録</Button>
          </div>
          <p className="text-xs text-slate-500">登録しても入金済みにはなりません。登録後に照合候補を確認して、入金を確定してください。CSVの原本は保存先フォルダ（銀行明細/年/月）に保管します。銀行明細を外部へ送信することはありません。</p>
        </>
      )}
    </div>
  );
}

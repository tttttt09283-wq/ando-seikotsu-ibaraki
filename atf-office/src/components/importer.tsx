"use client";
import { useActionState, useState } from "react";
import { importPreviewAction, importCommitAction } from "@/app/actions";
import { Button, Select, Alert, TableWrap, Badge } from "./ui";

type Row = { row: number; name: string; kana: string; extra: string; status: string; note: string };
export function Importer() {
  const [state, act, pending] = useActionState(importPreviewAction, null);
  const [msg, setMsg] = useState<string | null>(null);
  const data = state?.data as { kind: "staff" | "clients"; text: string; rows: Row[] } | undefined;
  return (
    <div className="space-y-3">
      <form action={act} className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-bold">取り込むもの<Select name="kind" className="mt-1 w-44"><option value="staff">スタッフ</option><option value="clients">取引先</option></Select></label>
        <label className="text-sm font-bold">CSVファイル<input type="file" name="file" accept=".csv,text/csv" className="mt-1 block rounded border border-slate-300 bg-white p-2" /></label>
        <Button type="submit" variant="secondary" disabled={pending}>プレビュー</Button>
      </form>
      <p className="text-xs text-slate-500">Excel では「名前を付けて保存 → CSV」で保存します。1行目は見出し。スタッフ：氏名, フリガナ, 形態（人工単価・日当・固定給・外注）／取引先：取引先名, フリガナ</p>
      {state?.error && <Alert tone="red">{state.error}</Alert>}
      {msg && <Alert tone="green">{msg}</Alert>}
      {data && (
        <>
          <TableWrap><table className="data"><thead><tr><th>行</th><th>名前</th><th>フリガナ</th><th>形態</th><th>判定</th></tr></thead><tbody>
            {data.rows.map((r) => <tr key={r.row}><td>{r.row}</td><td>{r.name}</td><td>{r.kana}</td><td>{r.extra}</td><td>{r.status === "new" ? <Badge tone="green">新規</Badge> : r.status === "duplicate" ? <Badge tone="orange">重複</Badge> : <Badge tone="red">エラー</Badge>} <span className="text-xs">{r.note}</span></td></tr>)}
          </tbody></table></TableWrap>
          <Button size="lg" onClick={async () => { const r = await importCommitAction(data.kind, data.text); setMsg(r?.message ?? r?.error ?? ""); }} disabled={!data.rows.some((r) => r.status === "new")}>新規の{data.rows.filter((r) => r.status === "new").length}件を取り込む</Button>
        </>
      )}
    </div>
  );
}

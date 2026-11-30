"use client";
import { useState } from "react";
import { Button, Alert, TableWrap, Input } from "./ui";
import { ActionForm, SubmitButton, Modal } from "./client";
import { restoreAction } from "@/app/actions";

type B = { name: string; date: string; time: string; kind: string; size: number };
type Info = { manifest: { createdAt: string; companyName: string; files: number; missingFiles: string[] }; shaOk: boolean; integrity: { ok: boolean; message: string; counts: Record<string, number> }; fileCount: number };

export function RestorePanel({ backups }: { backups: B[] }) {
  const [sel, setSel] = useState<string | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  async function inspect(name: string) {
    setSel(name);
    setInfo(null);
    setErr("");
    setLoading(true);
    try {
      const r = await fetch(`/api/backup/inspect?name=${encodeURIComponent(name)}`);
      if (!r.ok) setErr(await r.text());
      else setInfo(await r.json());
    } finally {
      setLoading(false);
    }
  }
  const label: Record<string, string> = { MANUAL: "手動", AUTO: "自動", PRE_RESTORE: "復元前" };
  return (
    <div>
      {!backups.length ? <p className="text-sm text-slate-500">バックアップがまだありません。</p> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>日付</th><th>時刻</th><th>種類</th><th className="num">サイズ</th><th /></tr></thead>
            <tbody>{backups.map((b) => <tr key={b.name}><td>{b.date}</td><td>{b.time.replace(/(\d\d)(\d\d)(\d\d)/, "$1:$2:$3")}</td><td>{label[b.kind] ?? b.kind}</td><td className="num">{(b.size / 1024 / 1024).toFixed(2)} MB</td><td><Button size="sm" variant="secondary" onClick={() => inspect(b.name)}>内容を確認して復元</Button></td></tr>)}</tbody>
          </table>
        </TableWrap>
      )}
      {sel && (
        <Modal title="バックアップからの復元" onClose={() => setSel(null)} wide>
          <p className="mb-2 break-all text-sm font-bold">{sel}</p>
          {loading && <p>内容を確認しています…</p>}
          {err && <Alert tone="red">{err}</Alert>}
          {info && (
            <div className="space-y-3">
              <Alert tone={info.integrity.ok && info.shaOk ? "green" : "red"}>整合性の検証：{info.integrity.ok && info.shaOk ? "問題ありません" : `問題があります（${info.integrity.message}）。復元できません。`}</Alert>
              <ul className="text-sm">
                <li>作成日時：{new Date(info.manifest.createdAt).toLocaleString("ja-JP")}</li>
                <li>会社名：{info.manifest.companyName}</li>
                <li>請求書：{info.integrity.counts.Invoice}件、取引先：{info.integrity.counts.Customer}件、日報：{info.integrity.counts.WorkLog}件、入金：{info.integrity.counts.Payment}件</li>
                <li>含まれるファイル：{info.fileCount}件</li>
              </ul>
              {info.integrity.ok && info.shaOk && (
                <ActionForm action={restoreAction} onDone={() => setSel(null)} className="space-y-2">
                  <input type="hidden" name="name" value={sel} />
                  <Alert tone="orange">復元すると、現在のデータがこのバックアップの時点に置き換わります。復元の直前に、現在の状態を自動でバックアップします（「復元前」）。保存先にあるPDFなどのファイルは上書きせず、足りないファイルだけを戻します。</Alert>
                  <label className="block text-sm font-bold">確認のため「復元」と入力してください<Input name="confirmText" autoComplete="off" /></label>
                  <SubmitButton variant="danger" pendingText="復元中…">復元する</SubmitButton>
                </ActionForm>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

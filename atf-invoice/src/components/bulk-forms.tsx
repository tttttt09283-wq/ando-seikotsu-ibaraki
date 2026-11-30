"use client";
import { useState } from "react";
import Link from "next/link";
import { ActionForm, SubmitButton, Modal } from "./client";
import { Button, Alert, TableWrap, Badge } from "./ui";
import { bulkCreateAction, bulkIssueAction } from "@/app/actions";
import { yen, formatQuantity } from "@/lib/money";
import type { BulkPreviewRow } from "@/lib/services/worklogs";

export function BulkCreateForm({ rows, year, month, mode, issueDate }: { rows: BulkPreviewRow[]; year: number; month: number; mode: string; issueDate: string }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ActionForm action={bulkCreateAction}>
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="issueDate" value={issueDate} />
      <TableWrap>
        <table className="data">
          <thead><tr><th>作成</th><th>取引先</th><th>対象期間</th><th className="num">日報</th><th className="num">税抜</th><th className="num">消費税</th><th className="num">税込請求額</th><th>支払期限</th><th>確認</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const shared = r.logs.filter((l) => l.inOtherDraft).length;
              return (
                <tr key={r.customerId}>
                  <td><input type="checkbox" name="customerId" value={r.customerId} defaultChecked={shared < r.logs.length} className="h-5 w-5" aria-label={`${r.customerName}の下書きを作る`} /></td>
                  <td className="font-bold">{r.customerName}</td>
                  <td className="whitespace-nowrap">{r.period.start}〜{r.period.end}</td>
                  <td className="num">{r.logs.length}件{shared > 0 && <div><Badge tone="orange">{shared}件は他の下書きに含まれています（除外）</Badge></div>}</td>
                  <td className="num">{yen(r.subtotal)}</td>
                  <td className="num">{yen(r.tax)}</td>
                  <td className="num font-bold">{yen(r.total)}</td>
                  <td>{r.dueDate}</td>
                  <td><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(r.customerId)}>対象日報を見る</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <SubmitButton size="lg">選んだ取引先の下書きを一括作成</SubmitButton>
        <span className="text-sm text-slate-600">ここではまだ正式発行しません。下書きの内容を確認してから発行します。</span>
      </div>
      {open !== null && (() => {
        const r = rows.find((x) => x.customerId === open)!;
        return (
          <Modal title={`${r.customerName} の対象日報`} onClose={() => setOpen(null)} wide>
            <TableWrap>
              <table className="data">
                <thead><tr><th>作業日</th><th>現場</th><th className="num">人工</th><th className="num">合計（税抜）</th><th>注意</th></tr></thead>
                <tbody>{r.logs.map((l) => <tr key={l.id}><td><Link href={`/worklogs/${l.id}`} className="underline">{l.workDate}</Link></td><td>{l.siteName}</td><td className="num">{formatQuantity(l.manDaysX1000)}</td><td className="num">{yen(l.total)}</td><td>{l.inOtherDraft && <Badge tone="orange">他の下書きに含まれる</Badge>}</td></tr>)}</tbody>
              </table>
            </TableWrap>
          </Modal>
        );
      })()}
    </ActionForm>
  );
}

export function BulkIssueForm({ drafts }: { drafts: { id: number; customer: string; total: number; issueDate: string; dueDate: string | null; items: number }[] }) {
  const [confirm, setConfirm] = useState(false);
  const [sel, setSel] = useState<number[]>([]);
  return (
    <ActionForm action={bulkIssueAction} onDone={() => setConfirm(false)}>
      <TableWrap>
        <table className="data">
          <thead><tr><th><input type="checkbox" aria-label="すべて選ぶ" className="h-5 w-5" checked={sel.length === drafts.length && drafts.length > 0} onChange={(e) => setSel(e.target.checked ? drafts.map((d) => d.id) : [])} /></th><th>下書き</th><th>取引先</th><th>請求日</th><th>支払期限</th><th className="num">明細</th><th className="num">税込請求額</th></tr></thead>
          <tbody>
            {drafts.map((d) => (
              <tr key={d.id}>
                <td><input type="checkbox" name="invoiceId" value={d.id} className="h-5 w-5" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} aria-label={`${d.customer}を選ぶ`} /></td>
                <td><Link href={`/invoices/${d.id}`} className="font-bold text-navy-700 underline">#{d.id} 内容を確認</Link></td>
                <td>{d.customer}</td><td>{d.issueDate}</td><td>{d.dueDate}</td><td className="num">{d.items}</td><td className="num font-bold">{yen(d.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <div className="mt-3"><Button type="button" disabled={!sel.length} onClick={() => setConfirm(true)} size="lg">選んだ{sel.length}件を正式発行してPDFを保存</Button></div>
      {confirm && (
        <Modal title="一括発行の確認" onClose={() => setConfirm(false)}>
          <Alert tone="orange" className="mb-3">次の{sel.length}件を正式発行します。請求書番号が確定し、PDFが保存されます。</Alert>
          <ul className="mb-3 text-sm">{drafts.filter((d) => sel.includes(d.id)).map((d) => <li key={d.id}>{d.customer}：{yen(d.total)}</li>)}</ul>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setConfirm(false)}>やめる</Button><SubmitButton>発行する</SubmitButton></div>
        </Modal>
      )}
    </ActionForm>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Card, Badge, LinkButton, Alert, TableWrap, Stat } from "@/components/ui";
import { ConfirmAction, ActionForm, SubmitButton, MessageBox, SharePdfButton } from "@/components/client";
import { InvoiceStatusBadge } from "@/components/badges";
import { DeliveryForm, AdjustmentForm } from "@/components/invoice-actions";
import { listInvoices } from "@/lib/services/queries";
import { issueChecks } from "@/lib/services/invoices";
import { checkFile } from "@/lib/services/files";
import { getSettings } from "@/lib/services/settings";
import { yen, formatQuantity, taxLabel } from "@/lib/money";
import { nowJSTString, todayJST } from "@/lib/dates";
import { ISSUE_STATUS, SEND_METHOD, PAY_METHOD, ADJ_STATUS, ADJ_TYPE } from "@/lib/labels";
import { buildMessage, DEFAULT_SEND_LINE, DEFAULT_SEND_MAIL, DEFAULT_REMIND_LINE, DEFAULT_REMIND_MAIL } from "@/lib/messages";
import { issueAction, retryIssueAction, cancelInvoiceAction, copyInvoiceAction, reissueAction, decideAdjustmentAction, cancelDeliveryAction, openFolderAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function InvoiceDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ confirm?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const [inv] = await listInvoices({ id });
  if (!inv) notFound();
  const full = await prisma.invoice.findUniqueOrThrow({
    where: { id },
    include: {
      items: { orderBy: { sortOrder: "asc" } },
      versions: { orderBy: { version: "desc" } },
      files: { orderBy: { createdAt: "desc" } },
      allocations: { include: { payment: true }, orderBy: { id: "desc" } },
      adjustments: { orderBy: { id: "desc" } },
      deliveries: { orderBy: { id: "desc" } },
      workLogLinks: { include: { workLog: { include: { site: true } } } },
      customer: true,
    },
  });
  const s = await getSettings();
  const checks = inv.status === "DRAFT" ? await issueChecks(id) : null;
  const fileStates = await Promise.all(full.files.map(async (f) => ({ f, state: await checkFile(f) })));
  const current = fileStates.find((x) => x.f.version === full.version && (x.f.kind === "INVOICE_PDF" || x.f.kind === "IMPORTED_PDF"));
  const history = await prisma.auditLog.findMany({ where: { entity: "Invoice", entityId: String(id) }, orderBy: { createdAt: "desc" } });
  const company = s.tradeName || s.companyName;
  const msgInv = { billToName: inv.billToName, honorific: inv.honorific, contactName: inv.contactName, invoiceNumber: inv.invoiceNumber, issueDate: inv.issueDate, total: inv.total, outstanding: inv.bal.outstanding, dueDate: inv.dueDate, periodEnd: inv.periodEnd };
  const tpl = async (kind: string, fallback: string) => (await prisma.textTemplate.findFirst({ where: { kind }, orderBy: { id: "asc" } }))?.body ?? fallback;
  const sendLine = buildMessage(s.defaultSendMessage || (await tpl("SEND_LINE", DEFAULT_SEND_LINE)), msgInv, company);
  const sendMail = buildMessage(await tpl("SEND_MAIL", DEFAULT_SEND_MAIL), msgInv, company);
  const remindLine = buildMessage(await tpl("REMIND_LINE", DEFAULT_REMIND_LINE), msgInv, company);
  const remindMail = buildMessage(await tpl("REMIND_MAIL", DEFAULT_REMIND_MAIL), msgInv, company);
  const issued = inv.status === "ISSUED";
  const actionLabel: Record<string, string> = { ISSUE_START: "発行処理開始（番号確定）", ISSUE_DONE: "発行完了（PDF保存）", ISSUE_FAILED: "PDF作成失敗", REVISE: "修正・再発行", CANCEL: "取消", DELIVERY: "送付記録", DELIVERY_CANCEL: "送付記録の取消", IMPORT_PDF: "既存PDFの登録" };

  return (
    <div className="space-y-4">
      <PageHeader
        title={inv.invoiceNumber ? `請求書 ${inv.invoiceNumber}${inv.version > 1 ? `（第${inv.version}版）` : ""}` : `請求書（下書き #${id}）`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Link href={`/customers/${inv.customerId}`} className="font-bold underline">{inv.billToName} {inv.honorific}</Link>
            <Badge tone={inv.status === "ISSUED" ? "navy" : inv.status === "CANCELLED" ? "gray" : inv.status === "ISSUING" ? "red" : "gray"}>{ISSUE_STATUS[inv.status]}</Badge>
            {issued && <Badge tone={inv.sendStatus === "SENT" ? "green" : "orange"}>{inv.sendStatus === "SENT" ? "送付済み" : "未送付"}</Badge>}
            {inv.status !== "DRAFT" && <InvoiceStatusBadge inv={inv} />}
            {full.sourceType === "IMPORTED" && <Badge>既存PDFから登録</Badge>}
          </span>
        }
        actions={
          <>
            {inv.status === "DRAFT" && <LinkButton href={`/invoices/${id}/edit`} variant="secondary">編集</LinkButton>}
            {issued && <LinkButton href={`/payments/new?invoice=${id}`} variant="success">入金を登録</LinkButton>}
            {issued && full.sourceType !== "IMPORTED" && <LinkButton href={`/invoices/${id}/edit`} variant="secondary">修正して再発行</LinkButton>}
            {issued && full.sourceType !== "IMPORTED" && <ConfirmAction action={reissueAction} fields={{ id }} label="同じ内容で再発行" title="再発行（新しい版のPDF）" body="内容は変えずに新しい版番号でPDFを作成します。今のPDFも残ります。" needReason confirmLabel="再発行する" />}
            {inv.status !== "DRAFT" && <ConfirmAction action={copyInvoiceAction} fields={{ id }} label="複製" title="請求書の複製" body="この請求書の明細をコピーして、新しい下書きを作ります（日報の紐付けはコピーしません）。" confirmLabel="複製して編集" />}
            {inv.status !== "CANCELLED" && <ConfirmAction action={cancelInvoiceAction} fields={{ id }} label={inv.status === "DRAFT" ? "下書きを破棄" : "取消"} title={inv.status === "DRAFT" ? "下書きの破棄" : "請求書の取消"} body={inv.status === "DRAFT" ? "下書きを破棄します。日報は「未請求」に戻ります。" : "取消しても請求書番号は再利用しません。PDFと履歴は残ります。含まれていた日報は「未請求」に戻ります。入金が登録されている場合は先に入金を取り消してください。"} needReason danger confirmLabel={inv.status === "DRAFT" ? "破棄する" : "取り消す"} />}
          </>
        }
      />

      {inv.status === "ISSUING" && (
        <Alert tone="red">
          <p className="font-bold">発行処理が完了していません（請求書番号 {inv.invoiceNumber} は確保済み）</p>
          <p className="mt-1">{full.issueError ?? "PDFの作成・保存が終わっていません。"}</p>
          <p className="mt-1">保存先フォルダの設定や空き容量を確認してから、下のボタンを押してください。</p>
          <ActionForm action={retryIssueAction} className="mt-2"><input type="hidden" name="id" value={id} /><SubmitButton variant="danger">PDF作成を再実行</SubmitButton></ActionForm>
        </Alert>
      )}

      {inv.status === "DRAFT" && checks && (
        <Card title={sp.confirm ? "発行前の確認" : "発行"} className={sp.confirm ? "border-2 border-navy-500" : ""}>
          {checks.errors.length > 0 && <Alert tone="red" className="mb-3"><p className="font-bold">発行できません。次の項目を直してください：</p><ul className="ml-5 list-disc">{checks.errors.map((e) => <li key={e}>{e}</li>)}</ul></Alert>}
          {checks.warnings.length > 0 && <Alert tone="orange" className="mb-3"><p className="font-bold">確認してください：</p><ul className="ml-5 list-disc">{checks.warnings.map((e) => <li key={e}>{e}</li>)}</ul></Alert>}
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label="請求先" value={<span className="text-base">{inv.billToName} {inv.honorific}</span>} />
            <Stat label="請求日／支払期限" value={<span className="text-base">{inv.issueDate} ／ {inv.dueDate ?? "未入力"}</span>} />
            <Stat label="明細" value={`${full.items.length}行`} sub={full.workLogLinks.length ? `日報 ${full.workLogLinks.length}件` : undefined} />
            <Stat label="税込請求額" value={yen(inv.total)} sub={`税抜 ${yen(inv.total - inv.taxTotal)}・消費税 ${yen(inv.taxTotal)}`} />
          </div>
          <p className="mt-3 text-sm text-slate-600">「正式発行」を押すと請求書番号が確定し、PDFを作成して保存先フォルダへ保存します。発行後は直接変更できません（修正は新しい版として再発行します）。</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {checks.errors.length === 0 && <ConfirmAction action={issueAction} fields={{ id }} label="正式発行してPDFを保存" variant="primary" size="lg" title="正式発行の確認" body={<>請求先：{inv.billToName}<br />税込請求額：<b>{yen(inv.total)}</b><br />支払期限：{inv.dueDate ?? "未入力"}<br />この内容で請求書番号を確定し、PDFを保存します。</>} confirmLabel="発行する" />}
            <LinkButton href={`/invoices/${id}/edit`} variant="secondary" size="lg">内容を直す</LinkButton>
          </div>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-4">
          <Card
            title={issued ? "請求書PDF" : "プレビュー"}
            actions={
              <>
                {current && current.state !== "MISSING" && <a className="rounded-lg border border-navy-200 px-3 py-1.5 text-sm font-bold text-navy-700 hover:bg-navy-50" href={`/api/files/${current.f.id}?download=1`}>PDFダウンロード</a>}
                <a className="rounded-lg border border-navy-200 px-3 py-1.5 text-sm font-bold text-navy-700 hover:bg-navy-50" href={current && current.state !== "MISSING" ? `/api/files/${current.f.id}` : `/api/invoices/${id}/html?print=1`} target="_blank">印刷</a>
              </>
            }
          >
            {current?.state === "MISSING" && <Alert tone="red" className="mb-2">PDFファイルが見つかりません（移動または削除された可能性があります）：{current.f.absPath}</Alert>}
            {current?.state === "CHANGED" && <Alert tone="red" className="mb-2">PDFファイルの内容が発行時と違います（書き換えられた可能性があります）：{current.f.absPath}</Alert>}
            {current && current.state !== "MISSING" ? (
              <iframe key={`pdf-${current.f.id}`} title="請求書PDF" src={`/api/files/${current.f.id}`} className="h-[75vh] w-full rounded border" />
            ) : (
              <iframe key="html-preview" title="請求書プレビュー" src={`/api/invoices/${id}/html`} className="h-[75vh] w-full rounded border bg-white" />
            )}
            {current && <p className="mt-2 break-all text-xs text-slate-500">保存先：{current.f.absPath}<br />SHA-256：{current.f.sha256}</p>}
            {current && <ActionForm action={openFolderAction} className="mt-2"><input type="hidden" name="path" value={current.f.absPath} /><SubmitButton variant="ghost" size="sm">保存フォルダを開く（このパソコン）</SubmitButton></ActionForm>}
          </Card>
          <Card title="明細">
            <TableWrap>
              <table className="data">
                <thead><tr><th>No.</th><th>現場名</th><th>作業日</th><th>品目・作業内容</th><th className="num">数量</th><th>単位</th><th className="num">単価</th><th>税区分</th><th className="num">金額</th></tr></thead>
                <tbody>{full.items.map((it, i) => <tr key={it.id}><td>{i + 1}</td><td>{it.siteName}</td><td>{it.workDateText}</td><td>{it.description}</td><td className="num">{it.isDiscount ? "" : formatQuantity(it.quantityX1000)}</td><td>{it.isDiscount ? "" : it.unit}</td><td className="num">{it.isDiscount ? "" : yen(it.unitPrice)}</td><td>{taxLabel(it.taxCategory)}</td><td className="num">{yen(it.amount)}</td></tr>)}</tbody>
              </table>
            </TableWrap>
          </Card>
        </div>
        <div className="space-y-4">
          {inv.status !== "DRAFT" && (
            <Card title="入金状況">
              <dl className="grid grid-cols-2 gap-1 text-sm tabular">
                <dt>請求額</dt><dd className="text-right font-bold">{yen(inv.total)}</dd>
                <dt>入金充当額</dt><dd className="text-right text-emerald-700">{yen(inv.bal.paid)}</dd>
                {inv.bal.adjusted > 0 && <><dt>承認済み調整</dt><dd className="text-right">{yen(inv.bal.adjusted)}</dd></>}
                {inv.bal.pendingAdjust > 0 && <><dt>確認待ちの差額</dt><dd className="text-right text-orange-700">{yen(inv.bal.pendingAdjust)}</dd></>}
                <dt className="font-bold">未入金残高</dt><dd className="text-right text-lg font-bold text-orange-700">{yen(inv.bal.outstanding)}</dd>
                <dt>支払期限</dt><dd className="text-right">{inv.dueDate ?? "-"}{inv.bal.overdue && <span className="ml-1 font-bold text-red-700">（{inv.bal.overdueDays}日超過）</span>}</dd>
              </dl>
              <h3 className="mt-3 text-sm font-bold">入金の内訳</h3>
              <ul className="text-sm">
                {full.allocations.map((a) => <li key={a.id} className={a.status !== "ACTIVE" ? "text-slate-400 line-through" : ""}><Link href={`/payments/${a.paymentId}`} className="underline">{a.payment.paymentDate}</Link>　{yen(a.amount)}　{PAY_METHOD[a.payment.method]}{a.status !== "ACTIVE" && "（取消）"}</li>)}
                {!full.allocations.length && <li className="text-slate-500">まだありません</li>}
              </ul>
              {full.adjustments.length > 0 && (
                <>
                  <h3 className="mt-3 text-sm font-bold">調整（振込手数料など）</h3>
                  <ul className="space-y-1 text-sm">
                    {full.adjustments.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center gap-2">
                        {ADJ_TYPE[a.type]} {yen(a.amount)} <Badge tone={a.status === "PENDING" ? "orange" : a.status === "APPROVED" ? "green" : "gray"}>{ADJ_STATUS[a.status]}</Badge>
                        {a.status === "PENDING" && (
                          <>
                            <ConfirmAction action={decideAdjustmentAction} fields={{ id: a.id, decision: "APPROVED" }} label="承認" title="差額の承認" body={`${ADJ_TYPE[a.type]} ${yen(a.amount)} を当方負担として承認し、未入金残高から差し引きます。`} confirmLabel="承認する" />
                            <ConfirmAction action={decideAdjustmentAction} fields={{ id: a.id, decision: "REJECTED" }} label="却下" title="差額の却下" body="却下すると、この差額は未入金のまま残ります（先方へ請求する場合など）。" confirmLabel="却下する" />
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {issued && inv.bal.outstanding > 0 && <details className="mt-3"><summary className="cursor-pointer text-sm font-bold text-navy-700">差額を調整として登録（値引き・手数料など）</summary><AdjustmentForm invoiceId={id} /></details>}
            </Card>
          )}
          {issued && (
            <Card title="送付">
              <ul className="mb-3 space-y-1 text-sm">
                {full.deliveries.map((d) => (
                  <li key={d.id} className={d.cancelledAt ? "text-slate-400 line-through" : ""}>
                    {d.sentDate}　{SEND_METHOD[d.method]}　第{d.version}版{d.recipient ? `　→ ${d.recipient}` : ""}
                    {!d.cancelledAt && <span className="ml-2 inline-block"><ConfirmAction action={cancelDeliveryAction} fields={{ id: d.id }} label="記録を取消" title="送付記録の取消" needReason size="sm" variant="ghost" /></span>}
                  </li>
                ))}
                {!full.deliveries.length && <li className="text-orange-700">まだ送付記録がありません</li>}
              </ul>
              {current && current.state !== "MISSING" && <SharePdfButton url={`/api/files/${current.f.id}`} fileName={current.f.fileName} text={sendLine} />}
              <p className="mt-2 text-xs text-slate-500">LINE・メールへの自動送信はしません。PDFと文章を使って送ったあと、下で「送付済み」を記録してください。共有画面を開いただけでは送付済みになりません。</p>
              <details className="mt-3" open={inv.sendStatus !== "SENT"}><summary className="cursor-pointer text-sm font-bold text-navy-700">送付済みを記録する</summary><DeliveryForm invoiceId={id} today={todayJST()} defaultMethod={full.customer.sendMethod} recipient={full.customer.sendMethod === "EMAIL" ? full.customer.email : full.customer.lineTarget} sender={s.issuerName} message={sendLine} /></details>
              <details className="mt-3"><summary className="cursor-pointer text-sm font-bold text-navy-700">送付用の文章（LINE用）</summary><MessageBox initial={sendLine} /></details>
              <details className="mt-2"><summary className="cursor-pointer text-sm font-bold text-navy-700">送付用の文章（メール用）</summary><MessageBox initial={sendMail} rows={16} /></details>
            </Card>
          )}
          {issued && inv.bal.outstanding > 0 && (
            <Card title="入金確認のお願い（文章）">
              <p className="mb-2 text-xs text-slate-500">自動では送信しません。内容を確認・編集してからコピーしてお使いください。</p>
              <details open={inv.bal.overdue}><summary className="cursor-pointer text-sm font-bold text-navy-700">LINE用</summary><MessageBox initial={remindLine} rows={14} /></details>
              <details className="mt-2"><summary className="cursor-pointer text-sm font-bold text-navy-700">メール用</summary><MessageBox initial={remindMail} rows={18} /></details>
            </Card>
          )}
          {full.versions.length > 0 && (
            <Card title="版の履歴（旧版のPDFも保管）">
              <ul className="space-y-2 text-sm">
                {full.versions.map((v) => {
                  const fs = fileStates.find((x) => x.f.id === v.pdfFileId);
                  return (
                    <li key={v.id}>
                      <b>第{v.version}版</b>　{nowJSTString(v.createdAt)}　{v.reason}
                      {fs && <div>{fs.state === "OK" ? <a href={`/api/files/${fs.f.id}`} target="_blank" className="break-all text-navy-700 underline">{fs.f.fileName}</a> : <span className="text-red-700">{fs.state === "MISSING" ? "PDFが見つかりません" : "PDFが変更されています"}：{fs.f.fileName}</span>}</div>}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
          {full.workLogLinks.length > 0 && (
            <Card title={`含まれる日報（${full.workLogLinks.length}件）`}>
              <ul className="max-h-60 overflow-y-auto text-sm">{full.workLogLinks.map((l) => <li key={l.id}><Link href={`/worklogs/${l.workLogId}`} className="text-navy-700 underline">{l.workLog.workDate}</Link> {l.workLog.site?.name} {formatQuantity(l.workLog.manDaysX1000)}人工</li>)}</ul>
            </Card>
          )}
          <Card title="操作履歴">
            <ul className="space-y-1 text-sm">
              <li>{nowJSTString(full.createdAt)}　作成</li>
              {history.map((h) => <li key={h.id}>{nowJSTString(h.createdAt)}　{actionLabel[h.action] ?? h.action}{h.reason ? `（${h.reason}）` : ""}</li>)}
              {full.cancelReason && <li className="text-red-700">取消理由：{full.cancelReason}</li>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

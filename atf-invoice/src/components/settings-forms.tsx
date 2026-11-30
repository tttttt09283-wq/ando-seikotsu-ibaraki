"use client";
// 設定画面と初回セットアップで共通に使う入力フォーム
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select, Textarea, Alert } from "./ui";
import * as A from "@/app/actions";
import type { CompanySettings, BankAccount, Customer } from "@prisma/client";
import { AGGREGATION_LABELS } from "@/lib/worklog-calc";

const StepHidden = ({ step }: { step?: number }) => (step ? <input type="hidden" name="$step" value={step} /> : null);
const SaveBtn = ({ step }: { step?: number }) => <SubmitButton size="lg" className="w-full sm:w-auto">{step ? "保存して次へ" : "保存する"}</SubmitButton>;

export function CompanyForm({ s, step }: { s: CompanySettings; step?: number }) {
  return (
    <ActionForm action={A.saveCompanyAction} className="grid gap-4 sm:grid-cols-2">
      <StepHidden step={step} />
      <Field label="会社名" required><Input name="companyName" defaultValue={s.companyName} required maxLength={100} /></Field>
      <Field label="屋号"><Input name="tradeName" defaultValue={s.tradeName} maxLength={100} /></Field>
      <Field label="代表者名"><Input name="representative" defaultValue={s.representative} /></Field>
      <Field label="発行担当者名"><Input name="issuerName" defaultValue={s.issuerName} /></Field>
      <Field label="郵便番号" hint="例：123-4567"><Input name="postalCode" defaultValue={s.postalCode} inputMode="numeric" /></Field>
      <Field label="住所"><Input name="address" defaultValue={s.address} /></Field>
      <Field label="電話番号"><Input name="phone" defaultValue={s.phone} inputMode="tel" /></Field>
      <Field label="FAX番号"><Input name="fax" defaultValue={s.fax} inputMode="tel" /></Field>
      <Field label="メールアドレス"><Input name="email" type="email" defaultValue={s.email} /></Field>
      <Field label="適格請求書発行事業者登録番号" hint="T＋13桁。未登録の場合は空欄のままにしてください（番号を自動で作ることはありません）">
        <Input name="invoiceRegNo" defaultValue={s.invoiceRegNo} placeholder="T1234567890123" />
      </Field>
      <div className="sm:col-span-2"><SaveBtn step={step} /></div>
    </ActionForm>
  );
}

export function BankAccountForm({ b, step }: { b?: BankAccount | null; step?: number }) {
  return (
    <ActionForm action={A.saveBankAccountAction} className="grid gap-4 sm:grid-cols-2" resetOnSuccess={!b}>
      <StepHidden step={step} />
      {b && <input type="hidden" name="id" value={b.id} />}
      <Field label="金融機関名" required><Input name="bankName" defaultValue={b?.bankName} placeholder="〇〇銀行" /></Field>
      <Field label="支店名"><Input name="branchName" defaultValue={b?.branchName} /></Field>
      <Field label="支店番号"><Input name="branchCode" defaultValue={b?.branchCode} inputMode="numeric" /></Field>
      <Field label="口座種別">
        <Select name="accountType" defaultValue={b?.accountType ?? "普通"}>
          <option>普通</option>
          <option>当座</option>
          <option>貯蓄</option>
        </Select>
      </Field>
      <Field label="口座番号" required><Input name="accountNumber" defaultValue={b?.accountNumber} inputMode="numeric" /></Field>
      <Field label="口座名義" required hint="カナで入力すると請求書にそのまま表示されます"><Input name="accountHolder" defaultValue={b?.accountHolder} /></Field>
      <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="isDefault" defaultChecked={b?.isDefault ?? true} className="h-5 w-5" />請求書の標準の振込先にする</label>
      <div className="sm:col-span-2"><SaveBtn step={step} /></div>
    </ActionForm>
  );
}

export function ImageUploadForm({ kind, step, current }: { kind: "SEAL" | "LOGO"; step?: number; current?: string | null }) {
  return (
    <div className="space-y-3">
      {current && (
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={current} alt={kind === "SEAL" ? "登録済みの角印" : "登録済みのロゴ"} className="h-24 w-24 rounded border bg-white object-contain p-1" />
          <ActionForm action={A.removeImageAction}>
            <input type="hidden" name="kind" value={kind} />
            <SubmitButton variant="secondary" size="sm">登録を外す</SubmitButton>
          </ActionForm>
        </div>
      )}
      <ActionForm action={A.uploadImageAction} className="space-y-3">
        <StepHidden step={step} />
        <input type="hidden" name="kind" value={kind} />
        <Field label={kind === "SEAL" ? "角印の画像（PNG・JPEG、2MBまで）" : "ロゴ画像（PNG・JPEG、2MBまで）"} hint={kind === "SEAL" ? "背景が透明なPNGがきれいに印刷されます。登録した画像は発行時に請求書ごとに保存されるので、後から差し替えても過去の請求書は変わりません。" : undefined}>
          <input type="file" name="file" accept="image/png,image/jpeg" className="block w-full rounded-lg border border-slate-300 bg-white p-2" />
        </Field>
        <SubmitButton>{step ? "登録して次へ" : "登録する"}</SubmitButton>
      </ActionForm>
    </div>
  );
}

export function UnitPriceForm({ s, step }: { s: CompanySettings; step?: number }) {
  return (
    <ActionForm action={A.saveInvoiceSettingsAction} className="grid gap-4 sm:grid-cols-2">
      <StepHidden step={step} />
      <Field label="標準人工単価（円・税抜）" hint="取引先・現場ごとに別の単価も設定できます"><Input name="defaultUnitPrice" defaultValue={s.defaultUnitPrice} inputMode="numeric" /></Field>
      <Field label="標準の締め日">
        <Select name="defaultClosingDay" defaultValue={s.defaultClosingDay}>
          {[5, 10, 15, 20, 25].map((d) => <option key={d} value={d}>{d}日締め</option>)}
          <option value={31}>月末締め</option>
        </Select>
      </Field>
      <Field label="標準の支払月">
        <Select name="defaultPayMonths" defaultValue={s.defaultPayMonths}>
          <option value={0}>当月</option><option value={1}>翌月</option><option value={2}>翌々月</option><option value={3}>3か月後</option>
        </Select>
      </Field>
      <Field label="標準の支払日">
        <Select name="defaultPayDay" defaultValue={s.defaultPayDay}>
          {[5, 10, 15, 20, 25].map((d) => <option key={d} value={d}>{d}日</option>)}
          <option value={31}>末日</option>
        </Select>
      </Field>
      <Field label="支払期限が休日のとき">
        <Select name="defaultHolidayAdjust" defaultValue={s.defaultHolidayAdjust}>
          <option value="NONE">変更しない</option><option value="BEFORE">前の営業日</option><option value="AFTER">次の営業日</option>
        </Select>
      </Field>
      <Field label="日報から請求書を作るときのまとめ方">
        <Select name="aggregationMode" defaultValue={s.aggregationMode}>
          {Object.entries(AGGREGATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <div className="sm:col-span-2"><SaveBtn step={step} /></div>
    </ActionForm>
  );
}

export function TaxForm({ s, step }: { s: CompanySettings; step?: number }) {
  return (
    <ActionForm action={A.saveInvoiceSettingsAction} className="grid gap-4 sm:grid-cols-2">
      <StepHidden step={step} />
      <Field label="標準消費税率">
        <Select name="defaultTaxRate" defaultValue={s.defaultTaxRate}>
          <option value={10}>10%</option><option value={8}>8%（軽減）</option><option value={0}>非課税・不課税</option>
        </Select>
      </Field>
      <Field label="消費税の端数処理" hint="税率ごとに1回だけ端数処理します（インボイス制度の考え方）">
        <Select name="taxRounding" defaultValue={s.taxRounding}>
          <option value="ROUND">四捨五入</option><option value="FLOOR">切り捨て</option><option value="CEIL">切り上げ</option>
        </Select>
      </Field>
      <Field label="年度の開始月" hint="売上分析・年度の請求書番号で使います">
        <Select name="fiscalStartMonth" defaultValue={s.fiscalStartMonth}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m}月</option>)}
        </Select>
      </Field>
      <div className="sm:col-span-2"><SaveBtn step={step} /></div>
    </ActionForm>
  );
}

export function NumberingForm({ s, step }: { s: CompanySettings; step?: number }) {
  return (
    <ActionForm action={A.saveInvoiceSettingsAction} className="grid gap-4 sm:grid-cols-2">
      <StepHidden step={step} />
      <Field label="請求書番号の形式">
        <Select name="numberFormat" defaultValue={s.numberFormat}>
          <option value="YM">年月＋連番（INV-202611-0001）</option>
          <option value="FY">年度＋連番（INV-2026-0001）</option>
          <option value="SEQ">通し番号（INV-0001）</option>
        </Select>
      </Field>
      <Field label="接頭辞（半角英数字）" hint="空欄にすると接頭辞なし"><Input name="numberPrefix" defaultValue={s.numberPrefix} maxLength={10} /></Field>
      <Field label="連番の桁数">
        <Select name="numberDigits" defaultValue={s.numberDigits}>{[3, 4, 5, 6].map((d) => <option key={d} value={d}>{d}桁</option>)}</Select>
      </Field>
      <Alert className="sm:col-span-2">番号は「正式発行」したときに確定します。下書きでは番号を使いません。一度使った番号は取消しても再利用しません。</Alert>
      <div className="sm:col-span-2"><SaveBtn step={step} /></div>
    </ActionForm>
  );
}

export function InvoiceTextForm({ s }: { s: CompanySettings }) {
  return (
    <ActionForm action={A.saveInvoiceSettingsAction} className="grid gap-4">
      <Field label="標準の支払方法（請求書に表示）"><Input name="defaultPaymentText" defaultValue={s.defaultPaymentText} /></Field>
      <Field label="標準備考（新しい請求書に入る文）"><Textarea name="defaultNotes" defaultValue={s.defaultNotes} placeholder="例：お振込手数料は貴社にてご負担くださいますようお願い申し上げます。" /></Field>
      <Field label="通知のタイミング（支払期限の何日前か、カンマ区切り）" hint="例：7,3,0 → 7日前・3日前・当日"><Input name="notifyDaysBefore" defaultValue={s.notifyDaysBefore} /></Field>
      <Field label="請求書PDFのテンプレート">
        <Select name="pdfTemplate" defaultValue={s.pdfTemplate}><option value="standard">標準（ネイビー・A4縦）</option></Select>
      </Field>
      <div><SaveBtn /></div>
    </ActionForm>
  );
}

export function FolderForm({ s, kind, step, defaultRoot }: { s: CompanySettings; kind: "pdf" | "backup"; step?: number; defaultRoot: string }) {
  return (
    <ActionForm action={A.saveFoldersAction} className="grid gap-4">
      <StepHidden step={step} />
      {kind === "pdf" ? (
        <Field
          label="保存先のフォルダ（請求書PDF・銀行明細・帳票）"
          hint={<>空欄なら「{defaultRoot}」に保存します。Google Drive・iCloud Drive・OneDrive の同期フォルダも指定できます（例：/Users/名前/Library/CloudStorage/GoogleDrive-…/マイドライブ/ATFサービス_業務管理）。</>}
        >
          <Input name="pdfRootDir" defaultValue={s.pdfRootDir} placeholder={defaultRoot} />
        </Field>
      ) : (
        <>
          <Field label="バックアップの保存先フォルダ" hint="空欄なら、保存先フォルダの中の「バックアップ」に保存します。外付けディスクや同期フォルダも指定できます。">
            <Input name="backupDir" defaultValue={s.backupDir} placeholder={`${s.pdfRootDir || defaultRoot}/バックアップ`} />
          </Field>
          <p className="text-sm text-slate-600">残す世代（初期値：直近7日分・4週分・12か月分）は「設定 → バックアップ」で変更できます。</p>
        </>
      )}
      <Alert>データベース本体はアプリのフォルダ（data/）に置かれ、同期フォルダには置きません。保存先には請求書PDFなどの書類だけが保存されます。</Alert>
      <div><SaveBtn step={step} /></div>
    </ActionForm>
  );
}

export function BackupKeepForm({ s }: { s: CompanySettings }) {
  return (
    <ActionForm action={A.saveInvoiceSettingsAction} className="grid gap-4 sm:grid-cols-4 sm:items-end">
      <Field label="毎日の分（日数）"><Input name="backupKeepDaily" defaultValue={s.backupKeepDaily} type="number" min={1} max={60} /></Field>
      <Field label="毎週の分（週数）"><Input name="backupKeepWeekly" defaultValue={s.backupKeepWeekly} type="number" min={0} max={52} /></Field>
      <Field label="毎月の分（月数）"><Input name="backupKeepMonthly" defaultValue={s.backupKeepMonthly} type="number" min={0} max={120} /></Field>
      <SubmitButton>保存する</SubmitButton>
    </ActionForm>
  );
}

export function CustomerForm({ c, s, step }: { c?: (Customer & { aliases: { alias: string }[] }) | null; s: CompanySettings; step?: number }) {
  const d = c ?? null;
  return (
    <ActionForm action={A.saveCustomerAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StepHidden step={step} />
      {d && <input type="hidden" name="id" value={d.id} />}
      <Field label="会社名" required><Input name="name" defaultValue={d?.name} required maxLength={100} /></Field>
      <Field label="会社名フリガナ" hint="銀行の振込人名との照合に使います"><Input name="nameKana" defaultValue={d?.nameKana} /></Field>
      <Field label="敬称">
        <Select name="honorific" defaultValue={d?.honorific ?? "御中"}><option>御中</option><option>様</option></Select>
      </Field>
      <Field label="担当者名"><Input name="contactName" defaultValue={d?.contactName} /></Field>
      <Field label="郵便番号"><Input name="postalCode" defaultValue={d?.postalCode} inputMode="numeric" /></Field>
      <Field label="住所"><Input name="address" defaultValue={d?.address} /></Field>
      <Field label="電話番号"><Input name="phone" defaultValue={d?.phone} inputMode="tel" /></Field>
      <Field label="メールアドレス"><Input name="email" type="email" defaultValue={d?.email} /></Field>
      <Field label="LINE送付先（メモ）" hint="LINEの相手名など。自動送信はしません"><Input name="lineTarget" defaultValue={d?.lineTarget} /></Field>
      <Field label="銀行振込人名" hint="通帳に表示される名前（例：ｼﾛﾓﾄｾﾂﾋﾞ(ｶ）"><Input name="payerName" defaultValue={d?.payerName} /></Field>
      <Field label="振込人名の別名（改行・カンマ区切り）" className="lg:col-span-2"><Input name="aliases" defaultValue={d?.aliases.map((a) => a.alias).join(", ")} /></Field>
      <Field label="締め日">
        <Select name="closingDay" defaultValue={d?.closingDay ?? s.defaultClosingDay}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}日締め</option>)}
          <option value={31}>月末締め</option>
        </Select>
      </Field>
      <Field label="支払月">
        <Select name="payMonths" defaultValue={d?.payMonths ?? s.defaultPayMonths}>
          <option value={0}>当月</option><option value={1}>翌月</option><option value={2}>翌々月</option><option value={3}>3か月後</option>
        </Select>
      </Field>
      <Field label="支払日">
        <Select name="payDay" defaultValue={d?.payDay ?? s.defaultPayDay}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}日</option>)}
          <option value={31}>末日</option>
        </Select>
      </Field>
      <Field label="支払期限が休日のとき">
        <Select name="holidayAdjust" defaultValue={d?.holidayAdjust ?? s.defaultHolidayAdjust}>
          <option value="NONE">変更しない</option><option value="BEFORE">前の営業日</option><option value="AFTER">次の営業日</option>
        </Select>
      </Field>
      <Field label="標準人工単価（空欄なら会社の標準）"><Input name="defaultUnitPrice" defaultValue={d?.defaultUnitPrice ?? ""} inputMode="numeric" placeholder={String(s.defaultUnitPrice)} /></Field>
      <Field label="標準税率">
        <Select name="defaultTaxRate" defaultValue={d?.defaultTaxRate ?? s.defaultTaxRate}><option value={10}>10%</option><option value={8}>8%</option><option value={0}>非課税・不課税</option></Select>
      </Field>
      <Field label="振込手数料の負担">
        <Select name="transferFeeBearer" defaultValue={d?.transferFeeBearer ?? "CUSTOMER"}><option value="CUSTOMER">先方負担</option><option value="US">当方負担（差し引かれる）</option></Select>
      </Field>
      <Field label="請求書の送付方法">
        <Select name="sendMethod" defaultValue={d?.sendMethod ?? "LINE"}>
          <option value="LINE">LINE</option><option value="EMAIL">メール</option><option value="POST">郵送</option><option value="HAND">手渡し</option><option value="OTHER">その他</option>
        </Select>
      </Field>
      <Field label="取引の状態">
        <Select name="status" defaultValue={d?.status ?? "ACTIVE"}><option value="ACTIVE">取引中</option><option value="INACTIVE">取引停止</option></Select>
      </Field>
      <Field label="備考" className="sm:col-span-2 lg:col-span-3"><Textarea name="notes" defaultValue={d?.notes} /></Field>
      <div className="sm:col-span-2 lg:col-span-3"><SaveBtn step={step} /></div>
    </ActionForm>
  );
}

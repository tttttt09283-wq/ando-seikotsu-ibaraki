"use client";
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select, Textarea } from "./ui";
import { recordDeliveryAction, addAdjustmentAction } from "@/app/actions";

export function DeliveryForm({ invoiceId, today, defaultMethod, recipient, sender, message }: { invoiceId: number; today: string; defaultMethod: string; recipient: string; sender: string; message: string }) {
  return (
    <ActionForm action={recordDeliveryAction} className="mt-2 grid gap-2">
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="送付日"><Input type="date" name="sentDate" defaultValue={today} /></Field>
        <Field label="送付方法">
          <Select name="method" defaultValue={defaultMethod}><option value="LINE">LINE</option><option value="EMAIL">メール</option><option value="POST">郵送</option><option value="HAND">手渡し</option><option value="OTHER">その他</option></Select>
        </Field>
      </div>
      <Field label="送付先"><Input name="recipient" defaultValue={recipient} /></Field>
      <Field label="送付担当者"><Input name="sender" defaultValue={sender} /></Field>
      <Field label="送付メッセージ（記録用）"><Textarea name="message" defaultValue={message} className="min-h-20 text-sm" /></Field>
      <Field label="備考"><Input name="notes" /></Field>
      <SubmitButton variant="success">送付済みにする</SubmitButton>
    </ActionForm>
  );
}

export function AdjustmentForm({ invoiceId }: { invoiceId: number }) {
  return (
    <ActionForm action={addAdjustmentAction} className="mt-2 grid gap-2" resetOnSuccess>
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="種類"><Select name="type"><option value="TRANSFER_FEE">振込手数料</option><option value="DISCOUNT">値引き</option><option value="WRITE_OFF">貸倒れ・回収不能</option><option value="OTHER">その他</option></Select></Field>
        <Field label="金額（円）"><Input name="amount" inputMode="numeric" /></Field>
      </div>
      <Field label="メモ"><Input name="notes" /></Field>
      <SubmitButton variant="secondary">確認待ちとして登録</SubmitButton>
    </ActionForm>
  );
}

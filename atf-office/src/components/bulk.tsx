"use client";
// 一覧のチェックボックスで複数選んで実行するフォーム
import { useRef, useState } from "react";
import { ActionForm, SubmitButton } from "./client";

type Act = (prev: { ok?: boolean; error?: string; message?: string } | null, fd: FormData) => Promise<{ ok?: boolean; error?: string; message?: string } | null>;
export function BulkForm({ action, ids, children, buttons }: { action: Act; ids: string[]; children: (sel: { checked: (id: string) => boolean; toggle: (id: string) => void; all: boolean; toggleAll: () => void }) => React.ReactNode; buttons: { label: string; name?: string; value?: string; variant?: "primary" | "secondary" | "danger" | "success" }[] }) {
  const [sel, setSel] = useState<string[]>([]);
  const choice = useRef<HTMLInputElement>(null);
  const fieldName = buttons.find((b) => b.name)?.name;
  return (
    <ActionForm action={action} onDone={() => setSel([])}>
      {sel.map((id) => <input key={id} type="hidden" name="id" value={id} />)}
      {fieldName && <input ref={choice} type="hidden" name={fieldName} defaultValue="" />}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">{sel.length}件を選択中</span>
        {buttons.map((b) => <SubmitButton key={b.label} variant={b.variant ?? "primary"} disabled={!sel.length} onClick={() => { if (choice.current && b.value) choice.current.value = b.value; }}>{b.label}</SubmitButton>)}
      </div>
      {children({ checked: (id) => sel.includes(id), toggle: (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), all: sel.length === ids.length && ids.length > 0, toggleAll: () => setSel(sel.length === ids.length ? [] : ids) })}
    </ActionForm>
  );
}
export function Check({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return <input type="checkbox" className="h-5 w-5" checked={checked} onChange={onChange} aria-label={label} />;
}

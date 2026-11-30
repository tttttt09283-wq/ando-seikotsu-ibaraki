"use client";
// 画面で使う小さな部品（確認ダイアログ付きボタン、コピー、共有など）
import * as React from "react";
import { createContext, useActionState, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Button, Alert, type ButtonProps } from "./ui";
import { Copy, Check, Share2, Loader2 } from "lucide-react";

const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

/** 画面全体の完了メッセージ（ダイアログが閉じたり画面が更新されても表示が残る） */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [msgs, setMsgs] = useState<{ id: number; text: string }[]>([]);
  const push = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setMsgs((m) => [...m, { id, text }]);
    setTimeout(() => setMsgs((m) => m.filter((x) => x.id !== id)), 9000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-20 right-4 z-[60] flex max-w-md flex-col gap-2 lg:bottom-6">
        {msgs.map((m) => (
          <div key={m.id} role="status" className="pointer-events-auto whitespace-pre-wrap break-all rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900 shadow-lg">
            {m.text}
            <button type="button" className="ml-3 text-emerald-700 underline" onClick={() => setMsgs((x) => x.filter((y) => y.id !== m.id))}>閉じる</button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export type ActionState = { ok?: boolean; error?: string; message?: string; data?: unknown } | null;
type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export function SubmitButton({ children, pendingText = "処理中…", ...p }: ButtonProps & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || p.disabled} {...p}>
      {pending && <Loader2 className="animate-spin" size={18} />}
      {pending ? pendingText : children}
    </Button>
  );
}

/** サーバー処理を呼ぶフォーム。結果メッセージを表示し、成功時に画面を更新する。 */
export function ActionForm({ action, children, className, onDone, resetOnSuccess, refresh = true }: { action: Action; children: React.ReactNode; className?: string; onDone?: (s: ActionState) => void; resetOnSuccess?: boolean; refresh?: boolean }) {
  const toast = useToast();
  // 完了メッセージは処理の直後に全体表示へ送る（画面更新でこのフォームが消えても表示が残る）
  const wrapped = useCallback(async (prev: ActionState, fd: FormData) => {
    const r = await action(prev, fd);
    if (r?.ok && r.message) toast(r.message);
    return r;
  }, [action, toast]);
  const [state, formAction] = useActionState(wrapped, null);
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      if (resetOnSuccess) ref.current?.reset();
      if (refresh) router.refresh();
      onDone?.(state);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {state?.error && <Alert tone="red" className="mb-3">{state.error}</Alert>}
      {children}
    </form>
  );
}

/** 確認画面を出してから実行するボタン（重要な操作用）。理由入力が必要な場合は needReason。 */
export function ConfirmAction({
  action,
  fields,
  label,
  title,
  body,
  confirmLabel = "実行する",
  variant = "secondary",
  size = "sm",
  needReason,
  reasonLabel = "理由",
  danger,
}: {
  action: Action;
  fields: Record<string, string | number>;
  label: React.ReactNode;
  title: string;
  body?: React.ReactNode;
  confirmLabel?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  needReason?: boolean;
  reasonLabel?: string;
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          <ActionForm action={action} onDone={() => setOpen(false)}>
            {Object.entries(fields).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            {body && <div className="mb-3 text-sm text-slate-700">{body}</div>}
            {needReason && (
              <label className="mb-3 block">
                <span className="mb-1 block text-sm font-bold">{reasonLabel}（必須）</span>
                <textarea name="reason" required className="min-h-20 w-full rounded-lg border border-slate-300 p-2" />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                やめる
              </Button>
              <SubmitButton variant={danger ? "danger" : "primary"}>{confirmLabel}</SubmitButton>
            </div>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl ${wide ? "max-w-3xl" : "max-w-lg"}`}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold text-navy-700">{title}</h3>
          <button type="button" onClick={onClose} className="rounded px-2 text-2xl leading-none text-slate-500 hover:bg-slate-100" aria-label="閉じる">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CopyButton({ text, label = "コピー" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={16} /> : <Copy size={16} />}
      {done ? "コピーしました" : label}
    </Button>
  );
}

/** 編集できる文章＋コピー */
export function MessageBox({ initial, rows = 12, label }: { initial: string; rows?: number; label?: string }) {
  const [text, setText] = useState(initial);
  useEffect(() => setText(initial), [initial]);
  return (
    <div>
      {label && <div className="mb-1 text-sm font-bold text-slate-700">{label}</div>}
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={rows} className="w-full rounded-lg border border-slate-300 p-3 text-sm leading-relaxed" />
      <div className="mt-2 flex gap-2">
        <CopyButton text={text} label="文章をコピー" />
      </div>
    </div>
  );
}

/** スマートフォンの共有（Web Share API）。非対応ならPDFダウンロードに切り替える。共有しただけでは送付済みにしない。 */
export function SharePdfButton({ url, fileName, text }: { url: string; fileName: string; text: string }) {
  const [msg, setMsg] = useState("");
  return (
    <div>
      <Button
        type="button"
        variant="secondary"
        onClick={async () => {
          setMsg("");
          try {
            const res = await fetch(url);
            if (!res.ok) throw new Error("PDFを読み込めませんでした");
            const blob = await res.blob();
            const file = new File([blob], fileName, { type: "application/pdf" });
            const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
            if (window.isSecureContext && nav.share && nav.canShare?.({ files: [file] })) {
              await nav.share({ files: [file], text });
              setMsg("共有画面を開きました。送付が終わったら「送付済みにする」で記録してください。");
            } else {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = fileName;
              a.click();
              setMsg("この環境ではファイル共有に対応していないため、PDFをダウンロードしました。");
            }
          } catch (e) {
            if ((e as Error).name !== "AbortError") setMsg((e as Error).message);
          }
        }}
      >
        <Share2 size={18} />
        スマホで共有（LINEなど）
      </Button>
      {msg && <p className="mt-2 text-sm text-slate-600">{msg}</p>}
    </div>
  );
}

/** 絞り込みフォーム：変更したらすぐに検索条件を反映 */
export function AutoSubmitForm({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} className={className} onChange={(e) => { if ((e.target as HTMLElement).tagName === "SELECT") ref.current?.requestSubmit(); }}>
      {children}
    </form>
  );
}

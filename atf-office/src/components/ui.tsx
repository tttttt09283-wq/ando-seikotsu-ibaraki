// 共通UI部品（shadcn/ui と同じ考え方の部品を、外部取得なしでこのプロジェクト内に置いています）
import * as React from "react";
import Link from "next/link";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-bold transition-colors disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap select-none",
  {
    variants: {
      variant: {
        primary: "bg-navy-700 text-white hover:bg-navy-800 shadow-sm",
        secondary: "bg-white text-navy-700 border border-navy-200 hover:bg-navy-50",
        success: "bg-emerald-600 text-white hover:bg-emerald-700",
        warning: "bg-orange-500 text-white hover:bg-orange-600",
        danger: "bg-red-600 text-white hover:bg-red-700",
        ghost: "text-navy-700 hover:bg-navy-50",
        link: "text-navy-700 underline underline-offset-2 hover:text-navy-900 px-0",
      },
      size: { sm: "h-9 px-3 text-sm", md: "h-11 px-4 text-[0.95rem]", lg: "h-14 px-6 text-lg" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;
export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
export function LinkButton({ href, className, variant, size, children, ...rest }: { href: string; className?: string; children: React.ReactNode } & VariantProps<typeof buttonVariants> & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <Link href={href} className={cn(buttonVariants({ variant, size }), className)} {...rest}>
      {children}
    </Link>
  );
}

export function Card({ className, title, actions, children }: { className?: string; title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={cn("rounded-xl bg-white border border-slate-200 shadow-sm", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          {title && <h2 className="text-base font-bold text-navy-700">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-navy-700">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const inputBase = "w-full rounded-lg border border-slate-300 bg-white px-3 text-[1rem] focus:border-navy-500 focus:ring-2 focus:ring-navy-100 outline-none disabled:bg-slate-100";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(inputBase, "h-11", className)} {...p} />;
});
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...p }, ref) {
  return <select ref={ref} className={cn(inputBase, "h-11 pr-8", className)} {...p} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(inputBase, "py-2 min-h-24", className)} {...p} />;
});

/** 入力欄と見出し。見出しが最初の入力欄のラベル（読み上げ名）になり、補足説明は aria-describedby で関連付ける */
export function Field({ label, hint, error, required, children, className }: { label: string; hint?: React.ReactNode; error?: string; required?: boolean; children: React.ReactNode; className?: string }) {
  const id = React.useId();
  const descId = `${id}-desc`;
  let controlId: string | null = null;
  const isControl = (el: React.ReactElement) => [Input, Select, Textarea, "input", "select", "textarea"].includes(el.type as never);
  const attach = (el: React.ReactElement<Record<string, unknown>>) => {
    controlId = (el.props.id as string) ?? id;
    return React.cloneElement(el, { id: controlId, "aria-describedby": hint || error ? descId : undefined, "aria-invalid": error ? true : undefined });
  };
  const visit = (nodes: React.ReactNode): React.ReactNode =>
    React.Children.map(nodes, (n) => {
      if (controlId || !React.isValidElement(n)) return n;
      if (n.type === React.Fragment) return <>{visit((n.props as { children?: React.ReactNode }).children)}</>;
      return isControl(n) ? attach(n as React.ReactElement<Record<string, unknown>>) : n;
    });
  const content = visit(children);
  const title = (
    <>
      {label}
      {required && <span className="ml-1 rounded bg-red-100 px-1 text-xs text-red-700" aria-hidden="true">必須</span>}
    </>
  );
  return (
    <div className={cn("block", className)}>
      {controlId ? (
        <label htmlFor={controlId} className="mb-1 block text-sm font-bold text-slate-700">{title}</label>
      ) : (
        <span className="mb-1 block text-sm font-bold text-slate-700" id={`${id}-label`}>{title}</span>
      )}
      {controlId ? content : <div role="group" aria-labelledby={`${id}-label`}>{content}</div>}
      {hint && !error && <span id={descId} className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span id={descId} className="mt-1 block text-sm font-bold text-red-600">{error}</span>}
    </div>
  );
}

const tones = {
  green: "bg-emerald-50 text-emerald-800 border-emerald-300",
  orange: "bg-orange-50 text-orange-800 border-orange-300",
  yellow: "bg-yellow-50 text-yellow-800 border-yellow-300",
  red: "bg-red-50 text-red-800 border-red-300",
  gray: "bg-slate-100 text-slate-700 border-slate-300",
  blue: "bg-blue-50 text-blue-800 border-blue-300",
  navy: "bg-navy-50 text-navy-700 border-navy-200",
};
export type Tone = keyof typeof tones;
export function Badge({ tone = "gray", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold", tones[tone], className)}>{children}</span>;
}

export function Stat({ label, value, sub, tone, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "red" | "orange" | "green" | "navy"; href?: string }) {
  const color = tone === "red" ? "text-red-700" : tone === "orange" ? "text-orange-700" : tone === "green" ? "text-emerald-700" : "text-navy-700";
  const inner = (
    <div className="h-full rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-navy-200">
      <div className="text-xs font-bold text-slate-500">{label}</div>
      <div className={cn("mt-1 text-xl font-bold tabular", color)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border-2 border-dashed border-slate-200 bg-white p-8 text-center">
      <p className="font-bold text-slate-600">{title}</p>
      {children && <div className="mt-3 text-sm text-slate-500">{children}</div>}
    </div>
  );
}

export function Alert({ tone = "blue", children, className }: { tone?: "blue" | "red" | "orange" | "green"; children: React.ReactNode; className?: string }) {
  const c = { blue: "bg-blue-50 border-blue-200 text-blue-900", red: "bg-red-50 border-red-300 text-red-900", orange: "bg-orange-50 border-orange-300 text-orange-900", green: "bg-emerald-50 border-emerald-300 text-emerald-900" }[tone];
  return <div className={cn("rounded-lg border px-4 py-3 text-sm", c, className)}>{children}</div>;
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">{children}</div>;
}

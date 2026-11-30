import { Button } from "./ui";
export function MonthPicker({ ym, extra }: { ym: string; extra?: React.ReactNode }) {
  return (
    <form className="flex flex-wrap items-center gap-2">
      <label className="text-sm font-bold">対象月 <input type="month" name="month" defaultValue={ym} className="ml-1 h-11 rounded-lg border border-slate-300 px-3" /></label>
      {extra}
      <Button type="submit" variant="secondary">表示</Button>
    </form>
  );
}

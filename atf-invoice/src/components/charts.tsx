"use client";
// グラフ（Recharts）。色だけに頼らず凡例と数値も表示する。
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, PieChart, Pie, Cell, ComposedChart } from "recharts";

const fmt = (v: number) => (Math.abs(v) >= 10000 ? `${Math.round(v / 10000).toLocaleString()}万` : v.toLocaleString());
const yenFmt = (v: unknown) => `¥${Number(v).toLocaleString()}`;
export const COLORS = ["#1e3a5f", "#2f7d6d", "#c2791b", "#7c5aa6", "#b4475b", "#4f8fc0", "#8a8f3d", "#6b7280"];

export function SeriesChart({ data, series, kind = "line", height = 260 }: { data: object[]; series: { key: string; name: string; color?: string; type?: "bar" | "line" }[]; kind?: "line" | "bar" | "composed"; height?: number }) {
  if (!data.length) return <p className="py-10 text-center text-sm text-slate-500">データがありません</p>;
  const common = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
      <YAxis tickFormatter={fmt} tick={{ fontSize: 12 }} width={52} />
      <Tooltip formatter={yenFmt} />
      <Legend wrapperStyle={{ fontSize: 12 }} />
    </>
  );
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        {kind === "bar" ? (
          <BarChart data={data as Record<string, unknown>[]}>
            {common}
            {series.map((s, i) => <Bar isAnimationActive={false} key={s.key} dataKey={s.key} name={s.name} fill={s.color ?? COLORS[i]} radius={[3, 3, 0, 0]} />)}
          </BarChart>
        ) : kind === "composed" ? (
          <ComposedChart data={data as Record<string, unknown>[]}>
            {common}
            {series.map((s, i) => s.type === "line" ? <Line isAnimationActive={false} key={s.key} dataKey={s.key} name={s.name} stroke={s.color ?? COLORS[i]} strokeWidth={2.5} dot={{ r: 3 }} connectNulls /> : <Bar isAnimationActive={false} key={s.key} dataKey={s.key} name={s.name} fill={s.color ?? COLORS[i]} radius={[3, 3, 0, 0]} />)}
          </ComposedChart>
        ) : (
          <LineChart data={data as Record<string, unknown>[]}>
            {common}
            {series.map((s, i) => <Line isAnimationActive={false} key={s.key} dataKey={s.key} name={s.name} stroke={s.color ?? COLORS[i]} strokeWidth={2.5} dot={{ r: 3 }} />)}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function ShareChart({ data, height = 260 }: { data: { name: string; value: number }[]; height?: number }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <p className="py-10 text-center text-sm text-slate-500">データがありません</p>;
  const top = data.slice(0, 7);
  const rest = data.slice(7).reduce((s, d) => s + d.value, 0);
  const rows = rest ? [...top, { name: "その他", value: rest }] : top;
  return (
    <div className="grid items-center gap-2 sm:grid-cols-2">
      <div style={{ width: "100%", height }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie isAnimationActive={false} data={rows} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="80%" paddingAngle={1}>
              {rows.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
            </Pie>
            <Tooltip formatter={yenFmt} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="space-y-1 text-sm">
        {rows.map((r, i) => (
          <li key={r.name} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 truncate"><span className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: COLORS[i % COLORS.length] }} />{r.name}</span>
            <span className="tabular whitespace-nowrap">¥{r.value.toLocaleString()}（{((r.value / total) * 100).toFixed(1)}%）</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HBarChart({ data, height }: { data: { name: string; value: number }[]; height?: number }) {
  if (!data.length) return <p className="py-10 text-center text-sm text-slate-500">データがありません</p>;
  const rows = data.slice(0, 10);
  return (
    <div style={{ width: "100%", height: height ?? Math.max(160, rows.length * 34) }}>
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ left: 10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis type="number" tickFormatter={fmt} tick={{ fontSize: 12 }} />
          <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 12 }} />
          <Tooltip formatter={yenFmt} />
          <Bar isAnimationActive={false} dataKey="value" name="金額" fill="#1e3a5f" radius={[0, 3, 3, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// 上期の試算：自動で入る数字だけで、全員の月次評価の「数値」を試しに計算し、クラスごとに目標の高さを確かめる
// ・手で入れる数字・上司の5段階・KDIは入れない（試算に入らないことを画面に出す）
// ・達成率は月次評価と同じ計算（numberPoints）：以上の項目は 実績÷目標（上限100%）、以下の項目は目標以下で100%・目標＋10で0%
// ・クラスのまとめ：項目ごとの 平均達成率・目標に届いた人の割合。届いた人が多すぎる（8割以上）→ 目標が低め、少なすぎる（2割未満）→ 高めの目安
import { numberPoints } from "./evaluation.js";

export const EASY_SHARE = 0.8; // 目標に届いた人がこの割合以上なら「低め」の目安
export const HARD_SHARE = 0.2; // この割合未満なら「高め」の目安

// 評価項目に無くても、数字を見るために出す参考の値（点数には入れない）。例：対応人数の目標を決める前に上期の実績を見る
export const TRIAL_REFS = [
  { id: "ref_personal_sales", auto: "personal_sales", label: "個人売上", unit: "円" },
  { id: "ref_personal_visits", auto: "personal_visits", label: "対応人数", unit: "人" },
  { id: "ref_personal_avg", auto: "personal_avg", label: "平均単価", unit: "円" },
  { id: "ref_personal_share", auto: "personal_share", label: "貢献度（自院売上に占める割合）", unit: "%" },
];

// 1人・1か月：items（その月の評価項目）と auto（自動で入る値）から、自動の数値項目の達成率
export function trialMonth(items, auto) {
  const nums = (items || []).filter((it) => it.kind === "数値");
  const rows = nums.map((it) => {
    const value = it.auto && auto && auto[it.auto] !== undefined && auto[it.auto] !== null ? Number(auto[it.auto]) : null;
    const ach = value === null || !it.target ? null : numberPoints({ ...it, points: 1 }, value);
    return { id: it.id, label: it.label, target: it.target ?? null, targetText: it.targetText || "", unit: it.unit || "", direction: it.direction || "", auto: !!it.auto, value, ach, points: it.points };
  });
  const got = rows.filter((r) => r.ach !== null);
  const pts = got.reduce((a, r) => a + r.points, 0);
  return {
    items: rows,
    // 自動で入った数値項目だけの達成率（配点で重みづけ）
    autoRate: pts ? got.reduce((a, r) => a + r.points * r.ach, 0) / pts : null,
    autoCount: got.length,
    manualItems: rows.filter((r) => !r.auto).map((r) => r.label),
    missingAuto: rows.filter((r) => r.auto && r.ach === null).map((r) => r.label),
    // 参考の値（評価項目に同じ自動の数字があるときは出さない）
    refs: TRIAL_REFS.filter((x) => !nums.some((it) => it.auto === x.auto)).map((x) => {
      const v = auto && auto[x.auto] !== undefined && auto[x.auto] !== null ? Number(auto[x.auto]) : null;
      return { id: x.id, label: x.label, unit: x.unit, value: v, ref: true };
    }),
  };
}

// 半期の平均（データのある月だけ）
export function trialHalf(months) {
  const ok = (months || []).filter((m) => m.autoRate !== null);
  return ok.length ? ok.reduce((a, m) => a + m.autoRate, 0) / ok.length : null;
}

// クラスごと・項目ごとのまとめ（人・月の延べで数える）
export function trialSummary(people) {
  const byGrade = new Map();
  for (const p of people || []) {
    if (!byGrade.has(p.grade)) byGrade.set(p.grade, { grade: p.grade, people: 0, rates: [], items: new Map() });
    const g = byGrade.get(p.grade);
    g.people++;
    if (p.halfRate !== null && p.halfRate !== undefined) g.rates.push(p.halfRate);
    for (const m of p.months) for (const r of [...m.items, ...(m.refs || [])]) {
      if (!g.items.has(r.id)) g.items.set(r.id, { id: r.id, label: r.label, target: r.ref ? null : r.target, targetText: r.ref ? "" : r.targetText, unit: r.unit, direction: r.ref ? "" : r.direction, auto: r.ref ? true : r.auto, ref: !!r.ref, n: 0, hit: 0, sum: 0, vn: 0, vsum: 0 });
      const s = g.items.get(r.id);
      if (r.value !== null && r.value !== undefined) { s.vn++; s.vsum += r.value; }
      if (r.ach === null || r.ach === undefined) continue;
      s.n++; s.sum += r.ach; if (r.ach >= 1) s.hit++;
    }
  }
  return [...byGrade.values()].map((g) => ({
    grade: g.grade, people: g.people,
    avgRate: g.rates.length ? g.rates.reduce((a, v) => a + v, 0) / g.rates.length : null,
    // 参考の値は評価項目のあと（そのクラスに数字が1つも無い参考の値は出さない）
    items: [...g.items.values()].filter((s) => !s.ref || s.vn).sort((a, b) => a.ref - b.ref).map((s) => {
      const share = s.n ? s.hit / s.n : null;
      return { ...s, avg: s.n ? s.sum / s.n : null, avgValue: s.vn ? s.vsum / s.vn : null, share, hint: share === null ? "" : share >= EASY_SHARE ? "低め？" : share < HARD_SHARE ? "高め？" : "" };
    }),
  }));
}

// 院の対応人数（院全体で追う）：目標 ＝ 院のカルテ枚数 × 6回（月）、実績 ＝ その院のスタッフの延べ対応人数の合計
// ・対応人数は進捗売上実績の個人の「人数」を、その月にその院に所属していた人で合計する（異動は月ごとの所属で数える）
// ・カルテ枚数は院長などが月末に入力（clinic_karte_counts）。未入力の月は目標を出さない（0人とは扱わない）
// ・スタッフへの振り分けは院長の采配。評価は院の全員（G1〜G4）が同じ「院の対応人数」で受ける
import { clinicsAt } from "./incentive-calc.js";

export const KARTE_FREQUENCY = 6;
export const CLINIC_VISITS_ID = "clinic_visits";
export const CLINIC_VISITS_GRADES = ["G1", "G2", "G3", "G4"];
// 本運用（2027年1月）から評価に入れる。それより前の月の評価・点数は変えない
export const CLINIC_VISITS_FROM = "2027-01";
export const CLINIC_VISITS_TEXT = `目標 ＝ 院のカルテ枚数 × ${KARTE_FREQUENCY}回（月）。実績 ＝ 院のスタッフの延べ対応人数の合計（振り分けは院長の采配）`;

const fiscalMonthOf = (monthKey) => Number(String(monthKey).slice(5, 7));
const fiscalYearOf = (monthKey) => { const [y, m] = String(monthKey).split("-").map(Number); return m >= 7 ? y : y - 1; };

// その院・その月の延べ対応人数。売上シートに無い年度・誰も人数が無い月は null
export function clinicVisits(model, clinic, monthKey) {
  if (!model || !clinic || !monthKey || fiscalYearOf(monthKey) !== model.fiscalYear) return null;
  const m = fiscalMonthOf(monthKey);
  let total = 0, any = false;
  for (const p of model.people || []) {
    if (!(clinicsAt(p, monthKey) || []).includes(clinic)) continue;
    const ms = (p.monthlySales || []).find((x) => x.month === m);
    if (ms && ms.count) { total += ms.count; any = true; }
  }
  return any ? total : null;
}

// 1つの院（兼務の院長などは院を合計）の状況。karteOf(clinic) は月末のカルテ枚数（未入力は null）
export function clinicVisitsStatus({ model, clinics, monthKey, karteOf, frequency = KARTE_FREQUENCY }) {
  const cs = (clinics || []).filter(Boolean);
  if (!cs.length) return null;
  const kartes = cs.map((c) => karteOf(c));
  const karte = kartes.some((k) => k === null || k === undefined) ? null : kartes.reduce((a, b) => a + b, 0);
  const vs = cs.map((c) => clinicVisits(model, c, monthKey));
  const visits = vs.every((v) => v === null) ? null : vs.reduce((a, v) => a + (v || 0), 0);
  const target = karte === null || karte <= 0 ? null : karte * frequency;
  return { clinics: cs, karte, frequency, target, visits, rate: target && visits !== null ? visits / target : null, avgVisits: karte && visits !== null ? visits / karte : null };
}

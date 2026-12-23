// 月次評価の個人売上の目標を、クラス別の個人生産性（本部システム EHMS と同じ計算）にそろえる（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ITEMS, itemSheetRows, parseItemSheet, withAddedDefaults, withProductivityTarget, itemsFor, scoreMonth, DEFAULT_DIST } from "../lib/evaluation.js";
import { employeeFor } from "../lib/productivity-data.js";
import { DEFAULT_MANUAL, parseManual, manualRows, withAddedManual, readStatus } from "../lib/manual.js";

const items = withAddedDefaults(DEFAULT_ITEMS);
const target = (grade, opt = {}) => {
  const its = withProductivityTarget(itemsFor(items, grade, [], DEFAULT_DIST), { grade, monthKey: "2026-12", ...opt });
  const it = its.find((x) => x.id === "personal_sales");
  return it ? it.target : null;
};

test("クラスの目標：院長120万・副院長130万・スペシャリストS2 130万", () => {
  assert.equal(target("G4"), 1200000);
  assert.equal(target("G3"), 1300000);
  assert.equal(target("S2"), 1300000);
});

test("スタッフ：勤続の段階（1年目は上限80万）。入社日が無ければ評価項目の目標のまま", () => {
  assert.equal(target("G1", { employee: { joined_on: "2026-12-01" } }), 400000);
  assert.equal(target("G1", { employee: { joined_on: "2026-06-01" } }), 800000);
  assert.equal(target("G2", { employee: { joined_on: "2025-12-01" } }), 900000);
  assert.equal(target("G2", { employee: { joined_on: "2023-04-01" } }), 1000000);
  const its = withProductivityTarget(itemsFor(items, "G2", [], DEFAULT_DIST), { grade: "G2", monthKey: "2026-12" });
  const ps = its.find((x) => x.id === "personal_sales");
  assert.equal(ps.target, 700000); // 評価項目（G2）の目標のまま
  assert.equal(ps.productivity.needsJoinedOn, true);
  assert.match(ps.note, /入社日が未入力/);
  assert.equal(target("G1"), 700000);
  // 院長は入社日が無くても120万
  assert.equal(target("G4"), 1200000);
});

test("過去の月は、その月の勤続で目標を出す", () => {
  const emp = { joined_on: "2026-01-01" };
  assert.equal(target("G1", { employee: emp, monthKey: "2026-03" }), 400000);
  assert.equal(target("G1", { employee: emp, monthKey: "2027-01" }), 900000);
});

test("時短（常勤換算0.6）は目標×0.6。EHMS の設定を変えればそれに合わせる", () => {
  assert.equal(target("G2", { employee: { joined_on: "2023-04-01", fte: 0.6 } }), 600000);
  assert.equal(target("G4", { settings: { manager: 1250000 } }), 1250000);
});

test("BM・GM・受付は評価項目シートの目標のまま", () => {
  const its = itemsFor(items, "G5", [], DEFAULT_DIST);
  assert.deepEqual(withProductivityTarget(its, { grade: "G5", monthKey: "2026-12" }), its);
});

test("院長の評価に個人売上が入る（台帳のシートに無ければ足し、重複しない）。目標どおりなら満点", () => {
  const old = { ...DEFAULT_ITEMS, G4: DEFAULT_ITEMS.G4.filter((it) => it.id !== "personal_sales") };
  const sheet = withAddedDefaults(withAddedDefaults(parseItemSheet(itemSheetRows(old))));
  assert.equal(sheet.G4.filter((it) => it.id === "personal_sales").length, 1);
  const its = withProductivityTarget(itemsFor(sheet, "G4", [], DEFAULT_DIST), { grade: "G4", monthKey: "2026-12" });
  const r = scoreMonth(its, { personal_sales: 1200000 }, {});
  const i = its.findIndex((x) => x.id === "personal_sales");
  assert.equal(r.lines[i].points, its[i].points);
  const half = scoreMonth(its, { personal_sales: 600000 }, {});
  assert.equal(half.lines[i].points, its[i].points / 2);
});

test("EHMS のスタッフとの名前の照合（空白・﨑・前方一致。あいまいなら使わない）", () => {
  const emps = [{ name: "山﨑 太郎", joined_on: "2025-04-01", active: true }, { name: "佐藤 花子", active: true }, { name: "佐藤 次郎", active: true }];
  assert.equal(employeeFor(emps, "山崎太郎").joined_on, "2025-04-01");
  assert.equal(employeeFor(emps, "佐藤"), null);
  assert.equal(employeeFor(emps, "佐藤 花子").name, "佐藤 花子");
});

test("マニュアル：前の初期値のままの個人売上の説明は、貢献度・院の予算の説明に新しくする（読んだ人には更新あり）", () => {
  const old = DEFAULT_MANUAL.filter((m) => m.id !== "g4_sales").map((m) =>
    m.id === "g2_sales" ? { ...m, body: "窓口実績＋保険請求。目標：70万円以上。" } : m.id === "g3_sales" ? { ...m, body: "目標：100万円以上を3ヶ月連続。" } : m);
  const out = withAddedManual(parseManual(manualRows(old)));
  assert.ok(out.some((m) => m.id === "g4_sales"));
  assert.match(out.find((m) => m.id === "g2_sales").body, /貢献度/);
  assert.match(out.find((m) => m.id === "g3_sales").body, /人件費×1\.15/);
  const reads = new Map([["k|G4", { at: "2026-12-20 10:00" }]]);
  assert.equal(readStatus(reads, out, "k", "G4").state, "更新あり");
});

test("巻き爪などの上乗せ（本部システムの productivity_add）：月次評価の個人売上の目標にも足す", () => {
  assert.equal(target("G4", { employee: { productivity_add: 300000 } }), 1500000);
  assert.equal(target("G2", { employee: { joined_on: "2023-04-01", productivity_add: 300000 } }), 1300000);
  const its = withProductivityTarget(itemsFor(items, "G4", [], DEFAULT_DIST), { grade: "G4", monthKey: "2026-12", employee: { productivity_add: 300000 } });
  assert.match(its.find((x) => x.id === "personal_sales").note, /上乗せ\+30万円/);
});

test("前の版（クラス別の個人生産性の説明）のままのマニュアルも、貢献度の説明に新しくする", () => {
  const v1 = DEFAULT_MANUAL.map((m) => (m.id === "g1_sales" ? { ...m, body: "窓口実績＋保険請求。目標は評価項目のとおり。" } : m));
  assert.match(withAddedManual(parseManual(manualRows(v1))).find((m) => m.id === "g1_sales").body, /貢献度/);
  const edited = DEFAULT_MANUAL.map((m) => (m.id === "g1_sales" ? { ...m, body: "院で決めた説明" } : m));
  assert.equal(withAddedManual(parseManual(manualRows(edited))).find((m) => m.id === "g1_sales").body, "院で決めた説明");
});

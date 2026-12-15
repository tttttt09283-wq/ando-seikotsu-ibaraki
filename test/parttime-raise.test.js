// 時短正社員・アルバイトの昇給・降給、アルバイトの評価項目、クラスの指定（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ITEMS, DEFAULT_DIST, itemSheetRows, parseItemSheet, withAddedDefaults, withProductivityTarget, itemsFor, scoreMonth } from "../lib/evaluation.js";
import { computeOverall, adjustRaise } from "../lib/overall.js";

const ov = (assessment, monthly) => computeOverall({ assessment, monthly, monthlyCount: 6 });

test("正社員は今までどおり（S ＝ 月＋15,000円）", () => {
  const r = adjustRaise(ov(95, 90), { grade: "G2", employee: { employment_type: "正社員" } });
  assert.equal(r.raise, 15000);
  assert.equal(r.raiseUnit, "月額");
});

test("時短正社員：改定額 × 常勤換算。常勤換算が未入力なら正社員と同じ額（印つき）", () => {
  const s = adjustRaise(ov(95, 90), { grade: "-S", employee: { fte: 0.75 } });
  assert.equal(s.raise, 11250);
  assert.match(s.raiseNote, /常勤換算0.75/);
  const a = adjustRaise(ov(85, 80), { grade: "G2", employee: { position: "時短施術者", fte: 0.75 } });
  assert.equal(a.raise, 5625);
  const m = adjustRaise(ov(95, 90), { grade: "-S", employee: {} });
  assert.equal(m.raise, 15000);
  assert.equal(m.fteMissing, true);
});

test("アルバイト・パート：S ＝ 時給＋50円、A ＝ 時給＋30円、Dでも時給は下げない", () => {
  const s = adjustRaise(ov(95, 90), { grade: "-P" });
  assert.deepEqual([s.salary, s.raise, s.raiseUnit, s.position], ["昇給", 50, "時給", "対象外"]);
  assert.equal(adjustRaise(ov(85, 80), { employee: { position: "施術者（ア）" } }).raise, 30);
  const d = adjustRaise(ov(30, 30), { grade: "-P" });
  assert.equal(d.rank, "D");
  assert.deepEqual([d.salary, d.raise], ["現状維持", 0]);
  assert.match(d.raiseNote, /下げない/);
});

test("アルバイトの評価：行動＋社会人の基本だけ（KDIなし）。全部つければランクが出る", () => {
  const items = itemsFor(withAddedDefaults(DEFAULT_ITEMS), "-P", [], DEFAULT_DIST, [{ id: "kdi_x", label: "x", kind: "KDI", points: 0, target: 10 }]);
  assert.ok(!items.some((it) => it.kind === "KDI" || it.kind === "数値"));
  const scores = Object.fromEntries(items.map((it) => [it.id, 4]));
  const r = scoreMonth(items, {}, scores);
  assert.equal(r.complete, true);
  assert.equal(r.total, 80);
  assert.equal(r.rank, "A");
  // 評価項目シートに「-P」が無ければ初期値を使う
  const old = { ...DEFAULT_ITEMS }; delete old["-P"];
  assert.ok(withAddedDefaults(parseItemSheet(itemSheetRows(old)))["-P"]);
});

test("クラスの指定：月給30万円以上で副院長のクラスにしたスタッフは、個人売上の目標130万", () => {
  const items = withAddedDefaults(DEFAULT_ITEMS);
  const its = withProductivityTarget(itemsFor(items, "G2", [], DEFAULT_DIST), { grade: "G2", monthKey: "2026-12", employee: { joined_on: "2023-04-01", productivity_class: "sub_manager" } });
  assert.equal(its.find((it) => it.id === "personal_sales").target, 1300000);
  // 指定が無ければ等級どおり（G2・3年以上＝100万）
  const auto = withProductivityTarget(itemsFor(items, "G2", [], DEFAULT_DIST), { grade: "G2", monthKey: "2026-12", employee: { joined_on: "2023-04-01" } });
  assert.equal(auto.find((it) => it.id === "personal_sales").target, 1000000);
});

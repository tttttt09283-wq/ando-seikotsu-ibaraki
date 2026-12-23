// クラス別の個人生産性とスペシャリストの売上連動給与（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../hq/ehms-calc.js", import.meta.url), "utf8"), ctx);
const E = ctx.EHMS;
const tgt = (o) => E.productivityTarget({ settings: {}, monthKey: "2026-12", ...o });

test("クラスの目標：院長120万・副院長130万・スペシャリストはS1〜S3の目標", () => {
  assert.equal(tgt({ cls: "manager" }).target, 1200000);
  assert.equal(tgt({ cls: "sub_manager" }).target, 1300000);
  assert.equal(tgt({ cls: "S2" }).target, 1300000);
  assert.equal(tgt({ cls: null }).target, null);
});

test("スタッフ：勤続で段階を踏み、1年目は80万が上限、3年目から100万", () => {
  assert.equal(E.serviceMonths("2026-12-10", "2026-12"), 1);       // 入社した月＝1か月目
  assert.equal(E.serviceMonths("2026-12-10", "2026-11"), null);    // 入社前
  assert.equal(tgt({ cls: "staff", joinedOn: "2026-12-01" }).target, 400000);  // 1か月目
  assert.equal(tgt({ cls: "staff", joinedOn: "2026-07-01" }).target, 600000);  // 6か月目
  assert.equal(tgt({ cls: "staff", joinedOn: "2026-06-01" }).target, 800000);  // 7か月目
  const y1 = tgt({ cls: "staff", joinedOn: "2026-01-01" });                     // 12か月目
  assert.equal(y1.target, 800000);
  assert.match(y1.step, /1年目（12か月目）/);
  assert.equal(tgt({ cls: "staff", joinedOn: "2025-12-01" }).target, 900000);  // 13か月目＝2年目
  assert.equal(tgt({ cls: "staff", joinedOn: "2024-12-01" }).target, 1000000); // 25か月目＝3年目
  // 1年目の段階を上限より高くしても、上限で止める
  const s = { staff_steps: [{ from: 1, target: 950000 }, { from: 13, target: 1000000 }] };
  assert.equal(tgt({ cls: "staff", joinedOn: "2026-10-01", settings: s }).target, 800000);
  // 入社日が無ければ目標を決めない（後から入社日を入れられる）。入社前の月も目標なし
  const u = tgt({ cls: "staff" });
  assert.equal(u.target, null);
  assert.equal(u.needsJoinedOn, true);
  assert.equal(tgt({ cls: "staff", joinedOn: "2027-01-10" }).target, null);
  // 院長・副院長・スペシャリストは入社日が無くても目標がある
  assert.equal(tgt({ cls: "manager" }).target, 1200000);
});

test("時短（常勤換算0.6）は目標×0.6", () => {
  assert.equal(tgt({ cls: "manager", fte: 0.6 }).target, 720000);
  assert.equal(tgt({ cls: "manager", fte: 1.2 }).target, 1200000);
});

test("クラスの判定：等級とコースが先、無ければ役職名", () => {
  const c = (o) => E.productivityClass(o);
  assert.equal(c({ grade: "G4" }), "manager");
  assert.equal(c({ grade: "G3" }), "sub_manager");
  assert.equal(c({ grade: "G1" }), "staff");
  assert.equal(c({ grade: "-S" }), "staff");
  assert.equal(c({ grade: "G4", track: "special" }), "S2");
  assert.equal(c({ grade: "G3", track: "special" }), "S1");
  assert.equal(c({ grade: "G5" }), null);
  assert.equal(c({ grade: "-R", position: "施術者" }), null);
  assert.equal(c({ position: "副院長" }), "sub_manager");
  assert.equal(c({ position: "院長" }), "manager");
  assert.equal(c({ position: "受付" }), null);
  assert.equal(c({ position: "施術者" }), "staff");
});

test("設定：おかしな値は初期値に戻し、段階は1か月目から並べ直す", () => {
  const s = E.productivitySettings({ manager: -1, staff_steps: [{ from: 13, target: 900000 }, { from: 4, target: 500000 }, { from: 0, target: 1 }], special: { S1: { rate: 1.5 } } });
  assert.equal(s.manager, 1200000);
  assert.deepEqual(s.staff_steps.map((x) => x.from), [1, 4, 13]);
  assert.equal(s.special.S1.rate, null);
  // 給与率・保障給は productivity_pay からだけ読む（productivity に書いてあっても使わない）
  const t = E.productivitySettings({ special: { S2: { target: 1400000, rate: 0.5, guarantee: 1 } } }, { special: { S2: { rate: 0.3, guarantee: 350000 } } });
  assert.equal(t.special.S2.target, 1400000);
  assert.equal(t.special.S2.rate, 0.3);
  assert.equal(t.special.S2.guarantee, 350000);
  assert.equal(E.productivitySettings({ special: { S2: { rate: 0.5 } } }).special.S2.rate, null);
});

test("スペシャリストの給与：売上×給与率、保障給を下回らない。未設定なら計算しない", () => {
  const a = E.specialistPay({ sales: 1300000, rate: 0.3, guarantee: 300000, socialRate: 0.155 });
  assert.equal(a.pay, 390000);
  assert.equal(a.guaranteed, false);
  assert.ok(Math.abs(a.laborRatio - 390000 * 1.155 / 1300000) < 1e-9);
  const b = E.specialistPay({ sales: 800000, rate: 0.3, guarantee: 300000 });
  assert.equal(b.pay, 300000);
  assert.equal(b.guaranteed, true);
  assert.equal(E.specialistPay({ sales: 1000000, rate: null }).pay, null);
  assert.equal(E.specialistPay({ sales: null, rate: 0.3 }).pay, null);
});

test("上乗せ（例：巻き爪 +30万）：目標 ＝ クラスの目標 × 常勤換算 ＋ 上乗せ", () => {
  assert.equal(tgt({ cls: "manager", add: 300000 }).target, 1500000);
  assert.equal(tgt({ cls: "staff", joinedOn: "2023-04-01", add: 300000 }).target, 1300000);
  // 常勤換算は上乗せにはかけない
  assert.equal(tgt({ cls: "staff", joinedOn: "2023-04-01", fte: 0.5, add: 300000 }).target, 800000);
  // 空・0 は上乗せなし。入社日が無いスタッフは目標を決めないまま
  assert.equal(tgt({ cls: "manager", add: null }).target, 1200000);
  assert.equal(tgt({ cls: "staff", add: 300000 }).target, null);
  assert.equal(tgt({ cls: null, add: 300000 }).target, null);
  assert.equal(tgt({ cls: "manager", add: 300000 }).explain.inputs["上乗せ"], 300000);
});

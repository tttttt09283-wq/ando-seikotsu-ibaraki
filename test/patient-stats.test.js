// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../sales-report-logic.js", import.meta.url), "utf8"), ctx);
vm.runInNewContext(readFileSync(new URL("../patient-stats-logic.js", import.meta.url), "utf8"), ctx);
const PS = ctx.PatientStats, SR = ctx.SalesReport;
const plain = (v) => JSON.parse(JSON.stringify(v));

const pays = [
  { id: 1, payment_date: "2026-10-05", total_amount: 1500, insurance_amount: 500, jifee_amount: 1000, insurance_type: "手技療法", jifee_items: [{ label: "美容鍼", amount: 1000 }] },
  { id: 2, payment_date: "2026-10-05", total_amount: 33000, insurance_amount: 0, jifee_amount: 33000, jifee_items: [{ label: "SIXPAD 10回券", amount: 33000 }] }, // 同じ日＝1回
  { id: 3, payment_date: "2026-10-12", total_amount: 800, insurance_amount: 800, jifee_amount: 0, insurance_type: "鍼灸併用", ju_insurance_amount: 500, acu_insurance_amount: 300 },
  { id: 4, payment_date: "2026-11-02", total_amount: 3300, insurance_amount: 0, jifee_amount: 3300, jifee_items: [{ label: "マッサージ", amount: 2200 }] }, // 項目なし 1,100
  { id: 5, payment_date: "2026-11-20", total_amount: 300, insurance_amount: 300, jifee_amount: 0, insurance_type: "鍼灸のみ", acu_reimburse: true }, // 償還払い＝請求しない
  { id: 6, payment_date: "2026-11-21", total_amount: -1000, is_refund: true },
  { id: 7, payment_date: "2026-11-22", total_amount: 5000, is_training: true },
];

test("来院回数・支払合計（返金を引く）・LTV（保険請求の見込みを足す）", () => {
  const s = PS.stats(pays, { today: "2026-12-01", SalesReport: SR });
  assert.equal(s.visits, 4);
  assert.equal(s.paidGross, 38900);
  assert.equal(s.refundTotal, -1000);
  assert.equal(s.paid, 37900);
  assert.equal(s.juVisits, 2); // 10/5 手技、10/12 併用
  assert.equal(s.acuVisits, 2); // 10/12、11/20
  assert.equal(s.acuClaimVisits, 1); // 償還払いは請求しない
  assert.equal(s.claim, 3000);
  assert.equal(s.ltv, 40900);
  assert.equal(s.first, "2026-10-05");
  assert.equal(s.last, "2026-11-20");
  assert.equal(s.months, 2);
  assert.equal(s.daysSinceLast, 11);
  assert.equal(s.ltvPerMonth, 20450);
  assert.deepEqual(plain(s.monthly), [{ month: "2026-10", visits: 2, paid: 35300 }, { month: "2026-11", visits: 2, paid: 2600 }]);
});

test("自費の内訳：種類ごと、項目の無い自費は「その他の自費」", () => {
  const s = PS.stats(pays, { SalesReport: SR });
  const by = Object.fromEntries(s.jifeeBreakdown.map((k) => [k.id, k.amount]));
  assert.deepEqual(plain(by), { ticket: 33000, other: 3300, beauty: 1000 });
  assert.equal(s.jifeeBreakdown.reduce((a, k) => a + k.amount, 0), s.jifeePaid);
});

test("家族：同じ電話番号（自動）＋手で登録（両方向）", () => {
  const people = [{ name: "山田 花子", phone: "090-1111-2222" }, { name: "山田 太郎", phone: "09011112222" }, { name: "佐藤 一", phone: "08000000000" }];
  let m = PS.linkFamily({}, "山田 花子", "佐藤 一", true);
  assert.deepEqual(plain(m), { 山田花子: ["佐藤 一"], 佐藤一: ["山田 花子"] });
  const f = PS.family("山田 花子", "090-1111-2222", people, m);
  assert.deepEqual(plain(f.map((x) => [x.name, x.auto, x.manual])), [["佐藤 一", false, true], ["山田 太郎", true, false]]);
  m = PS.linkFamily(m, "佐藤 一", "山田 花子", false);
  assert.deepEqual(plain(m), {});
  assert.equal(PS.family("佐藤 一", "", people, {}).length, 0);
});

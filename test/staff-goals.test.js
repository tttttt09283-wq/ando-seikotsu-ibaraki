// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../staff-goals-logic.js", import.meta.url), "utf8"), ctx);
const SG = ctx.StaffGoals;
const plain = (v) => JSON.parse(JSON.stringify(v));

const payments = [
  // 1回目（新規）：保険はA(1)、自費の鍼はB(2)、物販はA
  { id: 1, booking_id: 10, patient_name: "架空 太郎", payment_date: "2026-11-01", staff_id: 1, insurance_staff_id: 1, insurance_amount: 1000, jifee_amount: 4000, total_amount: 5000,
    jifee_items: [{ label: "鍼", amount: 3000, staff_id: 2 }, { label: "物販：インソール", amount: 1000, staff_id: 1 }] },
  // 同じ予約の追加会計（客数は増えない）
  { id: 2, booking_id: 10, patient_name: "架空 太郎", payment_date: "2026-11-01", staff_id: 1, insurance_amount: 0, jifee_amount: 500, total_amount: 500, jifee_items: [] },
  // 2回目（再来）：担当Aのみ
  { id: 3, booking_id: 11, patient_name: "架空 太郎", payment_date: "2026-11-03", staff_id: 1, insurance_amount: 800, jifee_amount: 0, total_amount: 800, jifee_items: [] },
  // 期間外
  { id: 4, booking_id: 12, patient_name: "架空 花子", payment_date: "2026-10-30", staff_id: 2, insurance_amount: 0, jifee_amount: 5000, total_amount: 5000, jifee_items: [] },
  // 返金（Aの技術から引く。客数は数えない）
  { id: "refund_1", is_refund: true, booking_id: 11, patient_name: "架空 太郎", payment_date: "2026-11-04", staff_id: 1, total_amount: -300 },
];

test("担当ごとに技術・商品へ分け、同じ予約は1人と数える", () => {
  const rows = SG.summarize(payments, { from: "2026-11-01", to: "2026-11-05" });
  const a = rows.find((r) => r.staffId === 1);
  const b = rows.find((r) => r.staffId === 2);
  assert.equal(a.tech, 1000 + 500 + 800 - 300);
  assert.equal(a.goods, 1000);
  assert.equal(a.total, 3000);
  assert.equal(a.visits, 2);
  assert.equal(a.goodsVisits, 1);
  assert.equal(a.newVisits, 1);
  assert.equal(a.repeatVisits, 1);
  assert.equal(a.avg, 1500);
  // B は Aの患者さんの鍼を担当しただけ：売上と技術の客数には入るが、総合の客数（担当した人数）には入らない
  assert.deepEqual(plain(b), { staffId: 2, total: 3000, tech: 3000, goods: 0, visits: 0, techVisits: 1, goodsVisits: 0, newVisits: 0, repeatVisits: 0, judoVisits: 0, shinkyuVisits: 0, judoClaimVisits: 0, shinkyuClaimVisits: 0, claimJu: 0, claimAcu: 0, claim: 0, grand: 3000, avg: 0, techAvg: 3000, goodsAvg: 0 });
});

test("回数券・フリーパスの消化など ¥0 の会計も、担当した1人として数える", () => {
  const zero = [
    { id: 11, booking_id: 21, patient_name: "架空 次郎", payment_date: "2026-11-02", staff_id: 4, insurance_amount: 0, jifee_amount: 0, total_amount: 0, jifee_items: [] },
    { id: 12, booking_id: 22, patient_name: "架空 次郎", payment_date: "2026-11-03", staff_id: 4, insurance_amount: 0, jifee_amount: 0, total_amount: 0, jifee_items: [] },
    { id: 13, booking_id: 23, patient_name: "架空 三郎", payment_date: "2026-11-03", staff_id: 4, insurance_amount: 1000, jifee_amount: 0, total_amount: 1000, jifee_items: [] },
  ];
  const [r] = SG.summarize(zero, { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(plain([r.visits, r.techVisits, r.total, r.avg, r.newVisits, r.repeatVisits]), [3, 3, 1000, 333, 2, 1]);
});

test("店舗で絞り込める", () => {
  const storeOf = (id) => (id === 11 ? 2 : 1);
  const rows = SG.summarize(payments, { from: "2026-11-01", to: "2026-11-05", storeId: 2, storeOfBooking: storeOf });
  assert.deepEqual(plain(rows.map((r) => [r.staffId, r.total])), [[1, 500]]);
});

test("順位：同じ値は同じ順位、売上比率は全体に占める割合", () => {
  const rows = SG.rank([{ staffId: 1, total: 100, visits: 2 }, { staffId: 2, total: 300, visits: 2 }, { staffId: 3, total: 100, visits: 1 }], "visits");
  assert.deepEqual(plain(rows.map((r) => [r.staffId, r.rank, r.share])), [[2, 1, 60], [1, 1, 20], [3, 3, 20]]);
});

test("商品の判定", () => {
  assert.equal(SG.isGoodsLabel("物販：室内サンダル"), true);
  assert.equal(SG.isGoodsLabel("フリーパス 3ヶ月"), false);
  assert.equal(SG.isGoodsLabel("鍼"), false);
});

test("達成率：多いほど良い／少ないほど良い", () => {
  assert.equal(SG.achievement(100, 80, "up"), 80);
  assert.equal(SG.achievement(10, 8, "down"), 100);
  assert.equal(SG.achievement(10, 12, "down"), 80);
  assert.equal(SG.achievement(100, null, "up"), null);
});

test("実績：自動の指標はサマリー、手入力は保存した値", () => {
  const row = { total: 50000, visits: 20 };
  assert.equal(SG.actualOf({ metric: "total" }, "2026-11", row), 50000);
  assert.equal(SG.actualOf({ metric: "manual", results: { "2026-11": { actual: 7 } } }, "2026-11", row), 7);
  assert.equal(SG.actualOf({ metric: "manual", results: {} }, "2026-11", row), null);
  assert.deepEqual(plain(SG.monthRange("2026-02")), { from: "2026-02-01", to: "2026-02-28" });
});

test("保険の担当：鍼灸保険の担当があれば、柔整の分と鍼灸の分を分ける", () => {
  // 保険診療＋鍼灸併用：保険 1,100円（柔整 600・鍼灸 500）。柔整＝A(1)、鍼灸＝B(2)
  const p = { staff_id: 1, insurance_staff_id: 1, acu_insurance_staff_id: 2, insurance_amount: 1100, ju_insurance_amount: 600, acu_insurance_amount: 500, total_amount: 1100, jifee_items: [] };
  assert.deepEqual(plain(SG.insuranceShares(p, 1)), [{ staffId: 1, amount: 600 }, { staffId: 2, amount: 500 }]);
  const split = plain(SG.splitPayment(p)).sort((a, b) => a.staffId - b.staffId);
  assert.deepEqual(split, [{ staffId: 1, tech: 600, goods: 0 }, { staffId: 2, tech: 500, goods: 0 }]);
  // 鍼灸のみ：柔整の分が無い → 全額が鍼灸の担当
  assert.deepEqual(plain(SG.insuranceShares({ insurance_staff_id: 2, acu_insurance_staff_id: 2, insurance_amount: 500, acu_insurance_amount: 500 }, 1)), [{ staffId: 2, amount: 500 }]);
  // 鍼灸の担当が無い古い会計は、これまでどおり全額を保険の担当へ
  assert.deepEqual(plain(SG.insuranceShares({ insurance_staff_id: 3, insurance_amount: 1100, acu_insurance_amount: 500 }, 1)), [{ staffId: 3, amount: 1100 }]);
  // 保険の担当が無ければ会計の担当
  assert.deepEqual(plain(SG.insuranceShares({ insurance_amount: 800 }, 4)), [{ staffId: 4, amount: 800 }]);
  assert.deepEqual(plain(SG.insuranceShares({ insurance_amount: 0 }, 4)), []);
});

test("客数のうち保険：柔整・鍼灸を来院ごとに会計の担当で数える（併用は両方）", () => {
  const ps = [
    { id: 1, booking_id: 1, patient_name: "架空 一", payment_date: "2026-12-01", staff_id: 1, insurance_type: "手技療法", insurance_amount: 500, total_amount: 500 },
    { id: 2, booking_id: 1, patient_name: "架空 一", payment_date: "2026-12-01", staff_id: 1, insurance_type: "手技療法", insurance_amount: 500, total_amount: 500 }, // 同じ来院は1回
    { id: 3, booking_id: 2, patient_name: "架空 二", payment_date: "2026-12-01", staff_id: 1, insurance_type: "手技療法＋鍼灸併用", insurance_amount: 900, total_amount: 900 },
    { id: 4, booking_id: 3, patient_name: "架空 三", payment_date: "2026-12-01", staff_id: 1, insurance_type: "鍼灸のみ", insurance_amount: 600, total_amount: 600 },
    { id: 5, booking_id: 4, patient_name: "架空 四", payment_date: "2026-12-01", staff_id: 1, insurance_amount: 0, total_amount: 3000 }, // 自費だけ
    { id: 6, booking_id: 5, patient_name: "架空 五", payment_date: "2026-12-01", staff_id: 2, insurance_amount: 400, total_amount: 400 }, // 区分なし＋保険あり→柔整
  ];
  const rows = SG.summarize(ps, { from: "2026-12-01", to: "2026-12-31" });
  const a = rows.find((r) => r.staffId === 1), b = rows.find((r) => r.staffId === 2);
  assert.equal(a.visits, 4);
  assert.equal(a.judoVisits, 2);
  assert.equal(a.shinkyuVisits, 2);
  assert.equal(b.judoVisits, 1);
  assert.equal(b.shinkyuVisits, 0);
});

test("保険請求（見込み）：施術した人に、柔整・鍼灸を分けて付ける（償還払いは請求しない）", () => {
  const ps = [
    { id: 1, booking_id: 1, patient_name: "架空 一", payment_date: "2026-12-01", staff_id: 1, insurance_type: "手技療法", insurance_amount: 500, total_amount: 500 },
    { id: 2, booking_id: 1, patient_name: "架空 一", payment_date: "2026-12-01", staff_id: 1, insurance_type: "手技療法", insurance_amount: 500, total_amount: 500 }, // 同じ来院は1回
    { id: 3, booking_id: 2, patient_name: "架空 二", payment_date: "2026-12-01", staff_id: 1, insurance_staff_id: 1, acu_insurance_staff_id: 2, insurance_type: "手技療法＋鍼灸併用", insurance_amount: 900, acu_insurance_amount: 300, total_amount: 900 },
    { id: 4, booking_id: 3, patient_name: "架空 三", payment_date: "2026-12-01", staff_id: 2, insurance_type: "鍼灸のみ", insurance_amount: 600, total_amount: 600, acu_reimburse: true },
    { id: 5, booking_id: 4, patient_name: "架空 四", payment_date: "2026-12-02", staff_id: 2, insurance_type: "鍼灸のみ", insurance_amount: 600, total_amount: 600 },
  ];
  const rows = SG.summarize(ps, { from: "2026-12-01", to: "2026-12-31" });
  const a = rows.find((r) => r.staffId === 1), b = rows.find((r) => r.staffId === 2);
  assert.deepEqual(plain([a.claimJu, a.claimAcu, a.claim, a.grand]), [2000, 0, 2000, 3600]);
  assert.deepEqual(plain([b.claimJu, b.claimAcu, b.claim, b.grand]), [0, 2000, 2000, 3500]);
});

test("月の目標ボードの指標：目標が空ならボードの数字、実績はボードの実績", () => {
  const g = { metric: "boardSales", target: null };
  const board = { goal: { sales: 800000, visits: 120 }, actual: { sales: 600000, visits: 90 } };
  assert.equal(SG.targetOf(g, board), 800000);
  assert.equal(SG.actualOf(g, "2026-12", null, board), 600000);
  assert.equal(SG.targetOf({ ...g, target: 700000 }, board), 700000);
  assert.equal(SG.targetOf({ metric: "boardVisits", target: "" }, board), 120);
  assert.equal(SG.targetOf({ metric: "boardVisits", target: "" }, { goal: {} }), null);
  assert.equal(SG.actualOf({ metric: "boardVisits" }, "2026-12", { visits: 7 }, null), 7); // ボードが無ければ個人サマリーの客数
});

test("目標の名前から指標を自動で選ぶ", () => {
  const g = (t) => SG.guessMetric(t);
  assert.deepEqual([g("月の総合売上"), g("新規客数"), g("客単価 5,000円"), g("柔整の請求"), g("鍼灸保険の客数"), g("総合計"), g("ボードの売上目標"), g("商品売上"), g("回数券の提案")],
    ["total", "newVisits", "avg", "claimJu", "shinkyuVisits", "grand", "boardSales", "goods", null]);
});

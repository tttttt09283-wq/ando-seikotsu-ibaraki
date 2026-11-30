// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../inventory-logic.js", import.meta.url), "utf8"), ctx);
const I = ctx.InventoryLogic;

const items = [
  { id: 1, name: "インソール", price: 5500, cost: 2200, reorder_point: 3 },
  { id: 2, name: "室内サンダル", price: 4400, cost: 1800, reorder_point: 0 },
  { id: 3, name: "テーピング", category: "消耗品", price: 0, cost: 500, pos_label: "" },
];
const moves = [
  { item_id: 1, date: "2026-10-05", kind: "purchase", qty: 10, amount: 22000 },
  { item_id: 1, date: "2026-11-02", kind: "purchase", qty: 5, amount: null }, // 金額なし → 5×2200
  { item_id: 2, date: "2026-11-03", kind: "purchase", qty: 4, amount: 7000 },
  { item_id: 3, date: "2026-11-01", kind: "purchase", qty: 20, amount: 10000 },
  { item_id: 3, date: "2026-11-20", kind: "use", qty: -6 },
  { item_id: 1, date: "2026-11-28", kind: "adjust", qty: -1 },
];
const pay = (date, items, extra = {}) => ({ payment_date: date, jifee_items: items, ...extra });
const payments = [
  pay("2026-10-20", [{ label: "物販：インソール", amount: 5500 }]),
  pay("2026-11-10", [{ label: "物販：インソール", amount: 11000 }, { label: "物販：室内サンダル", amount: 4400 }]),
  pay("2026-11-12", [{ label: "物販：インソール", amount: 5500 }]),
  pay("2026-11-13", [{ label: "物販：インソール", amount: 5500 }], { is_training: true }), // 練習は数えない
  pay("2026-11-14", [{ label: "物販：インソール", amount: 5500 }], { is_refund: true }),
  pay("2026-11-15", [{ label: "カルテ管理料", amount: 300 }]),
];

test("販売数：金額が2個分なら2個、ラベルで商品を当てる", () => {
  assert.equal(I.soldQty({ amount: 11000 }, items[0]), 2);
  assert.equal(I.soldQty({ amount: 5000 }, items[0]), 1);
  assert.equal(I.soldQty({ amount: 0, qty: 3 }, items[0]), 3);
  assert.equal(I.matchItem("物販：室内サンダル", items).id, 2);
  assert.equal(I.matchItem("カルテ管理料", items), null);
});

test("11月の在庫表：期首・仕入れ・販売・期末・粗利・原価率・仕入れ対売上", () => {
  const { from, to } = I.monthRange("2026-11");
  assert.equal(to, "2026-11-30");
  const r = I.report({ items, moves, payments, from, to });
  const ins = r.rows.find((x) => x.id === 1);
  assert.equal(ins.opening, 9); // 10仕入れ − 10月に1個販売
  assert.equal(ins.purchaseQty, 5);
  assert.equal(ins.purchaseAmt, 11000);
  assert.equal(ins.soldQty, 3);
  assert.equal(ins.sales, 16500);
  assert.equal(ins.adjustQty, -1);
  assert.equal(ins.closing, 10); // 9+5−3−1
  assert.equal(ins.stockValue, 22000);
  assert.equal(ins.cogs, 6600);
  assert.equal(ins.grossProfit, 9900);
  assert.equal(ins.costRate, 0.4);
  assert.equal(ins.salesPerPurchase, 1.5);
  assert.equal(ins.reorder, false);

  const tape = r.rows.find((x) => x.id === 3);
  assert.equal(tape.useQty, 6);
  assert.equal(tape.useCost, 3000);
  assert.equal(tape.closing, 14);
  assert.equal(tape.costRate, null); // 売上ゼロは算出不可
  assert.equal(tape.salesPerPurchase, 0);

  // 合計の比率は合計から出し直す
  const t = r.total;
  assert.equal(t.sales, 16500 + 4400);
  assert.equal(t.purchaseAmt, 11000 + 7000 + 10000);
  assert.equal(t.cogs, 6600 + 1800);
  assert.equal(t.costRate, (6600 + 1800) / (16500 + 4400));
  assert.equal(t.salesPerPurchase, (16500 + 4400) / 28000);
});

test("発注点：期末在庫が発注点以下でアラート・マイナス在庫も分かる", () => {
  const r = I.report({ items, moves: [], payments, from: "2026-11-01", to: "2026-11-30" });
  const ins = r.rows.find((x) => x.id === 1);
  assert.equal(ins.closing, -4); // 仕入れの記録がないのに売れている
  assert.equal(ins.short, true);
  assert.equal(ins.reorder, true);
  assert.equal(I.stocktakeDiff(8, 10), -2);
});

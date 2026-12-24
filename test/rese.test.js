// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../rese-logic.js", import.meta.url), "utf8"), ctx);
const R = ctx.ReseLogic;
const plain = (v) => JSON.parse(JSON.stringify(v));
const P = (d, type, ins = 500) => ({ payment_date: d, insurance_type: type, insurance_amount: ins });

test("いるレセ：その月の会計の保険区分（併用は2枚）。まだ無ければ前の保険の会計と同じ", () => {
  assert.deepEqual(plain(R.needFor([P("2026-12-02", "手技療法＋鍼灸併用")], "2026-12")), { ju: true, acu: true, both: true, src: "month" });
  assert.deepEqual(plain(R.needFor([P("2026-12-02", "鍼灸のみ")], "2026-12")), { ju: false, acu: true, both: false, src: "month" });
  // 12月はまだ自費だけ → 11月の保険（手技）と同じ
  assert.deepEqual(plain(R.needFor([P("2026-11-20", "手技療法"), P("2026-12-01", null, 0)], "2026-12")), { ju: true, acu: false, both: false, src: "prev" });
  assert.equal(R.needFor([P("2026-12-01", null, 0)], "2026-12").src, null); // 保険なし
  assert.equal(R.needFor([{ ...P("2026-12-01", "手技療法"), is_refund: true }], "2026-12").src, null);
});

test("もらった記録：柔整＝YYYY-MM、鍼灸＝YYYY-MM:acu。1枚だけの方は前の記録もそのまま済み", () => {
  const both = { ju: true, acu: true, both: true };
  assert.deepEqual(plain(R.status({ rese_months: ["2026-12"] }, "2026-12", both).missing), ["acu"]);
  assert.equal(R.status({ rese_months: ["2026-12", "2026-12:acu"] }, "2026-12", both).allDone, true);
  const acuOnly = { ju: false, acu: true, both: false };
  assert.equal(R.status({ rese_months: ["2026-12"] }, "2026-12", acuOnly).allDone, true);
  assert.deepEqual(plain(R.status({}, "2026-12", acuOnly).missing), ["acu"]);
  assert.equal(R.status({}, "2026-12", { ju: false, acu: false }).allDone, false);
  // 切り替え
  assert.deepEqual(plain(R.toggle(["2026-11"], "2026-12", "acu", true, both)), ["2026-11", "2026-12:acu"]);
  assert.deepEqual(plain(R.toggle(["2026-12", "2026-12:acu"], "2026-12", "acu", false, acuOnly)), []);
  assert.deepEqual(plain(R.toggle(["2026-12", "2026-12:acu"], "2026-12", "ju", false, both)), ["2026-12:acu"]);
});

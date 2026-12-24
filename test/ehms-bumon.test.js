// 部門別推移（会計の院ごとの月次損益と同じ形）の計算（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import "../hq/ehms-calc.js";
const E = globalThis.EHMS;

const A = (code, section, extra = {}) => ({ id: code, code, section, is_labor: false, hq_only: false, ...extra });
const accounts = [A("R00", "revenue"), A("R90", "revenue"), A("C01", "cogs"), A("S00", "sga", { is_labor: true }), A("S25", "sga", { is_labor: true }),
  A("S08", "sga", { is_labor: true }), A("S09", "sga"), A("S10", "sga"), A("S19", "sga"), A("S26", "sga"), A("S27", "sga"), A("S12", "sga"),
  A("S11", "sga"), A("S16", "sga"), A("S17", "sga"), A("S24", "sga"), A("N01", "non_op_income"), A("N02", "non_op_expense")];
const rec = (code, k) => ({ account_id: code, amount: k * 1000 });
const row = (p, key) => p.rows.find((r) => r.key === key);

test("部門別推移の形：粗利益・給与合計・営業利益・経常利益。比率は売上系は売上、経費は粗利益に対して", () => {
  const records = [rec("R00", 3000), rec("C01", 100), rec("S00", 1200), rec("S09", 50), rec("S08", 180), rec("S10", 10), rec("S19", 20), rec("S26", 10),
    rec("S27", 30), rec("S12", 20), rec("S11", 300), rec("S16", 10), rec("S17", 60), rec("S24", 150), rec("N01", 5), rec("N02", 15)];
  const p = E.bumonPl({ records, budget: [rec("R90", 3200)], accounts });
  assert.equal(p.sales, 3000000);
  assert.equal(row(p, "gross").value, 2900000);
  assert.equal(p.laborTotal, (1200 + 50 + 180 + 10 + 20 + 10) * 1000, "給与合計＝給与手当＋役員報酬＋通勤費＋法定福利＋福利厚生＋採用費＋外注費");
  assert.equal(row(p, "salary").value, 1200000, "給与手当には法定福利・役員報酬を入れない");
  assert.equal(row(p, "other").value, 150000, "他経費＝内訳の行に無い販管費");
  assert.equal(row(p, "sga").value, (1470 + 30 + 20 + 300 + 10 + 60 + 150) * 1000);
  assert.equal(p.operating, 2900000 - 2040000);
  assert.equal(p.ordinary, 860000 + 5000 - 15000);
  assert.equal(Math.round(row(p, "budget").rate * 1000) / 1000, 0.938, "達成率＝売上÷予算");
  assert.equal(row(p, "cogs").rate, 100 / 3000, "原価は売上に対して");
  assert.equal(row(p, "laborTotal").rate, 1470 / 2900, "人件費は粗利益に対して");
  assert.ok(p.explain.formula && p.explain.version);
});

test("未入力は null（0 と区別）。売上が無い本部は比率を出さない", () => {
  const hq = E.bumonPl({ records: [rec("S25", 1080), rec("S24", 3000)], budget: [], accounts });
  assert.equal(hq.sales, null);
  assert.equal(row(hq, "budget").value, null);
  assert.equal(row(hq, "officer").value, 1080000);
  assert.equal(row(hq, "laborTotal").rate, null, "粗利益が無ければ算出不可");
  assert.equal(hq.operating, -4080000);
  const empty = E.bumonPl({ records: [], budget: [], accounts });
  assert.equal(empty.hasData, false);
  assert.equal(empty.operating, null);
  assert.equal(row(empty, "rent").value, null);
});

test("会計の目安との比べ方：人件費は42%以上で限界、営業利益は10%以下で限界", () => {
  assert.equal(E.bumonJudge("laborTotal", 0.38), "ok");
  assert.equal(E.bumonJudge("laborTotal", 0.41), "warn");
  assert.equal(E.bumonJudge("laborTotal", 0.45), "ng");
  assert.equal(E.bumonJudge("operating", 0.2), "ok");
  assert.equal(E.bumonJudge("operating", 0.12), "warn");
  assert.equal(E.bumonJudge("operating", 0.08), "ng");
  assert.equal(E.bumonJudge("rent", 0.12), "warn");
  assert.equal(E.bumonJudge("other", 0.5), null, "目安が無い行は判定しない");
  assert.equal(E.bumonJudge("laborTotal", null), null);
});

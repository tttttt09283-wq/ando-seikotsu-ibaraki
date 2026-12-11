// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../churn-logic.js", import.meta.url), "utf8"), ctx);
const C = ctx.ChurnLogic;
const plain = (v) => JSON.parse(JSON.stringify(v));

let id = 0;
const bookings = [];
const payments = [];
const visit = (name, date, staff = 1, store = 1) => {
  id++;
  bookings.push({ id, patient_name: name, date, staff_id: staff, store_id: store });
  payments.push({ id, booking_id: id, patient_name: name, payment_date: date, total_amount: 1000 });
};
// A：9/1, 9/20, 10/30（10/20に離反 → 10/30に戻る）, 以後来ない（11/30に離反）
visit("山田 太郎", "2026-09-01"); visit("山田 太郎", "2026-09-20"); visit("山田太郎", "2026-10-30", 2);
// B：10/5 だけ（11/5に離反）
visit("佐藤 花子", "2026-10-05", 3);
// C：11/20 だけ（12/20 が来ていないので、12/11 時点ではまだ離反ではない）
visit("鈴木 一郎", "2026-11-20");
// 茨木の人（院で分ける）
visit("茨木 次郎", "2026-10-01", 4, 2);
payments.push({ id: 999, booking_id: 1, payment_date: "2026-09-01", is_refund: true, total_amount: -1000 });

const today = "2026-12-11";

test("1か月後の日（月末は丸める）", () => {
  assert.equal(C.oneMonthAfter("2026-01-31"), "2026-02-28");
  assert.equal(C.oneMonthAfter("2026-10-05"), "2026-11-05");
});

test("離反：最後の来院から1か月来なかった方を、1か月たった月に数える（戻った日も）", () => {
  const byKey = C.visitsByPatient(payments, bookings, { storeId: 1 });
  assert.equal(byKey["山田太郎"].visits.length, 3); // 名前の空白は同じ人
  const ev = C.churnEvents(byKey, today);
  assert.deepEqual(plain(ev.map((e) => [e.key, e.lastVisit, e.churnDate, e.back])), [
    ["山田太郎", "2026-09-20", "2026-10-20", "2026-10-30"],
    ["佐藤花子", "2026-10-05", "2026-11-05", null],
    ["山田太郎", "2026-10-30", "2026-11-30", null],
  ]);
  const m = C.monthlyChurn(byKey, today, "2026-10", "2026-12");
  assert.deepEqual(plain(m.map((r) => [r.month, r.churn, r.base, r.back])), [
    ["2026-10", 1, 1, 1],
    ["2026-11", 2, 2, 0],
    ["2026-12", 0, 1, 0],
  ]);
  assert.equal(m[1].rate, 1);
  assert.equal(m[2].partial, true);
  const staff = C.churnByStaff(ev.filter((e) => e.churnDate.startsWith("2026-11")));
  assert.deepEqual(plain(staff.map((s) => [s.staffId, s.churn])).sort(), [[2, 1], [3, 1]]);
});

test("最終来院チェック：20日以上・60日以上・90日以上、次の予約も分かる", () => {
  const bk = [...bookings, { id: 500, patient_name: "佐藤花子", date: "2026-12-20", store_id: 1 }];
  const byKey = C.visitsByPatient(payments, bk, { storeId: 1 });
  const r = C.lastVisitCheck(byKey, bk, today, { storeId: 1 });
  // 鈴木：11/20 → 21日、山田：10/30 → 42日、佐藤：10/5 → 67日
  assert.deepEqual(plain(r.byBand.d20.map((x) => [x.name, x.days])), [["山田 太郎", 42], ["鈴木 一郎", 21]]);
  assert.deepEqual(plain(r.byBand.d60.map((x) => [x.name, x.days, x.next])), [["佐藤 花子", 67, "2026-12-20"]]);
  assert.equal(r.byBand.d90.length, 0);
});

test("カレンダーのフォロー：キャンセルで次の予約なし・20〜30日来院なし", () => {
  const T = "2026-12-11";
  const bk = [
    { id: 1, patient_name: "取消 次郎", date: "2026-12-05", cancelled: true, store_id: 1, staff_id: 2, cancel_reason: "体調不良" },
    { id: 2, patient_name: "取消 予約あり", date: "2026-12-06", cancelled: true, store_id: 1 },
    { id: 3, patient_name: "取消 予約あり", date: "2026-12-20", cancelled: false, store_id: 1 },
    { id: 4, patient_name: "取消 来た", date: "2026-12-01", cancelled: true, store_id: 1 },
    { id: 5, patient_name: "取消 来た", date: "2026-12-03", cancelled: false, store_id: 1 },
    { id: 6, patient_name: "取消 古い", date: "2026-10-01", cancelled: true, store_id: 1 },
    { id: 7, patient_name: "空き 二五日", date: "2026-11-16", cancelled: false, store_id: 1, staff_id: 3 },
    { id: 8, patient_name: "空き 十日", date: "2026-12-01", cancelled: false, store_id: 1 },
    { id: 9, patient_name: "空き 四十日", date: "2026-11-01", cancelled: false, store_id: 1 },
    { id: 10, patient_name: "茨木 取消", date: "2026-12-05", cancelled: true, store_id: 2 },
  ];
  const pay = [5, 7, 8, 9].map((i) => ({ id: i, booking_id: i, payment_date: bk.find((b) => b.id === i).date, total_amount: 500 }));
  const r = C.followCandidates({ payments: pay, bookings: bk, today: T, storeId: 1 });
  assert.deepEqual(plain(r.cancelled.map((x) => [x.name, x.cancelDate, x.cancelReason])), [["取消 次郎", "2026-12-05", "体調不良"]]);
  assert.deepEqual(plain(r.noVisit.map((x) => [x.name, x.days])), [["空き 二五日", 25]]);
});

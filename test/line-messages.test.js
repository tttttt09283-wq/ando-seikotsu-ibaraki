// 患者様へ送る LINE のカード（api/_line.mjs）の形を確かめる（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../api/_line.mjs";
import { followupMessage } from "../api/send-reminders.mjs";

// LINE の決まり：altText 400字まで、ボタンの文字 40字まで、URI は https / tel
function check(msg) {
  assert.equal(msg.type, "flex");
  assert.ok(msg.altText.length > 0 && msg.altText.length <= 400);
  const buttons = msg.contents.footer.contents;
  assert.ok(buttons.length >= 2);
  for (const b of buttons) {
    assert.equal(b.type, "button");
    assert.ok(b.action.label.length <= 40, b.action.label);
    assert.match(b.action.uri, /^(https:\/\/|tel:\d+$)/);
  }
  return JSON.stringify(msg);
}

test("日付の表示", () => {
  assert.equal(L.fmtDate("2026-12-03"), "12月3日(木)");
  assert.equal(L.fmtDate("12月3日"), "12月3日");
});

test("予約確認：日時・院・変更キャンセルのボタン", () => {
  const s = check(L.bookingCard({ patientName: "山田 花子", date: "2026-12-03", time: "10:00", menu: "手技療法", storeId: 2 }));
  assert.ok(s.includes("12月3日(木) 10:00") && s.includes("茨木院") && s.includes("tel:0726659985"));
  assert.ok(s.includes(L.MYPAGE_URL));
  assert.ok(s.includes("ご予約を承りました"));
  assert.ok(check(L.bookingCard({ date: "2026-12-03", time: "10:00", kind: "change" })).includes("変更しました"));
});

test("前日のお知らせ：院が分からなければ香里園", () => {
  const s = check(L.reminderCard({ patientName: "山田 花子", date: "2026-12-03", time: "10:00" }));
  assert.ok(s.includes("香里園駅前院") && s.includes("予約の変更・キャンセル"));
  assert.ok(!s.includes("当院までご連絡ください"));
});

test("来院後のフォロー：種類ごとのカード", () => {
  assert.ok(check(followupMessage({ kind: "after_visit", store_id: 1 })).includes("次の予約をとる"));
  assert.ok(check(followupMessage({ kind: "pass_low", store_id: 1, payload: { passType: "回数券10回", remaining: 2 } })).includes("あと2回"));
  assert.ok(check(followupMessage({ kind: "pass_expiry", store_id: 1, payload: { passType: "フリーパス 1ヶ月", expiry: "2026-12-07" } })).includes("12月7日(月)"));
  assert.equal(followupMessage({ kind: "x" }), null);
});

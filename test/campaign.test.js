// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../campaign-logic.js", import.meta.url), "utf8"), ctx);
const L = ctx.CampaignLogic;
const X = L.CAMPAIGNS.xmas2026;
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test("院：7院がこの順で、コード・頭文字が重ならない", () => {
  assert.deepEqual([...L.CLINICS.map((c) => c.name)], ["枚方本院", "田口山分院", "交野院", "茨木院", "津田院", "大和田院", "香里園院"]);
  assert.equal(new Set(L.CLINICS.map((c) => c.code)).size, 7);
  assert.equal(new Set(L.CLINICS.map((c) => c.codeHead)).size, 7);
  for (const c of L.CLINICS) assert.match(c.code, /^[a-z0-9_-]{2,30}$/);
});

test("特典：6種、キーが重ならない", () => {
  assert.equal(X.gifts.length, 6);
  assert.equal(new Set(X.gifts.map((g) => g.key)).size, 6);
  assert.deepEqual([...X.gifts.map((g) => g.name)], ["施術時間 10分延長", "自費メニュー 10%オフ", "EMS 無料", "美容メニュー 無料", "骨格矯正 1回お試し", "ストレッチ 1回お試し"]);
});

test("3つの候補：重ならず、いつも3つ", () => {
  for (let i = 0; i < 2000; i++) {
    const o = L.drawOffers(X.gifts, 3);
    assert.equal(o.length, 3);
    assert.equal(new Set(o).size, 3);
    for (const k of o) assert.ok(L.giftOf("xmas2026", k));
  }
  // 乱数が端（0 と 0.9999）でも範囲外にならない
  assert.equal(new Set(L.drawOffers(X.gifts, 3, seq(0))).size, 3);
  assert.equal(new Set(L.drawOffers(X.gifts, 3, seq(0.99999))).size, 3);
});

test("3つの候補：重みの小さい特典（美容）は出にくい", () => {
  const n = {}; for (let i = 0; i < 20000; i++) for (const k of L.drawOffers(X.gifts, 3)) n[k] = (n[k] || 0) + 1;
  assert.ok(n.beauty < n.ems, `${n.beauty} < ${n.ems}`);
  assert.ok(n.beauty > 0);
});

test("確認コード：院の頭文字＋形式がデータベースの決まりに合う", () => {
  const c = L.makeCode("HR");
  assert.match(c, /^HR[A-Z0-9]{2}-[A-Z0-9]{4}$/);
  assert.match(c, /^[A-Z0-9-]{6,16}$/);
});

test("LINE：ベーシックIDがあるときだけ文章入りのURL、無いときは null", () => {
  const c = { name: "茨木院", lineBasicId: "" };
  const msg = L.lineMessage(c, { name: "EMS 無料" }, "IBAB-CDEF");
  assert.match(msg, /茨木院さん/); assert.match(msg, /「EMS 無料」/); assert.match(msg, /IBAB-CDEF/);
  assert.equal(L.lineSendUrl(c, msg), null);
  const u = L.lineSendUrl({ ...c, lineBasicId: "123abcd" }, msg);
  assert.ok(u.startsWith("https://line.me/R/oaMessage/%40123abcd/?"));
  assert.equal(decodeURIComponent(u.split("/?")[1]), msg);
});

test("実施する院：クリスマス・お正月とも香里園院のみ", () => {
  for (const id of ["xmas2026", "newyear2027"]) {
    assert.deepEqual([...L.campaignClinics(id).map((c) => c.code)], ["kourien"]);
    // 院の指定なし・ほかの院のURLでも香里園院になる
    assert.equal(L.clinicForPage(id, "").code, "kourien");
    assert.equal(L.clinicForPage(id, "hirakata").code, "kourien");
    assert.equal(L.clinicForPage(id, "kourien").code, "kourien");
  }
  // clinics を持たない企画は全院（院を選ぶ画面）
  assert.equal(L.campaignClinics("nope").length, 7);
});

test("集計：実施院（香里園院）だけを数える、特典ごと・日ごと、分母ゼロは null", () => {
  const rows = [
    { clinic: "kourien", offered: ["ems", "off10", "ext10"], chosen: "ems", line_at: "x", redeemed_at: "x", created_at: "2026-12-14T01:00:00Z" },
    { clinic: "kourien", offered: ["ems", "beauty", "ext10"], chosen: null, created_at: "2026-12-14T02:00:00Z" },
    { clinic: "kourien", offered: ["ems", "stretch", "skeletal"], chosen: "stretch", line_at: "x", booking_at: "x", created_at: "2026-12-15T02:00:00Z" },
    // ほかの院の記録（試しに開いたもの）は数えない
    { clinic: "hirakata", offered: ["ems", "off10", "ext10"], chosen: "ems", line_at: "x", created_at: "2026-12-14T01:00:00Z" },
  ];
  const s = L.summarize(rows, "xmas2026");
  assert.deepEqual({ ...s.total }, { opened: 3, chosen: 2, line: 2, booking: 1, redeemed: 1, chooseRate: 2 / 3, lineRate: 1, redeemRate: 0.5 });
  assert.deepEqual([...s.clinics.map((c) => c.code)], ["kourien"]);
  const ems = s.gifts.find((g) => g.key === "ems");
  assert.equal(ems.offered, 3); assert.equal(ems.chosen, 1); assert.equal(ems.pickRate, 1 / 3);
  assert.equal(s.gifts.find((g) => g.key === "stretch").pickRate, 1);
  assert.equal(s.gifts[0].key, "stretch"); // 選ばれた割合の高い順
  assert.equal(s.gifts.find((g) => g.key === "beauty").pickRate, 0);
  assert.equal(s.gifts.find((g) => g.key === "pct"), undefined);
  assert.equal(s.gifts.find((g) => g.key === "skeletal").chosen, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(s.days.map((d) => [d.date, d.count]))), [["2026-12-14", 2], ["2026-12-15", 1]]);
  for (const k of ["opened", "chosen", "line", "booking", "redeemed"]) assert.equal(s.clinics.reduce((a, c) => a + c[k], 0), s.total[k]);
});

test("集計：院が1つも記録が無くても0件の行が出る", () => {
  const s = L.summarize([], "newyear2027");
  assert.equal(s.clinics.length, 1); assert.equal(s.clinics[0].opened, 0); assert.equal(s.clinics[0].redeemRate, null);
});

test("集計：記録が無くても壊れない", () => {
  const s = L.summarize([], "xmas2026");
  assert.equal(s.total.opened, 0); assert.equal(s.total.chooseRate, null);
  assert.equal(s.gifts.every((g) => g.pickRate === null), true);
});

test("お正月の運だめし：特典6種、LINEの文章に企画名が入る", () => {
  const N = L.CAMPAIGNS.newyear2027;
  assert.equal(N.gifts.length, 6);
  assert.equal(new Set(N.gifts.map((g) => g.key)).size, 6);
  const msg = L.lineMessage(L.clinicByCode("katano"), L.giftOf("newyear2027", "ems"), "KTAB-CDEF", N.label);
  assert.match(msg, /交野院さん/); assert.match(msg, /お正月の運だめしで「EMS 無料」/);
  // 企画名を渡さないときはクリスマス（既存の呼び方）
  assert.match(L.lineMessage(L.clinicByCode("katano"), { name: "x" }, "KTAB-CDEF"), /クリスマスプレゼントで/);
  // 運だめしの運勢ごとの特典キーは、すべて newyear2027 にある（omikuji.html の設定と合わせる）
  const html = readFileSync(new URL("../omikuji.html", import.meta.url), "utf8");
  for (const m of html.matchAll(/benefits: \[([^\]]+)\]/g)) for (const k of m[1].match(/'([a-z0-9_]+)'/g).map((x) => x.slice(1, -1))) assert.ok(L.giftOf("newyear2027", k), k);
});

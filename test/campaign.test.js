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

test("特典：キーが重ならない。共通6種＋香里園院だけの4種", () => {
  assert.equal(new Set(X.gifts.map((g) => g.key)).size, X.gifts.length);
  const common = X.gifts.filter((g) => !g.only);
  assert.deepEqual([...common.map((g) => g.name)], ["施術時間 10分延長", "自費メニュー 10%オフ", "EMS 無料", "美容メニュー 無料", "骨格矯正 1回お試し", "ストレッチ 1回お試し"]);
  for (const k of ["biyoshin", "ems1", "massage10", "scapula"]) assert.deepEqual([...L.giftOf("xmas2026", k).only], ["kourien"]);
});

test("香里園院：美容鍼 or 美容灸とEMSは必ず、3つ目は整体系（骨格矯正・延長マッサージ・肩甲骨はがし）から1つ", () => {
  const third = {};
  for (let i = 0; i < 6000; i++) {
    const o = L.drawOffersFor("xmas2026", "kourien");
    assert.equal(o.length, 3);
    assert.equal(o[0], "biyoshin"); assert.equal(o[1], "ems1");
    assert.ok(["skeletal", "massage10", "scapula"].includes(o[2]), o[2]);
    third[o[2]] = (third[o[2]] || 0) + 1;
  }
  for (const k of ["skeletal", "massage10", "scapula"]) assert.ok(third[k] > 1700 && third[k] < 2300, `${k} ${third[k]}`); // ほぼ同じ確率
  // 乱数が端でも範囲外にならない
  assert.equal(L.drawOffersFor("xmas2026", "kourien", seq(0))[2], "skeletal");
  assert.equal(L.drawOffersFor("xmas2026", "kourien", seq(0.99999))[2], "scapula");
});

test("ほかの院：今までどおり共通6種から重ならず3つ（香里園院だけの特典は出ない）", () => {
  for (const clinic of ["hirakata", "ibaraki", "tsuda"]) for (let i = 0; i < 1500; i++) {
    const o = L.drawOffersFor("xmas2026", clinic);
    assert.equal(o.length, 3); assert.equal(new Set(o).size, 3);
    for (const k of o) assert.ok(!L.giftOf("xmas2026", k).only, k);
  }
  for (const r of [0, 0.99999]) { const o = L.drawOffersFor("xmas2026", "hirakata", seq(r)); assert.equal(new Set(o).size, 3); for (const k of o) assert.ok(!L.giftOf("xmas2026", k).only, k); }
});

test("ほかの院：重みの小さい特典（美容）は出にくい", () => {
  const n = {}; for (let i = 0; i < 20000; i++) for (const k of L.drawOffersFor("xmas2026", "ibaraki")) n[k] = (n[k] || 0) + 1;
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
  assert.doesNotMatch(msg, /あんど整骨院|さん、こんにちは/); assert.match(msg, /^クリスマスプレゼントで「EMS 無料」が当たりました！/); assert.match(msg, /「EMS 無料」/); assert.match(msg, /IBAB-CDEF/);
  assert.equal(L.lineSendUrl(c, msg), null);
  const u = L.lineSendUrl({ ...c, lineBasicId: "123abcd" }, msg);
  assert.ok(u.startsWith("https://line.me/R/oaMessage/%40123abcd/?"));
  assert.equal(decodeURIComponent(u.split("/?")[1]), msg);
});

test("集計：院ごと・特典ごと・日ごと、分母ゼロは null", () => {
  const rows = [
    { clinic: "hirakata", offered: ["ems", "off10", "ext10"], chosen: "ems", line_at: "x", redeemed_at: "x", created_at: "2026-12-14T01:00:00Z" },
    { clinic: "hirakata", offered: ["ems", "beauty", "ext10"], chosen: null, created_at: "2026-12-14T02:00:00Z" },
    { clinic: "ibaraki", offered: ["ems", "stretch", "skeletal"], chosen: "stretch", line_at: "x", booking_at: "x", created_at: "2026-12-15T02:00:00Z" },
  ];
  const s = L.summarize(rows, "xmas2026");
  assert.deepEqual({ ...s.total }, { visited: null, opened: 3, chosen: 2, line: 2, booking: 1, booked: null, redeemed: 1, shared: 0, fromShare: 0, bonus: 0, bonusRedeemed: 0, openRate: null, chooseRate: 2 / 3, lineRate: 1, redeemRate: 0.5 });
  const hr = s.clinics.find((c) => c.code === "hirakata");
  assert.equal(hr.opened, 2); assert.equal(hr.chosen, 1); assert.equal(hr.redeemRate, 1);
  const tsuda = s.clinics.find((c) => c.code === "tsuda");
  assert.equal(tsuda.opened, 0); assert.equal(tsuda.redeemRate, null); // 参加ゼロは「—」
  assert.equal(s.clinics.length, 7);
  const ems = s.gifts.find((g) => g.key === "ems");
  assert.equal(ems.offered, 3); assert.equal(ems.chosen, 1); assert.equal(ems.pickRate, 1 / 3);
  assert.equal(s.gifts.find((g) => g.key === "stretch").pickRate, 1);
  assert.equal(s.gifts[0].key, "stretch"); // 選ばれた割合の高い順
  assert.deepEqual(JSON.parse(JSON.stringify(s.days.map((d) => [d.date, d.count]))), [["2026-12-14", 2], ["2026-12-15", 1]]);
  // 院ごとの合計＝全体
  for (const k of ["opened", "chosen", "line", "booking", "redeemed"]) assert.equal(s.clinics.reduce((a, c) => a + c[k], 0), s.total[k]);
});

test("集計：記録が無くても壊れない", () => {
  const s = L.summarize([], "xmas2026");
  assert.equal(s.total.opened, 0); assert.equal(s.total.chooseRate, null);
  assert.equal(s.gifts.every((g) => g.pickRate === null), true);
});

test("お正月の運だめし：特典6種、LINEの文章に企画名が入る", () => {
  const N = L.CAMPAIGNS.newyear2027;
  assert.equal(N.gifts.length, 7);
  assert.equal(new Set(N.gifts.map((g) => g.key)).size, 7);
  // 超大吉の特典はフリーパス3ヶ月無料だけ
  assert.equal(N.gifts.filter((g) => g.super).map((g) => g.name).join("/"), "フリーパス 3ヶ月無料");
  // おトク額の表示
  assert.equal(JSON.stringify(L.priceOf(L.giftOf("newyear2027", "ems"))), JSON.stringify({ normal: "通常3,600円", now: "0円", save: "3,600円分おトク", saveYen: 3600 }));
  assert.equal(L.priceOf(L.giftOf("newyear2027", "half")).now, "1,800円");
  assert.equal(L.priceOf(L.giftOf("newyear2027", "half")).save, "1,800円分おトク");
  assert.equal(L.priceOf(L.giftOf("newyear2027", "freepass3")).save, "38,000円分おトク");
  assert.equal(L.priceOf({ name: "値段なし" }), null);
  assert.equal(L.maxSaveOf("newyear2027"), 3600);
  assert.equal(L.maxSaveOf("newyear2027", true), 38000);
  const msg = L.lineMessage(L.clinicByCode("katano"), L.giftOf("newyear2027", "ems"), "KTAB-CDEF", N.label);
  assert.doesNotMatch(msg, /交野院さん/); assert.match(msg, /お正月の運だめしで「EMS 無料」/);
  // 企画名を渡さないときはクリスマス（既存の呼び方）
  assert.match(L.lineMessage(L.clinicByCode("katano"), { name: "x" }, "KTAB-CDEF"), /クリスマスプレゼントで/);
  // 運だめしの運勢ごとの特典キーは、すべて newyear2027 にある（omikuji.html の設定と合わせる）
  const html = readFileSync(new URL("../omikuji.html", import.meta.url), "utf8");
  for (const m of html.matchAll(/benefits: \[([^\]]+)\]/g)) for (const k of m[1].match(/'([a-z0-9_]+)'/g).map((x) => x.slice(1, -1))) assert.ok(L.giftOf("newyear2027", k), k);
});

test("お友達に教える：文章に院名が入り、特典の中身は書かない。LINE共有URLは文章をそのまま入れる", () => {
  const kr = L.clinicByCode("kourien");
  const msg = L.shareMessage(kr, "xmas2026");
  assert.match(msg, /あんど整骨院 香里園院でクリスマスプレゼントをやってるよ/);
  for (const g of L.CAMPAIGNS.xmas2026.gifts) assert.ok(!msg.includes(g.name), g.name);
  assert.match(L.shareMessage(kr, "newyear2027"), /お正月の運だめし/);
  assert.equal(L.lineShareUrl("あ b\nc"), "https://line.me/R/share?text=" + encodeURIComponent("あ b\nc"));
});

test("どこから来たか：?via= は英数字・-・_ の20文字までだけ受け取る", () => {
  assert.equal(L.viaOf("?via=share"), "share");
  assert.equal(L.viaOf("?clinic=kourien&via=Threads"), "threads");
  assert.equal(L.viaOf(""), null);
  assert.equal(L.viaOf("?via=<script>"), null);
  assert.equal(L.viaOf("?via=" + "a".repeat(21)), null);
  assert.equal(L.viaLabel("share"), "お友達からの共有");
  assert.equal(L.viaLabel("tiktok"), "tiktok");
});

test("集計：友達に教えた・友達から来た・来た経路を数える", () => {
  const rows = [
    { clinic: "kourien", offered: ["biyoshin", "ems1", "skeletal"], chosen: "ems1", created_at: "2026-12-15T01:00:00Z", shared_at: "2026-12-15T01:05:00Z", via: null },
    { clinic: "kourien", offered: ["biyoshin", "ems1", "scapula"], chosen: null, created_at: "2026-12-15T02:00:00Z", via: "share" },
    { clinic: "hirakata", offered: ["ext10", "off10", "ems"], chosen: "ext10", created_at: "2026-12-16T02:00:00Z", via: "threads" },
    { clinic: "kourien", offered: ["biyoshin", "ems1", "massage10"], chosen: null, created_at: "2026-12-16T03:00:00Z", via: "share" },
  ];
  const s = L.summarize(rows, "xmas2026");
  assert.equal(s.total.shared, 1);
  assert.equal(s.total.fromShare, 2);
  const kr = s.clinics.find((c) => c.code === "kourien");
  assert.equal(kr.shared, 1);
  assert.equal(kr.fromShare, 2);
  assert.equal(JSON.stringify(s.vias.map((v) => [v.via, v.count])), JSON.stringify([["share", 2], ["direct", 1], ["threads", 1]]));
  assert.equal(s.total.opened, 4);
});

test("紹介元コード：?ref= は確認コードの形だけ受け取る", () => {
  assert.equal(L.refOf("?via=share&ref=KRT5-AA3X"), "KRT5-AA3X");
  assert.equal(L.refOf("?ref=krt5-aa3x"), "KRT5-AA3X");
  assert.equal(L.refOf("?ref=KRT5-AA3XZ"), null);
  assert.equal(L.refOf("?ref=<x>"), null);
  assert.equal(L.refOf(""), null);
});

test("集計：ページを開いた数・経路ごとの流れ・紹介ランキング", () => {
  const rows = [
    { code: "KRAA-AAAA", clinic: "kourien", offered: ["biyoshin", "ems1", "skeletal"], chosen: "ems1", created_at: "2026-12-15T01:00:00Z", shared_at: "2026-12-15T01:05:00Z", redeemed_at: "2026-12-20T01:00:00Z", via: "threads" },
    { code: "KRBB-BBBB", clinic: "kourien", offered: ["biyoshin", "ems1", "scapula"], chosen: "biyoshin", created_at: "2026-12-15T02:00:00Z", via: "share", ref_code: "KRAA-AAAA", redeemed_at: "2026-12-21T01:00:00Z" },
    { code: "KRCC-CCCC", clinic: "kourien", offered: ["biyoshin", "ems1", "massage10"], chosen: null, created_at: "2026-12-16T03:00:00Z", via: "share", ref_code: "KRAA-AAAA" },
    { code: "HRDD-DDDD", clinic: "hirakata", offered: ["ext10", "off10", "ems"], chosen: "ext10", created_at: "2026-12-16T02:00:00Z", via: "share", ref_code: "ZZZZ-ZZZZ" },
  ];
  const visits = [
    { clinic: "kourien", via: "threads" }, { clinic: "kourien", via: "threads" }, { clinic: "kourien", via: "threads" },
    { clinic: "kourien", via: "share" }, { clinic: "kourien", via: "share" }, { clinic: "hirakata", via: "share" }, { clinic: "hirakata", via: null },
  ];
  const s = L.summarize(rows, "xmas2026", visits);
  assert.equal(s.total.visited, 7);
  assert.equal(s.total.openRate, 4 / 7);
  const kr = s.clinics.find((c) => c.code === "kourien");
  assert.equal(kr.visited, 5); assert.equal(kr.opened, 3); assert.equal(kr.openRate, 3 / 5);
  assert.equal(s.clinics.find((c) => c.code === "katano").openRate, null); // 開いた人0 → 算出不可
  const th = s.vias.find((v) => v.via === "threads");
  assert.equal(th.visited, 3); assert.equal(th.opened, 1); assert.equal(th.redeemed, 1);
  const sh = s.vias.find((v) => v.via === "share");
  assert.equal(sh.visited, 3); assert.equal(sh.opened, 3); assert.equal(sh.chosen, 2); assert.equal(sh.redeemed, 1);
  assert.equal(s.vias.find((v) => v.via === "direct").visited, 1);
  assert.equal(s.referrers[0].code, "KRAA-AAAA");
  assert.equal(s.referrers[0].friends, 2); assert.equal(s.referrers[0].chosen, 1); assert.equal(s.referrers[0].redeemed, 1);
  assert.equal(s.referrers[0].clinic, "香里園院"); assert.equal(s.referrers[0].gift, "EMS 1回無料"); assert.equal(s.referrers[0].referrerRedeemed, true);
  assert.equal(s.referrers[1].clinic, null); // 紹介元が見つからないコードも数える
});

test("CSV：見出し＋1人1行、Excel用BOM、カンマ・式になる文字を守る", () => {
  const csv = L.csvOf([
    { code: "KRAA-AAAA", clinic: "kourien", offered: ["biyoshin", "ems1"], chosen: "ems1", created_at: "2026-12-15T01:00:00.123Z", via: "threads", line_at: "2026-12-15T01:02:00Z" },
    { code: "=1+1", clinic: "kourien", offered: [], chosen: null, created_at: "2026-12-15T02:00:00Z", via: "share", ref_code: "KRAA-AAAA" },
  ], "xmas2026");
  assert.ok(csv.startsWith("﻿参加日時,院,来た経路,紹介元コード,確認コード,"));
  const lines = csv.slice(1).trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[1], "2026-12-15 01:00:00,香里園院,Threads,,KRAA-AAAA,美容鍼 or 美容灸 1回無料 / EMS 1回無料,EMS 1回無料,,,2026-12-15 01:02:00,,,,");
  assert.match(lines[2], /,'=1\+1,/);
  assert.match(lines[2], /お友達からの共有,KRAA-AAAA,/);
});

test("SNSシェアで2つ目：香里園院のクリスマスだけ。2つ目は1つ目以外の候補から。LINE文に2つとも入る", () => {
  assert.equal(L.bonusEligible("xmas2026", "kourien"), true);
  for (const c of L.CLINICS) if (c.code !== "kourien") assert.equal(L.bonusEligible("xmas2026", c.code), false, c.code);
  assert.equal(L.bonusEligible("newyear2027", "kourien"), false);
  assert.equal(JSON.stringify(L.bonusOptions(["biyoshin", "ems1", "skeletal"], "ems1")), JSON.stringify(["biyoshin", "skeletal"]));
  const kr = L.clinicByCode("kourien");
  const m = L.lineMessage(kr, { name: "EMS 1回無料" }, "KRAA-AAAA", undefined, { name: "骨格矯正 1回お試し" });
  assert.match(m, /「EMS 1回無料」と「骨格矯正 1回お試し」が当たりました/);
  assert.match(L.lineMessage(kr, { name: "EMS 1回無料" }, "KRAA-AAAA"), /で「EMS 1回無料」が当たりました/);
  assert.equal(L.threadsPostUrl("a #PR"), "https://www.threads.net/intent/post?text=a%20%23PR");
  const s = L.summarize([{ clinic: "kourien", offered: ["biyoshin", "ems1", "skeletal"], chosen: "ems1", bonus_chosen: "skeletal", created_at: "2026-12-15" }], "xmas2026");
  assert.equal(s.total.bonus, 1);
  assert.equal(s.gifts.find((g) => g.key === "skeletal").bonus, 1);
  assert.equal(s.gifts.find((g) => g.key === "skeletal").chosen, 0); // 「選ばれた割合」は1つ目だけで数える
});

test("受付：特典が2つあるコードは特典ごとに使用済みにできる（2つとも次回以降に使える）", () => {
  const base = { clinic: "kourien", campaign: "xmas2026", chosen: "ems1", bonus: "skeletal" };
  const choose = L.redeemView({ ...base, ok: false, reason: "choose" });
  assert.equal(choose.choose, true);
  assert.match(choose.text, /特典が2つ/);
  assert.equal(JSON.stringify(choose.actions.map((a) => [a.which, a.undo])), JSON.stringify([["main", false], ["bonus", false]]));
  assert.match(choose.actions[1].label, /骨格矯正/);
  const done = L.redeemView({ ...base, ok: true, which: "bonus", undo: false, bonus_redeemed_at: "2026-12-20T01:00:00Z" });
  assert.match(done.text, /使用済みにしました：香里園院・骨格矯正 1回お試し（もう1つ「EMS 1回無料」はまだ使えます）/);
  assert.equal(JSON.stringify(done.actions.map((a) => [a.which, a.undo])), JSON.stringify([["main", false], ["bonus", true]]));
  const both = L.redeemView({ ...base, ok: false, reason: "already", which: "main", redeemed_at: "2026-12-21T01:00:00Z", bonus_redeemed_at: "2026-12-20T01:00:00Z" });
  assert.match(both.text, /すでに使用済みです（香里園院・EMS 1回無料・2026-12-21）$/);
  assert.equal(JSON.stringify(both.actions.map((a) => [a.which, a.undo])), JSON.stringify([["main", true]]));
  // 1つだけのコードは今までどおり
  const one = L.redeemView({ clinic: "hirakata", campaign: "xmas2026", chosen: "ext10", ok: true, which: "main", undo: false, redeemed_at: "x" });
  assert.equal(one.text, "✅ 使用済みにしました：枚方本院・施術時間 10分延長");
  assert.equal(L.redeemView({ ok: false, reason: "not_found" }).actions.length, 0);
  // 集計：2つ目を来院で使った数
  const s = L.summarize([{ clinic: "kourien", offered: ["biyoshin", "ems1", "skeletal"], chosen: "ems1", bonus_chosen: "skeletal", bonus_redeemed_at: "x", created_at: "2026-12-15" }], "xmas2026");
  assert.equal(s.total.bonusRedeemed, 1);
  assert.equal(s.total.redeemed, 0);
  assert.equal(s.gifts.find((g) => g.key === "skeletal").bonusRedeemed, 1);
});

test("特典で予約：香里園院は予約ページに特典を渡し、足す時間は 美容鍼・灸30／EMS20／整体系10", () => {
  const kr = L.clinicByCode("kourien");
  assert.equal(L.giftExtra("xmas2026", "biyoshin"), 30);
  assert.equal(L.giftExtra("xmas2026", "ems1"), 20);
  for (const k of ["skeletal", "massage10", "scapula"]) assert.equal(L.giftExtra("xmas2026", k), 10, k);
  const url = L.bookingLink(kr, "xmas2026", "KRAA-BBBB", ["ems1", "skeletal", "nope"]);
  assert.equal(url, "/booking.html?src=campaign&cp=xmas2026&cc=KRAA-BBBB&g=ems1,skeletal");
  assert.equal(L.bookingLink(L.clinicByCode("ibaraki"), "xmas2026", "IBAA-BBBB", ["ems"]), "/booking-ibaraki.html"); // 茨木院は今までどおり
  assert.equal(L.bookingLink(L.clinicByCode("hirakata"), "xmas2026", "HRAA-BBBB", ["ems"]), null);
  const ref = L.bookingRefOf(url.slice(url.indexOf("?")));
  assert.equal(ref.code, "KRAA-BBBB");
  assert.equal(JSON.stringify(ref.gifts.map((g) => [g.key, g.extra])), JSON.stringify([["ems1", 20], ["skeletal", 10]]));
  assert.equal(L.extraFor(ref), 30);
  assert.equal(L.extraFor(ref, ["skeletal"]), 10);
  assert.equal(L.bookingNote(ref), "🎁 クリスマスプレゼント（KRAA-BBBB）：EMS 1回無料＋骨格矯正 1回お試し（＋30分）");
  assert.equal(L.bookingNote(ref, []), null);
  assert.equal(L.bookingRefOf("?src=campaign&cp=xmas2026&cc=bad&g=ems1"), null);
  assert.equal(L.bookingRefOf("?src=campaign&cp=nope&cc=KRAA-BBBB&g=ems1"), null);
  assert.equal(L.bookingRefOf("?src=campaign&cp=xmas2026&cc=KRAA-BBBB&g=x,y"), null);
  assert.equal(L.bookingRefOf("?src=survey"), null);
  assert.equal(L.bookingRefOf("?src=campaign&cp=xmas2026&cc=KRAA-BBBB&g=ems1,ems1,skeletal,biyoshin").gifts.length, 2); // 2つまで・重なりなし
});

test("SNSごとの予約：Instagram・Threads から来た人は予約にも経路が残り、実際に予約できた数を経路ごとに数える", () => {
  const kr = L.clinicByCode("kourien");
  const url = L.bookingLink(kr, "xmas2026", "KRAA-BBBB", ["ems1"], "instagram");
  assert.equal(url, "/booking.html?src=campaign&cp=xmas2026&cc=KRAA-BBBB&g=ems1&via=instagram");
  assert.ok(!L.bookingLink(kr, "xmas2026", "KRAA-BBBB", ["ems1"], "direct").includes("via="));
  assert.ok(!L.bookingLink(kr, "xmas2026", "KRAA-BBBB", ["ems1"], "bad value!").includes("via="));
  const ref = L.bookingRefOf(url.slice(url.indexOf("?")));
  assert.equal(ref.via, "instagram");
  assert.equal(L.bookingNote(ref), "🎁 クリスマスプレゼント（KRAA-BBBB・Instagramから）：EMS 1回無料（＋20分）");
  assert.equal(L.howKnowOf(ref), "Instagram");
  assert.equal(L.howKnowOf(L.bookingRefOf("?src=campaign&cp=xmas2026&cc=KRAA-BBBB&g=ems1&via=threads")), "Threads");
  assert.equal(L.howKnowOf(L.bookingRefOf("?src=campaign&cp=xmas2026&cc=KRAA-BBBB&g=ems1&via=line")), "");
  assert.equal(L.bookingRefOf("?src=campaign&cp=xmas2026&cc=KRAA-BBBB&g=ems1").via, null);
  // 予約の一覧から確認コード（キャンセル・練習は除く）
  const codes = L.bookedCodesOf([
    { campaign_note: "🎁 クリスマスプレゼント（KRAA-BBBB・Instagramから）：EMS 1回無料（＋20分）" },
    { campaign_note: "🎁 クリスマスプレゼント（KRCC-DDDD）：EMS 1回無料（＋20分）" },
    { campaign_note: "🎁 クリスマスプレゼント（KREE-FFFF）：x", cancelled: true },
    { campaign_note: "🎁 クリスマスプレゼント（KRGG-HHHH）：x", is_training: true },
    { campaign_note: null }, null]);
  assert.equal(JSON.stringify(codes), JSON.stringify(["KRAA-BBBB", "KRCC-DDDD"]));
  const rows = [
    { code: "KRAA-BBBB", clinic: "kourien", via: "instagram", chosen: "ems1", booking_at: "x" },
    { code: "KRCC-DDDD", clinic: "kourien", via: "threads", chosen: "ems1", booking_at: "x" },
    { code: "KRXX-YYYY", clinic: "kourien", via: "threads", chosen: "ems1", booking_at: "x" }];
  const s = L.summarize(rows, "xmas2026", null, codes);
  const v = Object.fromEntries(s.vias.map((x) => [x.via, x]));
  assert.equal(v.instagram.booked, 1); assert.equal(v.threads.booked, 1); assert.equal(v.threads.booking, 2);
  assert.equal(s.total.booked, 2);
  assert.equal(L.summarize(rows, "xmas2026", null).total.booked, null); // 予約を渡さないときは「—」
});

test("使用済み：患者様の画面に、来院で使った特典と日付（日本時間）を出す", () => {
  assert.equal(L.usedOf(null), null);
  assert.equal(L.usedOf({ ok: false }), null);
  const none = L.usedOf({ ok: true, chosen: "ems", redeemed_at: null });
  assert.equal(none.any, false); assert.equal(none.all, false); assert.equal(none.main, null);
  const one = L.usedOf({ ok: true, chosen: "ems", redeemed_at: "2026-12-27T16:30:00Z" }); // 日本時間 12/28 1:30
  assert.equal(one.main, "12月28日"); assert.equal(one.all, true);
  const half = L.usedOf({ ok: true, chosen: "ems1", bonus: "skeletal", redeemed_at: "2026-12-28T03:00:00Z", bonus_redeemed_at: null });
  assert.equal(half.main, "12月28日"); assert.equal(half.bonus, null); assert.equal(half.any, true); assert.equal(half.all, false);
  const bonusOnly = L.usedOf({ ok: true, chosen: "ems1", bonus: "skeletal", redeemed_at: null, bonus_redeemed_at: "2027-01-05T03:00:00Z" });
  assert.equal(bonusOnly.bonus, "1月5日"); assert.equal(bonusOnly.all, false);
  assert.equal(L.usedOf({ ok: true, chosen: "ems1", bonus: "skeletal", redeemed_at: "2026-12-28T03:00:00Z", bonus_redeemed_at: "2027-01-05T03:00:00Z" }).all, true);
});

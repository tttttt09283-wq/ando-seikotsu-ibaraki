// スマートフォン表示テスト（事前アンケート survey.html）
// 実行：node test/e2e/survey-mobile.mjs [スクリーンショットの保存先]
// ・Playwright（Chromium）でスマホの画面サイズを再現し、タップで最後まで答えて結果画面を確かめる
// ・Supabase と /api/freepass-explain は通信をまねる（本番のデータには触れない）
// ・npm test（node --test test/*.test.js）には含めない（ブラウザが必要なため）
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SHOTS = process.argv[2] || null;

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  try {
    const body = await readFile(join(ROOT, path === "/" ? "survey.html" : path));
    res.writeHead(200, { "Content-Type": { ".html": "text/html; charset=utf-8", ".js": "text/javascript" }[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const TOKEN = "a".repeat(64);
let submitted = [];
async function mock(page, { pricing = { m3: 38000, m6: 72600, m12: null, perVisit: null, aiExplain: false }, saved = null } = {}) {
  await page.route("**/rest/v1/rpc/**", async (route) => {
    const name = route.request().url().split("/rpc/")[1];
    if (name === "public_freepass_config") return route.fulfill({ json: pricing });
    if (name === "public_submit_patient_survey") { submitted.push(route.request().postDataJSON()); return route.fulfill({ json: { code: "TEST23", token: TOKEN } }); }
    if (name === "public_patient_survey") return route.fulfill({ json: saved });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.route("**/api/freepass-explain", (route) =>
    route.fulfill({ json: { reason: "くり返しを防ぐため、フリーパス 6ヶ月をおすすめします。", explanation: "最初は集中して通い、その後は間隔をあけていきます。ご自身で選べます。" } }));
}

// 1画面1問・横にはみ出さない・ボタンが大きい
async function checkScreen(page, label) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => null)))); // 切り替えのアニメーションが終わってから測る
  const m = await page.evaluate(() => {
    const qs = document.querySelectorAll("#stage h1.q");
    const btns = [...document.querySelectorAll("#stage button.opt, #stage .pain button")].map((b) => b.getBoundingClientRect());
    return {
      questions: qs.length,
      scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
      minH: btns.length ? Math.min(...btns.map((r) => r.height)) : null,
      minW: btns.length ? Math.min(...btns.map((r) => r.width)) : null,
      overflowRight: btns.some((r) => r.right > window.innerWidth + 0.5 || r.left < -0.5),
      nextButtons: [...document.querySelectorAll("#stage button")].filter((b) => /^次へ$/.test(b.textContent.trim())).length,
    };
  });
  assert.equal(m.questions, 1, `${label}：質問は1画面に1つ`);
  assert.ok(m.scrollW <= m.innerW, `${label}：横にはみ出さない（${m.scrollW} > ${m.innerW}）`);
  if (m.minH != null) {
    assert.ok(m.minH >= 44 && m.minW >= 44, `${label}：ボタンが小さい（${m.minW}×${m.minH}）`);
    assert.ok(!m.overflowRight, `${label}：ボタンが画面の外`);
  }
  assert.equal(m.nextButtons, 0, `${label}：「次へ」ボタンは出さない`);
}
// お支払い方法のカード（フリーパスの名前・金額・比較表）が結果に出ていない
async function noPayment(page, label) {
  const t = await page.locator("#stage").textContent();
  assert.ok(!t.includes("おすすめのお支払い方法") && !t.includes("通い方を比べる") && !/¥\s?[0-9]/.test(t) && !/フリーパス \d+ヶ月/.test(t), `${label}：お支払い方法が出ている`);
}
async function tap(page, text) {
  await page.locator("#stage button", { hasText: text }).first().click();
  await page.waitForTimeout(260); // 選んだ表示→次の質問へ
}
async function title(page) { return (await page.locator("#stage h1.q").textContent()).trim(); }
async function bar(page) { return parseFloat(await page.locator("#bar").evaluate((e) => e.style.width)); }

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push(["✓", name]); } catch (e) { results.push(["✗", name, e.message]); }
}

const browser = await chromium.launch();
const DEVICES = [
  ["iPhone SE", devices["iPhone SE"]],
  ["iPhone 14", devices["iPhone 14"]],
  ["Pixel 7", devices["Pixel 7"]],
  ["幅320px", { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];

for (const [dname, dev] of DEVICES) {
  await scenario(`${dname}：腰・慢性・再発予防 → 6ヶ月（回答の修正で分岐が変わる）`, async () => {
    const ctx = await browser.newContext({ ...dev, locale: "ja-JP" });
    const page = await ctx.newPage();
    await mock(page);
    submitted = [];
    await page.goto(BASE + "/survey.html");
    await page.locator("#start").click();
    await checkScreen(page, "部位");
    assert.equal(await title(page), "いちばん気になるところは？");
    if (SHOTS && dname === "iPhone 14") await page.screenshot({ path: `${SHOTS}/1-question-region.png` });
    await tap(page, "腰");
    await checkScreen(page, "危険なサイン");
    await tap(page, "どれも当てはまらない");
    const b1 = await bar(page);
    await tap(page, "40〜50代");
    await checkScreen(page, "性別");
    await tap(page, "男性");
    // 痛み 0〜10
    await checkScreen(page, "痛み");
    assert.equal(await page.locator("#stage .pain button").count(), 11);
    if (SHOTS && dname === "iPhone 14") await page.screenshot({ path: `${SHOTS}/2-question-pain.png` });
    await page.locator("#stage .pain button", { hasText: /^6$/ }).click(); await page.waitForTimeout(260);
    assert.match(await title(page), /腰の、どんな症状/);
    // 戻る → 痛みの回答が選ばれたまま
    await page.locator("#back").click(); await page.waitForTimeout(100);
    assert.equal(await page.locator('#stage .pain button[aria-pressed="true"]').textContent(), "6");
    await page.locator("#stage .pain button", { hasText: /^6$/ }).click(); await page.waitForTimeout(260);
    // 脚のしびれ → 片側・両側の質問が出る
    await tap(page, "お尻〜脚にしびれ");
    assert.match(await title(page), /片側/);
    // 戻って症状を変える → しびれの質問はスキップ
    await page.locator("#back").click(); await page.waitForTimeout(100);
    await tap(page, "前かがみ・動き始め");
    // 部位別の見分けの質問（当てはまるものを全部）
    assert.match(await title(page), /当てはまるものを全部/);
    await checkScreen(page, "見分けの質問");
    if (SHOTS && dname === "iPhone 14") await page.screenshot({ path: `${SHOTS}/3a-question-detail.png` });
    await page.locator("#stage button.opt", { hasText: "長く座っていると痛い" }).click();
    await page.locator("#stage button.opt", { hasText: "朝起きたときにこわばる" }).click();
    await page.locator("#multigo").click(); await page.waitForTimeout(260);
    assert.match(await title(page), /いつから/);
    assert.ok((await bar(page)) > b1, "進捗が増える");
    await tap(page, "半年以上");
    await tap(page, "思い当たらない");
    await tap(page, "数ヶ月に1回");
    await tap(page, "家事・仕事が少しつらい");
    await tap(page, "くり返さない体に");
    if (SHOTS && dname === "iPhone 14") await page.screenshot({ path: `${SHOTS}/3-question-freq.png` });
    await tap(page, "週2回");
    // 通院への考え（6つから1つ）
    assert.equal(await title(page), "通院への考えを教えてください");
    assert.equal(await page.locator("#stage button.opt").count(), 6);
    await checkScreen(page, "通院への考え");
    if (SHOTS && dname === "iPhone 14") await page.screenshot({ path: `${SHOTS}/11-question-attitude.png` });
    await tap(page, "時間がかかってもいい状態");
    // 結果
    await page.locator("#stage h1.q", { hasText: "アンケートの結果" }).waitFor();
    await page.locator(".code", { hasText: "TEST23" }).waitFor();
    const heads = await page.locator("#stage .card h2").allTextContents();
    for (const h of ["整骨院で一度", "可能性のある症状", "当院のおすすめメニュー", "現在の痛みレベル", "身体の課題", "改善目標", "改善計画", "月別治療ロードマップ", "再評価の時期", "お答えいただいた内容", "ご予約"]) {
      assert.ok(heads.some((x) => x.includes(h)), `結果に「${h}」`);
    }
    assert.ok((await page.locator(".card", { hasText: "🩺 可能性のある症状" }).textContent()).includes("腰"));
    for (const ph of ["初期", "改善期", "安定期", "メンテナンス期"]) assert.ok(await page.locator(".ph .t", { hasText: ph }).count() > 0, ph);
    // 結果の順番：受診の目安 → 可能性のある症状（1・2・3）→ 当院のおすすめメニュー → 予約 → くわしい説明 → 最後に予約
    const order = await page.evaluate(() => [...document.querySelectorAll("#stage .card h2, #stage .sec, #stage .cta")].map((e) => e.classList.contains("cta") ? "予約" : e.textContent.trim()).filter((t, i, a) => a.indexOf(t) === i || t === "予約"));
    const idx = (t) => order.findIndex((x) => x.includes(t));
    assert.ok(idx("整骨院で一度") < idx("可能性のある症状") && idx("可能性のある症状") < idx("当院のおすすめメニュー") && idx("当院のおすすめメニュー") < order.indexOf("予約") && order.indexOf("予約") < idx("くわしい説明"), order.join(" > "));
    assert.ok(order[order.length - 1].includes("予約"), "いちばん最後は予約の案内：" + order.join(" > "));
    assert.equal(await page.locator("#stage .cta").count(), 2);
    // 可能性のある症状は1・2・3
    assert.deepEqual(await page.locator("#stage .cand .num").allTextContents(), ["1", "2", "3"]);
    // メインは手技療法か鍼灸治療、期間と週の回数
    const menu = await page.locator(".card", { hasText: "当院のおすすめメニュー" }).textContent();
    assert.ok(/(手技療法|鍼灸治療)をメインに/.test(menu), menu);
    assert.ok(menu.includes("メンテナンス期に") && menu.includes("SIXPAD") && menu.includes("＋SIXPAD"), "メンテナンス期にSIXPAD");
    assert.ok(menu.includes("必要な期間と通院の回数") && /約\d+ヶ月/.test(menu) && /週\d/.test(menu) && menu.includes("通院について"), menu);
    // お支払い方法のカード（プラン・金額・比較表）は出さない
    await noPayment(page, "結果");
    const href = await page.locator("#linebook").getAttribute("href");
    assert.ok(href.startsWith("https://liff.line.me/") && href.includes("sv=TEST23") && href.includes("src=survey"), href);
    const sw = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(sw[0] <= sw[1], `結果画面が横にはみ出さない ${sw}`);
    assert.equal(submitted.length, 1);
    assert.ok(!JSON.stringify(submitted[0]).includes("token"), "送る内容に鍵は含めない");
    if (SHOTS && dname === "iPhone 14") await page.screenshot({ path: `${SHOTS}/4-result-full.png`, fullPage: true });
    // 結果から「修正」：部位を膝に変える → 膝の質問だけ答えて結果へ戻る
    await page.locator('#stage .edit[data-q="region"]').click(); await page.waitForTimeout(100);
    await tap(page, "膝");
    assert.match(await title(page), /膝の、どんな症状/);
    await tap(page, "階段・立ち上がり");
    assert.match(await title(page), /膝で、当てはまるもの/);
    await tap(page, "どれも当てはまらない");
    assert.match(await title(page), /体重/);
    await tap(page, "問題なくかけられる");
    await page.locator("#stage h1.q", { hasText: "アンケートの結果" }).waitFor();
    assert.ok((await page.locator(".kv").textContent()).includes("膝"));
    await page.locator(".code", { hasText: "TEST23" }).waitFor();
    assert.equal(submitted.length, 2, "回答を変えたら保存し直す");
    await ctx.close();
  });
}

await scenario("iPhone 14：危険なサイン → 最後まで答えて、結果で救急をご案内（フリーパスを出さない）", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 14"], locale: "ja-JP" });
  const page = await ctx.newPage(); await mock(page);
  await page.goto(BASE + "/survey.html"); await page.locator("#start").click();
  await tap(page, "腰");
  await page.locator("#stage button.opt", { hasText: "尿や便" }).click(); await page.waitForTimeout(50);
  // 複数選択のときだけ「選んだ内容で次へ」
  await page.locator("#multigo").click(); await page.waitForTimeout(260);
  // 質問は止まらずに続き、救急の案内が上に出る
  assert.equal(await title(page), "年代を教えてください");
  assert.ok((await page.locator("#stage").textContent()).includes("119番"));
  for (const t of ["60代以上", "男性"]) await tap(page, t);
  await page.locator("#stage .pain button", { hasText: /^8$/ }).click(); await page.waitForTimeout(260);
  for (const t of ["お尻〜脚にしびれ", "両側", "いいえ"]) await tap(page, t);
  await page.locator("#stage button.opt", { hasText: "脚に力が入りにくい" }).click();
  await page.locator("#multigo").click(); await page.waitForTimeout(260);
  for (const t of ["1週間以内", "思い当たらない", "今回がはじめて", "眠れない", "まず痛みをとりたい", "週1回", "先生の指示に従う"]) await tap(page, t);
  await page.locator("#stage h1.q", { hasText: "アンケートの結果" }).waitFor();
  const tri = await page.locator("#stage .card").first().textContent();
  assert.ok(tri.includes("すぐに救急") && tri.includes("119"), tri);
  assert.equal(await page.locator(".rec").count(), 0);
  assert.equal(await page.locator("#linebook").count(), 0);
  assert.ok((await page.locator("#stage").textContent()).includes("可能性があります"));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-result-refer.png`, fullPage: true });
  await ctx.close();
});

await scenario("iPhone 14：交通事故 → 判定保留", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 14"], locale: "ja-JP" });
  const page = await ctx.newPage(); await mock(page);
  await page.goto(BASE + "/survey.html"); await page.locator("#start").click();
  for (const t of ["首・肩", "どれも当てはまらない", "20〜30代", "男性"]) await tap(page, t);
  await page.locator("#stage .pain button", { hasText: /^4$/ }).click(); await page.waitForTimeout(260);
  for (const t of ["首を動かす", "どれも当てはまらない", "2〜5時間", "1週間以内", "交通事故", "受診した", "仕事・家事に支障"]) await tap(page, t);
  await page.locator("#stage h1.q", { hasText: "アンケートの結果" }).waitFor();
  assert.ok((await page.locator("#stage").textContent()).includes("自賠責"));
  await noPayment(page, "交通事故");
  await ctx.close();
});

await scenario("iPhone SE：料金の設定がどうでも、お支払い方法とAIの説明文は出さない", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone SE"], locale: "ja-JP" });
  const page = await ctx.newPage(); await mock(page, { pricing: { m3: 38000, m6: 72600, m12: 132000, perVisit: 3600, perVisitFrom: true, aiExplain: true } });
  let aiCalls = 0; page.on("request", (r) => { if (r.url().includes("/api/freepass-explain")) aiCalls++; });
  await page.goto(BASE + "/survey.html"); await page.locator("#start").click();
  for (const t of ["腰", "どれも当てはまらない", "40〜50代", "男性"]) await tap(page, t);
  await page.locator("#stage .pain button", { hasText: /^5$/ }).click(); await page.waitForTimeout(260);
  for (const t of ["前かがみ", "どれも当てはまらない", "1ヶ月以内", "思い当たらない", "今回がはじめて", "家事・仕事が少しつらい", "まず痛みをとりたい", "週2回", "一回でよくなると思っている"]) await tap(page, t);
  await page.locator("#stage h1.q", { hasText: "アンケートの結果" }).waitFor();
  await page.waitForTimeout(300);
  await noPayment(page, "AI ON");
  assert.equal(aiCalls, 0, "AIの説明文は呼ばない");
  await ctx.close();
});

await scenario("iPhone 14：施術者が変更した結果を患者様が見る（?t=）", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 14"], locale: "ja-JP" });
  const page = await ctx.newPage();
  // 実際に判定を作ってから保存された形にする
  const tmp = await browser.newPage(); await tmp.goto(BASE + "/survey.html");
  const saved = await tmp.evaluate(() => {
    const F = window.FreepassLogic; let a = {};
    const picks = { region: "knee", redflags: [], age: "60s", sex: "female", detail: ["stairs", "start"], pain: 7, symptom: "stairs", weight_bear: "pain", onset: "1y", cause: "none", recur: "always", life: "high", goal: "daily", freq: "2", attitude: "follow" };
    let q; while ((q = F.nextQuestion(a))) a = F.answer(a, q, picks[q]);
    const r = F.evaluate(a); delete r.answers;
    return { code: "TEST23", answers: a, result: r, staff_plan: { phases: [{ weeks: 3, freq: "週3回", perWeek: 3 }], recommended: "m3", reason: "まず3ヶ月で集中して、再評価で見直します", reevaluation: "2026-12-22", note: "膝のストレッチを毎日" }, staff_updated_at: "2026-12-05T10:00:00Z" };
  });
  await tmp.close();
  await mock(page, { saved });
  await page.goto(BASE + "/survey.html?t=" + TOKEN);
  await page.locator(".staff", { hasText: "施術者が初回の評価" }).waitFor();
  // 施術者が書いた理由は「施術者からのメモ」に出る（お支払い方法のカードは出さない）
  assert.ok((await page.locator(".card", { hasText: "施術者からのメモ" }).textContent()).includes("まず3ヶ月で集中して"));
  await noPayment(page, "施術者の変更");
  assert.ok((await page.locator("#stage").textContent()).includes("次回の再評価：2026-12-22"));
  assert.ok((await page.locator(".ph .t", { hasText: "初期" }).textContent()).includes("3週・週3回"));
  assert.equal(await page.locator("#stage .edit").count(), 0, "保存済みの結果では回答の修正ボタンを出さない");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-result-staff-edited.png`, fullPage: true });
  await ctx.close();
});

await scenario("iPhone 14：デモ（見本の患者様・保存しない）", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 14"], locale: "ja-JP" });
  const page = await ctx.newPage(); await mock(page, { pricing: { m3: 38000, m6: 72600, m12: 132000, perVisit: 3600, perVisitFrom: true, aiExplain: true } });
  submitted = [];
  await page.goto(BASE + "/survey.html?demo=1");
  assert.ok((await page.locator("#stage").textContent()).includes("デモ表示"));
  await page.locator("[data-demo]", { hasText: "肩：腕が上がらず" }).click();
  await page.locator("#stage h1.q", { hasText: "アンケートの結果" }).waitFor();
  const card = await page.locator(".card", { hasText: "🩺 可能性のある症状" }).textContent();
  assert.ok(card.includes("五十肩") && card.includes("可能性があります") && card.includes("体の仕組み"), card);
  const care = await page.locator(".card", { hasText: "当院のおすすめメニュー" }).textContent();
  assert.ok(care.includes("鍼灸治療をメインに") && care.includes("必要な期間と通院の回数"), care);
  await noPayment(page, "デモ");
  assert.equal(await page.locator("#linebook").isDisabled(), true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/8-demo-shoulder.png`, fullPage: true });
  await page.locator("#demotop").click(); await page.waitForTimeout(100);
  await page.locator("[data-demo]", { hasText: "膝：階段" }).click();
  await page.locator("#stage h1.q", { hasText: "アンケートの結果" }).waitFor();
  await noPayment(page, "デモ（膝）");
  assert.ok((await page.locator(".card", { hasText: "🩺 可能性のある症状" }).textContent()).includes("膝の軟骨"));
  await page.waitForTimeout(300);
  assert.equal(submitted.length, 0, "デモは保存しない");
  await ctx.close();
});

await scenario("動きを減らす設定（prefers-reduced-motion）でも動く", async () => {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], reducedMotion: "reduce" });
  const page = await ctx.newPage(); await mock(page);
  await page.goto(BASE + "/survey.html"); await page.locator("#start").click();
  await tap(page, "膝");
  assert.equal(await title(page), "当てはまるものはありますか？");
  await ctx.close();
});

await browser.close();
server.close();
for (const r of results) console.log(r.join(" "));
const failed = results.filter((r) => r[0] === "✗").length;
console.log(`\n${results.length - failed} / ${results.length} 合格`);
process.exit(failed ? 1 : 0);

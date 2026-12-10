// node --test test/*.test.js で実行（架空のデータ）
// 事前アンケート（1画面1問）の分岐と、フリーパス判定のテスト
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { sanitizePayload, checkAiText } from "../lib/freepass-ai.js";
import { VIGNETTES, HOLDOUT } from "./fixtures/symptom-vignettes.js";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../symptom-logic.js", import.meta.url), "utf8"), ctx);
vm.runInNewContext(readFileSync(new URL("../freepass-logic.js", import.meta.url), "utf8"), ctx);
const F = ctx.FreepassLogic;
const plain = (x) => JSON.parse(JSON.stringify(x));

// 質問に順に答える（picks に無い質問が出たら失敗）。たどった質問の順番を返す
function run(picks, pricing) {
  let a = {};
  const seen = [];
  for (let i = 0; i < 40; i++) {
    const q = F.nextQuestion(a);
    if (!q) break;
    assert.ok(q in picks, `想定していない質問：${q}（それまで ${seen.join(">")}）`);
    seen.push(q);
    a = F.answer(a, q, picks[q]);
  }
  return { answers: a, seen, result: F.evaluate(a, pricing) };
}
const BASE = { region: "low_back", redflags: [], age: "40s", sex: "male", pain: 5, detail: [], symptom: "flex", onset: "1m", cause: "none", recur: "first", life: "some", goal: "pain", freq: "2", attitude: "improve" };

test("データ：選択肢の値が重ならない・部位ごとに専用の質問がある", () => {
  for (const q of F.QUESTIONS) {
    if (q.type === "pain") continue;
    const a = { region: "neck_shoulder", redflags: [], symptom: "numb", cause: "sports", goal: "sports" };
    const vals = F.optionsOf(q, a).map((o) => o.v);
    assert.equal(new Set(vals).size, vals.length, q.id);
  }
  for (const r of F.REGIONS) assert.ok(F.TYPE_OPTIONS[r.v] && F.TYPE_OPTIONS[r.v].length >= 3, r.v);
});

test("分岐：腰・しびれなしの基本の流れ", () => {
  const { seen, result } = run(BASE);
  assert.deepEqual(seen, ["region", "redflags", "age", "sex", "pain", "symptom", "detail", "onset", "cause", "recur", "life", "goal", "freq", "attitude"]);
  assert.equal(result.status, "ok");
  assert.equal(result.complete, true);
});

test("分岐：部位ごとに専用の質問が出て、関係のない質問はスキップ", () => {
  // 首・肩：デスクワーク・寝違えの選択肢
  const neck = run({ ...BASE, region: "neck_shoulder", symptom: "stiff", desk: "gt5", cause: "sleep" });
  assert.ok(neck.seen.includes("desk"));
  assert.ok(!neck.seen.includes("weight_bear"));
  // 膝：体重のかかり方、デスクワークは聞かない
  const knee = run({ ...BASE, region: "knee", symptom: "stairs", weight_bear: "ok" });
  assert.ok(knee.seen.includes("weight_bear"));
  assert.ok(!knee.seen.includes("desk"));
  // 寝違えは首・肩だけの選択肢
  const cause = F.questionById("cause");
  assert.ok(F.optionsOf(cause, { region: "neck_shoulder", redflags: [] }).some((o) => o.v === "sleep"));
  assert.ok(!F.optionsOf(cause, { region: "knee", redflags: [] }).some((o) => o.v === "sleep"));
  // 頭痛：きっかけは聞かず、頻度を聞く
  const head = run({ ...BASE, region: "head", symptom: "band", desk: "2to5", head_freq: "weekly" });
  assert.ok(head.seen.includes("head_freq"));
  assert.ok(!head.seen.includes("cause"));
  // しびれ → 片側・両側、腰の脚のしびれ → 間欠性跛行
  const leg = run({ ...BASE, symptom: "leg", numb_side: "one", walk_rest: "no" });
  assert.deepEqual(leg.seen.slice(5, 9), ["symptom", "numb_side", "walk_rest", "detail"]);
  // スポーツが目標 → 目標の日
  const sp = run({ ...BASE, goal: "sports", event: "3m" });
  assert.ok(sp.seen.includes("event"));
});

test("分岐：危険なサインがあっても最後まで質問が進み、結果で受診をご案内する", () => {
  const { seen, result } = run({ ...BASE, redflags: ["rf_bladder"] });
  // 危険なサインのあとも同じ質問が続く（アンケートを途中で止めない）
  assert.deepEqual(seen, run(BASE).seen);
  assert.equal(result.status, "refer");
  assert.equal(result.recommended.id, "refer");
  assert.equal(result.pass, null);
  assert.equal(result.triage.level, "emergency");
  assert.ok(result.triage.title.includes("救急"));
  assert.ok(result.triage.depts.some((d) => d.includes("救急")));
  // 可能性のある症状・体の仕組みは出す（料金プランは出さない）
  assert.ok(result.match && result.match.top.length > 0);
  // 部位で出す危険なサインが変わる（頭痛の急な激痛は腰では出さない）
  const rf = F.questionById("redflags");
  assert.ok(F.optionsOf(rf, { region: "head" }).some((o) => o.v === "rf_thunder"));
  assert.ok(!F.optionsOf(rf, { region: "low_back" }).some((o) => o.v === "rf_thunder"));
});

test("回答を変えたら、それ以降の分岐と回答を計算し直す（流れに残る回答は残す）", () => {
  let a = run({ ...BASE, region: "knee", symptom: "stairs", weight_bear: "ok" }).answers;
  assert.equal(a.weight_bear, "ok");
  // 部位を首・肩に変える：膝の症状・体重の質問の回答は消える。年代・痛みなど共通の回答は残る
  a = F.answer(a, "region", "neck_shoulder");
  assert.equal(a.symptom, undefined);
  assert.equal(a.weight_bear, undefined);
  assert.equal(a.age, "40s");
  assert.equal(a.pain, 5);
  // 次は首・肩の症状の質問（勝手に埋めない）
  assert.equal(F.nextQuestion(a), "symptom");
  assert.equal(F.isComplete(a), false);
  a = F.answer(a, "symptom", "numb");
  assert.equal(F.nextQuestion(a), "numb_side");
  a = F.answer(a, "numb_side", "one");
  // 部位を変えたら、膝の「当てはまること」は首・肩の選択肢に無いので消え、首・肩の見分けの質問が出る
  assert.equal(F.nextQuestion(a), "detail");
  a = F.answer(a, "detail", ["radiate"]);
  assert.equal(F.nextQuestion(a), "desk");
  // 交通事故に変えると、くり返し・目標・頻度・支払いの質問は出なくなり、回答も消える
  a = F.answer(a, "desk", "lt2");
  a = F.answer(a, "cause", "traffic");
  assert.equal(a.recur, undefined);
  assert.equal(a.freq, undefined);
  assert.equal(a.attitude, undefined);
  assert.equal(F.nextQuestion(a), "traffic_doctor");
  // 危険なサインを選び直しても、ほかの回答は残る（最後まで質問を続けるため）
  const b = F.answer(run(BASE).answers, "redflags", ["rf_fever"]);
  assert.equal(b.freq, "2");
  assert.deepEqual(plain(b.redflags), ["rf_fever"]);
});

test("戻る：前の質問・次の質問", () => {
  const { answers } = run(BASE);
  assert.equal(F.questionBefore(answers, "pain"), "sex");
  assert.equal(F.questionAfter(answers, "pain"), "symptom");
  assert.equal(F.questionBefore(answers, "region"), null);
  assert.equal(F.questionAfter(answers, "attitude"), null);
});

test("未回答を勝手に補完しない", () => {
  let a = F.answer({}, "region", "low_back");
  a = F.answer(a, "redflags", []);
  const r = F.evaluate(a);
  assert.equal(r.status, "incomplete");
  assert.equal(r.pain, null);
  assert.equal(r.painLabel, "未回答");
  assert.equal(r.goal, "未回答");
  assert.equal(r.recommended, undefined);
  assert.deepEqual(Object.keys(plain(r.answers)).sort(), ["redflags", "region"]);
  // 範囲外の痛み・選択肢にない値は受け付けない
  assert.equal(F.answer(a, "pain", 11).pain, undefined);
  assert.equal(F.answer(a, "pain", 3.5).pain, undefined);
  assert.equal(F.answer(a, "age", "99s").age, undefined);
  assert.equal(F.labelFor("pain", undefined, a), "未回答");
});

test("進み具合は0〜1で、答えるほど増える", () => {
  let a = {};
  let last = -1;
  for (const q of ["region", "redflags", "age", "sex", "pain", "symptom", "detail", "onset", "cause", "recur", "life", "goal", "freq", "attitude"]) {
    const p = F.progress(a);
    assert.ok(p >= last && p <= 1, `${q} ${p}`);
    last = p;
    a = F.answer(a, q, BASE[q]);
  }
  assert.equal(F.progress(a), 1);
});

test("料金：初期値（3ヶ月38,000円・6ヶ月72,600円・12ヶ月と都度払いは未設定）と変更", () => {
  const p = F.normalizePricing(null);
  assert.equal(p.m3, 38000);
  assert.equal(p.m6, 72600);
  assert.equal(p.m12, null);
  assert.equal(p.perVisit, null);
  const q = F.normalizePricing({ m3: "¥40,000", m12: "132000", perVisit: "" });
  assert.equal(q.m3, 40000);
  assert.equal(q.m12, 132000);
  assert.equal(q.perVisit, null);
  assert.equal(F.toYen("0"), null);
  assert.equal(F.toYen("abc"), null);
});

test("改善期間とフリーパスの契約期間は別々に計算する", () => {
  // 急なケガ（1週間以内・重い物）：改善は短い。再発予防が目標ならメンテナンス込みで契約は長め
  const acute = run({ ...BASE, onset: "1w", cause: "lifting", goal: "prevent" }).result;
  assert.equal(acute.type, "acute");
  assert.ok(acute.plan.months <= 2, `改善 ${acute.plan.months}`);
  assert.equal(acute.pass.supportMonths, acute.plan.months + 3);
  // 同じ状態でも、目標が「痛みをとる」ならメンテナンス分は足さない
  const acute2 = run({ ...BASE, onset: "1w", cause: "lifting", goal: "pain" }).result;
  assert.equal(acute2.plan.months, acute.plan.months);
  assert.equal(acute2.pass.supportMonths, acute2.plan.months);
  assert.equal(acute2.recommended.id, "m3");
  // 契約期間が改善期間と同じにはならないことがある（独立している）
  assert.notEqual(acute.pass.supportMonths, acute.plan.months);
});

test("3ヶ月・6ヶ月・12ヶ月・都度払い・判定保留の候補", () => {
  // 3ヶ月
  assert.equal(run({ ...BASE, onset: "1w", cause: "lifting" }).result.recommended.id, "m3");
  // 6ヶ月：慢性・くり返し・再発予防
  const m6 = run({ ...BASE, onset: "1y", recur: "monthly", goal: "prevent", life: "high" }).result;
  assert.equal(m6.recommended.id, "m6");
  assert.equal(m6.recommended.total, 72600);
  assert.equal(m6.recommended.monthly, 12100);
  // 12ヶ月：料金が未設定なら候補に出さない（いちばん長い6ヶ月）→ 設定すると12ヶ月
  const longCase = { ...BASE, region: "knee", symptom: "stairs", weight_bear: "pain", age: "60s", onset: "1y", recur: "always", life: "severe", pain: 8, goal: "prevent" };
  const noM12 = run(longCase).result;
  assert.equal(noM12.recommended.id, "m6");
  assert.ok(noM12.reasons.some((x) => x.includes("未設定")));
  const withM12 = run(longCase, { m12: 132000 }).result;
  assert.equal(withM12.recommended.id, "m12");
  assert.equal(withM12.recommended.monthly, 11000);
  // 都度払い：通える頻度が2週に1回以下
  const rare = run({ ...BASE, freq: "0.5" }).result;
  assert.equal(rare.recommended.id, "per_visit");
  // 都度払い：「一回でよくなると思っている」方は、まず都度払い（フリーパスは参考。スタッフ用の判定）
  const per = run({ ...BASE, attitude: "once" }).result;
  assert.equal(per.recommended.id, "per_visit");
  assert.equal(per.pass.reference, "m3");
  assert.ok(per.pass.respectNote.includes("一回でよくなる"));
  // 都度払い：見込みの回数では都度払いのほうが安い
  const cheap = run({ ...BASE, freq: "1", onset: "1w", cause: "lifting" }, { perVisit: 2000 }).result;
  assert.equal(cheap.recommended.id, "per_visit");
  // 判定保留：交通事故
  const traffic = run({ ...BASE, cause: "traffic", traffic_doctor: "no" }).result;
  assert.equal(traffic.status, "hold");
  assert.equal(traffic.recommended.id, "hold");
  assert.equal(traffic.pass, null);
  // 判定保留：ズキズキ型の頭痛・両側のしびれ・体重をかけられない・間欠性跛行
  assert.equal(run({ ...BASE, region: "head", symptom: "pulse", desk: "lt2", head_freq: "rare" }).result.status, "hold");
  assert.equal(run({ ...BASE, region: "neck_shoulder", symptom: "numb", numb_side: "both", desk: "lt2" }).result.status, "hold");
  assert.equal(run({ ...BASE, region: "knee", symptom: "swell", weight_bear: "no" }).result.status, "hold");
  assert.equal(run({ ...BASE, symptom: "leg", numb_side: "one", walk_rest: "yes" }).result.status, "hold");
  // 判定保留：フリーパスの料金が全部未設定で、都度払いの希望もない
  assert.equal(run(BASE, { m3: null, m6: null, m12: null }).result.recommended.id, "hold");
});

test("期間の調整：60代以上・痛みが強い・通える回数が少ないと長め", () => {
  const base = run(BASE).result;
  const old = run({ ...BASE, age: "60s" }).result;
  assert.ok(old.plan.totalWeeks > base.plan.totalWeeks);
  const pain = run({ ...BASE, pain: 9 }).result;
  assert.ok(pain.plan.totalWeeks > base.plan.totalWeeks);
  const once = run({ ...BASE, freq: "1" }).result;
  assert.ok(once.plan.totalWeeks > base.plan.totalWeeks);
  // 通える頻度より多い頻度は出さない
  for (const p of once.plan.phases) assert.ok(p.perWeek <= 1, p.name);
});

test("結果画面の項目がそろう（4つの時期・ロードマップ・再評価・月額）", () => {
  const r = run({ ...BASE, onset: "6m", goal: "prevent", recur: "months" }).result;
  assert.deepEqual(plain(r.plan.phases.map((p) => p.name)), ["初期", "改善期", "安定期", "メンテナンス期"]);
  assert.ok(r.summary.length >= 10);
  assert.ok(r.issues.length >= 1);
  assert.ok(r.treatments.length >= 3);
  assert.equal(r.reevaluations.length, 3);
  assert.equal(r.reevaluations[2].week, r.plan.totalWeeks);
  // ロードマップは契約期間（6ヶ月）ぶん
  assert.equal(r.recommended.id, "m6");
  assert.equal(r.roadmap.length, 6);
  assert.equal(r.roadmap[0].month, 1);
  assert.equal(r.roadmap[5].phase, "メンテナンス期");
  // 比べる表に全プラン
  assert.deepEqual(plain(r.pass.options.map((o) => o.id)), ["m3", "m6", "m12"]);
  assert.equal(r.pass.options.find((o) => o.id === "m12").available, false);
  assert.equal(r.pass.options.find((o) => o.id === "m3").monthly, Math.round(38000 / 3));
  // 説明文（AIを使わないとき）
  assert.ok(F.templateExplanation(r).includes("フリーパス 6ヶ月"));
});

test("施術者の変更：時期・頻度・おすすめ・理由・再評価日を上書きでき、ルールの判定は残る", () => {
  const base = run(BASE).result;
  const edited = F.applyStaffEdits(base, {
    phases: [{ weeks: 3, freq: "週3回", perWeek: 3 }, { weeks: 6 }, null, { goal: "月1回の体のチェック" }],
    recommended: "m6", reason: "仕事の繁忙期まで集中して通う", reevaluation: "2026-12-20", note: "ストレッチを毎日",
  });
  assert.equal(edited.staffEdited, true);
  assert.equal(edited.plan.phases[0].weeks, 3);
  assert.equal(edited.plan.phases[0].freq, "週3回");
  assert.equal(edited.plan.phases[1].weeks, 6);
  assert.equal(edited.plan.phases[3].goal, "月1回の体のチェック");
  assert.equal(edited.plan.totalWeeks, 3 + 6 + base.plan.phases[2].weeks);
  assert.equal(edited.recommended.id, "m6");
  assert.equal(edited.recommended.total, 72600);
  assert.equal(edited.roadmap.length, 6);
  assert.equal(edited.staffReason, "仕事の繁忙期まで集中して通う");
  assert.equal(edited.reevaluationDate, "2026-12-20");
  assert.equal(edited.reevaluations[0].week, 3);
  // もとの判定は書き換えない
  assert.equal(base.plan.phases[0].weeks !== 3 || base.recommended.id !== "m6", true);
  assert.equal(base.staffEdited, undefined);
  // 料金未設定のプランは選べない・おかしな値は無視
  const bad = F.applyStaffEdits(base, { recommended: "m12", phases: [{ weeks: -1 }], reevaluation: "12/20" });
  assert.equal(bad.recommended.id, base.recommended.id);
  assert.equal(bad.plan.phases[0].weeks, base.plan.phases[0].weeks);
  assert.equal(bad.reevaluationDate, undefined);
  // 受診のご案内は変えられない
  const refer = run({ ...BASE, redflags: ["rf_fever"] }).result;
  assert.equal(F.applyStaffEdits(refer, { recommended: "m3" }).recommended.id, "refer");
});

test("生成AI：渡すのは匿名の内容だけで、判定と食い違う文章は使わない", () => {
  const r = run({ ...BASE, onset: "6m", goal: "prevent", recur: "months" }).result;
  const p = sanitizePayload(plain(F.aiPayload(r)));
  assert.equal(p.recommended.label, "フリーパス 6ヶ月");
  assert.ok(!JSON.stringify(p).includes("redflags"));
  // 受診のご案内はAIに書かせない
  assert.equal(sanitizePayload(plain(F.aiPayload(run({ ...BASE, redflags: ["rf_fever"] }).result))), null);
  assert.equal(F.aiPayload(F.evaluate({ region: "knee" })), null);
  // 合っている文章
  assert.ok(checkAiText(p, { reason: "くり返しを防ぐために、フリーパス 6ヶ月をおすすめします。", explanation: "総額¥72,600（月額12,100円）です。ご自身で選べます。" }));
  // 別のプランをすすめる・渡していない金額・空
  assert.ok(!checkAiText(p, { reason: "フリーパス 3ヶ月がおすすめです。", explanation: "…" }));
  assert.ok(!checkAiText(p, { reason: "6ヶ月がおすすめです。", explanation: "今なら¥50,000です。" }));
  assert.ok(!checkAiText(p, { reason: "", explanation: "説明" }));
  assert.ok(!checkAiText(p, null));
});

// ===== 近い症状のパターン（精度） =====
function accuracy(cases) {
  let top1 = 0, top3 = 0;
  const highWrong = [];
  for (const v of cases) {
    const m = F.matchSymptoms(v.a);
    const ids = m.top.map((x) => x.id);
    if (ids[0] === v.expect) top1++;
    else if (m.confidence === "high") highWrong.push(v.name);
    if (ids.includes(v.expect)) top3++;
  }
  return { top1, top3, n: cases.length, highWrong };
}

test("近い症状：典型的な症例で上位1つが9割以上・上位3つに全部入る", () => {
  const r = accuracy(VIGNETTES);
  assert.ok(r.top1 / r.n >= 0.9, `上位1つ ${r.top1}/${r.n}`);
  assert.equal(r.top3, r.n, `上位3つ ${r.top3}/${r.n}`);
});

test("近い症状：調整に使っていない症例でも上位1つが8割以上", () => {
  const r = accuracy(HOLDOUT);
  assert.ok(r.top1 / r.n >= 0.8, `上位1つ ${r.top1}/${r.n}`);
  assert.ok(r.top3 / r.n >= 0.9, `上位3つ ${r.top3}/${r.n}`);
});

test("近い症状：「近い」と言い切るときは外さない（あいまいなときは「やや近い」「いくつか」）", () => {
  const r = accuracy([...VIGNETTES, ...HOLDOUT]);
  assert.deepEqual(r.highWrong, []);
});

test("近い症状：首・肩を選んだら肩の状態（五十肩・腱板・肩こり）も候補に入る", () => {
  const m = F.matchSymptoms({ region: "neck_shoulder", age: "40s", sex: "female", symptom: "arm", detail: ["night", "behind"], onset: "3m", cause: "none" });
  assert.equal(m.top[0].id, "frozen");
  // 患者様向けの名前と説明（診断名として言い切らない）
  assert.ok(m.top[0].name.includes("五十肩"));
  assert.ok(m.top[0].desc.includes("可能性"));
  const pct = m.top.reduce((t, x) => t + x.pct, 0);
  assert.ok(pct <= 101 && pct >= 90, `確からしさの合計 ${pct}`);
});

test("近い症状：答えが足りないときは出さない（勝手に補完しない）", () => {
  assert.equal(F.matchSymptoms({ region: "knee" }), null);
  assert.equal(F.matchSymptoms({}), null);
  // どの状態にも患者様向けの説明がある
  const ctx2 = {};
  vm.runInNewContext(readFileSync(new URL("../symptom-logic.js", import.meta.url), "utf8"), ctx2);
  for (const c of ctx2.SymptomLogic.CONDITIONS) {
    assert.ok(F.PATIENT_INFO[c.id] && F.PATIENT_INFO[c.id].name && F.PATIENT_INFO[c.id].desc, c.id);
    assert.ok(F.PRIOR[c.id] > 0, c.id);
  }
});

test("結果に近い症状が入り、はっきりしているときはその型で計画を立てる", () => {
  const r = run({ ...BASE, region: "neck_shoulder", symptom: "arm", desk: "lt2", detail: ["night", "behind", "armup"], onset: "3m" }).result;
  assert.equal(r.match.top[0].id, "frozen");
  assert.equal(r.match.confidence, "high");
  assert.equal(r.type, "joint");
});

test("妊娠中・産後：質問が出て、電気・EMSを計画に入れない", () => {
  const { seen, result } = run({ ...BASE, sex: "female", age: "20s", pregnant: "yes" });
  assert.ok(seen.includes("pregnant"));
  for (const p of result.plan.phases) assert.ok(!p.treat.some((t) => /EMS|電気|物理療法/.test(t)), p.name);
  // 男性・60代には聞かない
  assert.ok(!run({ ...BASE, age: "60s" }).seen.includes("pregnant"));
});

test("施術者が確かめた状態を記録できる（一致率の見直し用）", () => {
  const base = run(BASE).result;
  const e = F.applyStaffEdits(base, { confirmedCondition: "facet" });
  assert.equal(e.confirmed.id, "facet");
  assert.ok(e.confirmed.name.includes("関節"));
  assert.equal(F.applyStaffEdits(base, { confirmedCondition: "nope" }).confirmed, undefined);
});

test("料金：都度払いの「〜円から」", () => {
  assert.equal(F.normalizePricing({ perVisit: 3600, perVisitFrom: true }).perVisitFrom, true);
  assert.equal(F.normalizePricing({ perVisit: 3600 }).perVisitFrom, false);
});

// ===== 受診の判断（すぐ救急／まず検査／整骨院で）と施術の選び方 =====
test("受診の判断：救急・まず検査・整骨院の3つに分かれる", () => {
  // 救急：胸の痛み（背中）、突然の激しい頭痛
  const chest = run({ ...BASE, region: "back", symptom: "stiff", desk: "lt2", redflags: ["rf_chest"] }).result;
  assert.equal(chest.triage.level, "emergency");
  assert.ok(chest.triage.lead.includes("119"));
  // まず検査：発熱 → 内科
  const fever = run({ ...BASE, redflags: ["rf_fever"] }).result;
  assert.equal(fever.triage.level, "hospital");
  assert.ok(fever.triage.depts.includes("内科"));
  // まず検査：歩くと脚がしびれ休むと楽（狭窄の疑い）→ 判定保留
  const sten = run({ ...BASE, age: "60s", symptom: "leg", numb_side: "one", walk_rest: "yes" }).result;
  assert.equal(sten.triage.level, "hospital");
  assert.equal(sten.status, "hold");
  // まず検査：膝が引っかかる（半月板の可能性）
  const men = run({ ...BASE, region: "knee", age: "20s", symptom: "lock", weight_bear: "pain", detail: ["lock", "swell"], cause: "sports", onset: "1m", event: "none" }).result;
  assert.equal(men.match.top[0].id, "meniscus");
  assert.equal(men.triage.level, "hospital");
  // 整骨院：慢性腰痛
  const lbp = run({ ...BASE, symptom: "sit", detail: ["sit"], onset: "1y" }).result;
  assert.equal(lbp.triage.level, "clinic");
  assert.equal(lbp.status, "ok");
});

test("施術の選び方：手技療法か鍼灸治療をメインに、矯正は組み合わせ。期間と週の回数も出す", () => {
  const lbp = run({ ...BASE, symptom: "sit", detail: ["sit"], onset: "1y" }).result;
  assert.equal(lbp.match.top[0].id, "chronic_lbp");
  assert.equal(lbp.care.main.key, "seitai");
  assert.equal(lbp.care.sub.key, "shinkyu");
  assert.equal(lbp.care.extra.key, "kyosei");
  assert.ok(lbp.care.main.menus.includes("手技療法（マッサージ）"));
  assert.ok(lbp.care.extra.menus.includes("骨盤矯正"));
  // 期間と週の回数（時期ごと）
  assert.equal(lbp.care.schedule.weeks, lbp.plan.totalWeeks);
  assert.equal(lbp.care.schedule.steps.length, 4);
  assert.ok(lbp.care.schedule.steps[0].freq.startsWith("週"));
  assert.ok(lbp.care.body.includes("非特異的腰痛"));
  assert.equal(lbp.care.months, lbp.plan.months);
  assert.ok(lbp.treatments.includes("骨盤矯正"));
  // 五十肩 → 鍼灸が中心
  const fz = run({ ...BASE, region: "neck_shoulder", symptom: "arm", desk: "lt2", detail: ["night", "behind", "armup"], onset: "3m" }).result;
  assert.equal(fz.care.main.key, "shinkyu");
  assert.ok(fz.care.notes.some((n) => n.includes("同意書")));
  // 肩こり → 整体が中心
  const sh = run({ ...BASE, region: "neck_shoulder", sex: "female", pregnant: "no", symptom: "stiff", desk: "2to5", detail: [], onset: "1y" }).result;
  assert.equal(sh.care.main.key, "seitai");
});

test("施術の選び方：妊娠中・産後は電気（ハイボルテージ）を外す", () => {
  const r = run({ ...BASE, sex: "female", age: "20s", pregnant: "yes", symptom: "sit", detail: ["sit", "start", "point"], onset: "3m" }).result;
  assert.equal(r.match.top[0].id, "si_joint");
  assert.equal(r.care.main.key, "seitai");
  assert.equal(r.care.extra.key, "kyosei");
  for (const k of ["main", "sub", "extra"]) assert.ok(!r.care[k].menus.some((m) => /ハイボルテージ/.test(m)), k);
  assert.ok(r.care.notes.some((n) => n.includes("妊娠中")));
});

test("施術の選び方：どの状態でもメインは手技療法か鍼灸治療", () => {
  for (const id of Object.keys(F.CARE)) {
    const c = F.careFor(id, {}, null);
    assert.ok(["seitai", "shinkyu"].includes(c.main.key), id);
    assert.ok(["seitai", "shinkyu"].includes(c.sub.key) && c.sub.key !== c.main.key, id);
    assert.ok(!/整体/.test(c.why + c.body), id);
  }
});

test("施術の選び方：全部の状態に、理由と体の仕組みがある", () => {
  const ctx3 = {};
  vm.runInNewContext(readFileSync(new URL("../symptom-logic.js", import.meta.url), "utf8"), ctx3);
  for (const c of ctx3.SymptomLogic.CONDITIONS) {
    const k = F.CARE[c.id];
    assert.ok(k && k.why && k.body, c.id);
    assert.ok(F.APPROACH_INFO[k.main] && (!k.sub || F.APPROACH_INFO[k.sub]), c.id);
  }
  // 可能性がしぼれないときは施術を決めつけない
  const low = F.matchSymptoms({ region: "neck_shoulder", age: "20s", sex: "female", symptom: "numb", numb_side: "one", desk: "gt5", detail: ["armup"], onset: "3m", cause: "none" });
  assert.equal(low.confidence, "low");
});

test("通院への考え：6つの選択肢と、結果の「通院について」", () => {
  const q = F.questionById("attitude");
  assert.equal(F.resolve(q.title, {}), "通院への考えを教えてください");
  assert.deepEqual(plain(F.optionsOf(q, {}).map((o) => o.label)), [
    "時間がかかってもいい状態をキープしたい", "定期的に通いたい", "体が良くなるなら通いたい",
    "先生の指示に従うのが一番の近道だと思う", "一回でよくなると思っている", "よくなるには回数が必要",
  ]);
  // 1回でよくなると思っている方には、回数が必要な理由を体の仕組みとともに
  const once = run({ ...BASE, attitude: "once" }).result;
  assert.ok(once.visitNote.includes("時間がかかります") && once.visitNote.includes("最初の"));
  // キープしたい・定期的に → メンテナンスまで含めた期間（スタッフ用の判定）
  const keep = run({ ...BASE, attitude: "keep" }).result;
  assert.equal(keep.pass.supportMonths, keep.plan.months + 3);
  assert.equal(run(BASE).result.pass.supportMonths, run(BASE).result.plan.months);
  for (const v of ["keep", "regular", "improve", "follow", "once", "multiple"]) assert.ok(run({ ...BASE, attitude: v }).result.visitNote, v);
});

test("メンテナンス期にSIXPAD：部位で鍛える場所を変え、妊娠中・産後は出さない", () => {
  const lbp = run({ ...BASE, symptom: "sit", detail: ["sit"], onset: "1y" }).result;
  assert.ok(lbp.plan.phases[3].treat.some((t) => t.includes("SIXPAD")));
  assert.ok(!lbp.plan.phases[2].treat.some((t) => t.includes("SIXPAD")), "メンテナンス期だけ");
  assert.equal(lbp.care.maintenance.name, "SIXPAD（シックスパッド）");
  assert.ok(lbp.care.maintenance.where.includes("体幹"));
  assert.equal(lbp.care.maintenance.freq, lbp.plan.phases[3].freq);
  assert.ok(lbp.care.maintenance.caution.includes("ペースメーカー"));
  assert.ok(lbp.care.maintenance.trial.includes("体験"));
  const knee = run({ ...BASE, region: "knee", age: "60s", sex: "female", symptom: "stairs", weight_bear: "pain", detail: ["stairs", "start"], onset: "1y" }).result;
  assert.ok(knee.care.maintenance.where.includes("太もも"));
  const preg = run({ ...BASE, sex: "female", age: "20s", pregnant: "yes", symptom: "sit", detail: ["sit", "start", "point"], onset: "3m" }).result;
  assert.equal(preg.care.maintenance, null);
  assert.ok(!preg.plan.phases[3].treat.some((t) => t.includes("SIXPAD")));
  assert.equal(F.sixpadFor({ pregnant: "yes" }, null), null);
});

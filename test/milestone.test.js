// node --test test/*.test.js で実行（架空のデータ）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../churn-logic.js", import.meta.url), "utf8"), ctx);
vm.runInNewContext(readFileSync(new URL("../milestone-logic.js", import.meta.url), "utf8"), ctx);
const M = ctx.MilestoneLogic, CL = ctx.ChurnLogic;
const plain = (v) => JSON.parse(JSON.stringify(v));

const V=(...ds)=>ds.map(date=>({date}));

test("初めての来院の日が1日目", ()=>{
  const i=M.forPatient(V("2026-01-01","2026-01-05"),"2026-01-01",{});
  assert.equal(i.dayNo,1); assert.equal(i.visitCount,1); assert.equal(i.first,"2026-01-01");
  assert.equal(M.forPatient(V("2026-01-01"),"2026-04-10",{}).dayNo,100);
});

test("100日目・1周年（翌年の同じ日）の日付と達成", ()=>{
  const i=M.forPatient(V("2026-01-01"),"2027-01-01",{});
  const d100=i.reached.find(m=>m.id==="d100"), y1=i.reached.find(m=>m.id==="y1");
  assert.equal(d100.date,"2026-04-10"); assert.equal(d100.label,"100日目");
  assert.equal(y1.date,"2027-01-01"); assert.equal(y1.label,"1周年");
  assert.equal(i.nextDays.id,"d500");
  assert.equal(M.addYears("2024-02-29",1),"2025-02-28");
});

test("来院回数の節目は、その回数目の来院の日", ()=>{
  const ds=Array.from({length:10},(_,k)=>`2026-02-${String(k+1).padStart(2,"0")}`);
  const i=M.forPatient(V(...ds),"2026-03-01",{});
  const v10=i.reached.find(m=>m.id==="v10");
  assert.equal(v10.date,"2026-02-10"); assert.equal(v10.label,"来院10回目");
  assert.equal(i.nextVisits.id,"v30"); assert.equal(i.nextVisits.left,20);
});

test("未来の来院（予約日が先）は数えない", ()=>{
  const i=M.forPatient(V("2026-01-01","2026-12-01"),"2026-06-01",{});
  assert.equal(i.visitCount,1);
  assert.equal(M.forPatient(V("2026-12-01"),"2026-06-01",{}),null);
});

test("まだお渡ししていない節目：期間内だけ・お渡し済みは除く", ()=>{
  const info=M.forPatient(V("2026-01-01"),"2026-04-20",{});
  let p=M.pendingFor(info,"山田花子","2026-04-20",{},{});
  assert.deepEqual(plain(p.map(m=>m.id)),["d100"]);
  p=M.pendingFor(info,"山田花子","2026-04-20",{},{"山田花子|d100":{date:"2026-04-15",gift:"ドリンク"}});
  assert.equal(p.length,0);
  // 60日を過ぎたら出さない
  const late=M.forPatient(V("2026-01-01"),"2026-06-15",{});
  assert.equal(M.pendingFor(late,"山田花子","2026-06-15",{},{}).length,0);
  assert.equal(M.pendingFor(late,"山田花子","2026-06-15",{windowDays:90},{}).length,1);
});

test("一覧：迎えた方・もうすぐの方・おすすめのプレゼント", ()=>{
  const payments=[
    {id:1,patient_name:"山田 花子",payment_date:"2026-01-01"},
    {id:2,patient_name:"山田　花子",payment_date:"2026-03-01"},
    {id:3,patient_name:"鈴木 一郎",payment_date:"2026-01-15"},
    {id:4,patient_name:"返金 さん",payment_date:"2026-01-01",is_refund:true},
  ];
  const byKey=CL.visitsByPatient(payments,[]);
  const r=M.lists(byKey,"2026-04-12",{gifts:{d100:"ドリンク"}},{});
  assert.deepEqual(plain(r.pending.map(x=>[x.key,x.milestone.id,x.gift])),[["山田花子","d100","ドリンク"]]);
  assert.equal(r.pending[0].visitCount,2);
  assert.deepEqual(plain(r.soon.map(x=>[x.key,x.milestone.id,x.when])),[["鈴木一郎","d100","12日後"]]);
  assert.equal(r.all.length,2);
});

test("お渡しした記録の一覧（新しい順）", ()=>{
  const r=M.lists({}, "2026-04-12",{},{"山田花子|d100":{date:"2026-04-10",gift:"ドリンク",name:"山田 花子"},"鈴木一郎|v10":{date:"2026-04-11",gift:"タオル"}});
  assert.deepEqual(plain(r.given.map(x=>[x.key,x.id,x.label])),[["鈴木一郎","v10","来院10回目"],["山田花子","d100","100日目"]]);
});

test("設定の読み込み：おかしな値は直す", ()=>{
  const r=M.normRules({days:["365","100","abc",100,-5],visits:[],windowDays:"x"});
  assert.deepEqual(plain([...r.days]),[100,365]);
  assert.deepEqual(plain([...r.visits]),[]);
  assert.equal(r.windowDays,60);
  assert.deepEqual(plain([...M.normRules(null).days]),[100,200,500]);
  assert.deepEqual(plain([...M.normRules(null).years]),[1,2,3,5,10]);
});

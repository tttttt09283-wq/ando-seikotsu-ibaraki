// 患者様と院の「節目」（関わって何日目・何回目の来院）の計算（画面から切り離した関数。テストは test/milestone.test.js）
// 1日目＝はじめて来院した日（会計のある日。返金・練習は除く。churn-logic.js の visitsByPatient の来院を使う）
// 節目の種類：
//   日数（例：100日目）              … 1日目から数えてその日になった日に達成
//   周年（例：1周年）                … はじめて来院した日の翌年の同じ日（2/29は2/28）に達成
//   来院回数（例：10回目）            … その回数目の来院の日に達成
// プレゼントの記録は共有設定「milestone_gifts」：{"患者キー|節目ID": {date, by, gift, name}}
(function(root){
  const DAY=86400000;
  const addDays=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*DAY).toISOString().slice(0,10);
  // n年後の同じ日（2/29 → 2/28）
  function addYears(d,n){
    const [y,m,dd]=d.split("-").map(Number);
    const last=new Date(Date.UTC(y+n,m,0)).getUTCDate();
    return new Date(Date.UTC(y+n,m-1,Math.min(dd,last))).toISOString().slice(0,10);
  }
  const daysBetween=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/DAY);

  const DEFAULT_RULES={
    days:[100,200,500],             // 100日目・200日目・500日目
    years:[1,2,3,5,10],             // 1周年・2周年・3周年・5周年・10周年
    visits:[10,30,50,100],          // 来院10回目・30回目・50回目・100回目
    windowDays:60,                  // 達成してからこの日数のあいだは「まだお渡ししていない方」に出す
    soonDays:14,                    // この日数以内に節目を迎える方を「もうすぐ」に出す
    gifts:{},                       // 節目ID → おすすめのプレゼント（例：{"d100":"ドリンク"}）
  };
  const toInts=a=>[...new Set((Array.isArray(a)?a:[]).map(x=>parseInt(x,10)).filter(n=>Number.isFinite(n)&&n>0&&n<=100000))].sort((x,y)=>x-y);
  function normRules(r){
    const v=r&&typeof r==="object"?r:{};
    const int=(x,d)=>{ const n=parseInt(x,10); return Number.isFinite(n)&&n>=0&&n<=3650?n:d; };
    return {
      days:Array.isArray(v.days)?toInts(v.days):DEFAULT_RULES.days.slice(),
      years:Array.isArray(v.years)?toInts(v.years).filter(n=>n<=100):DEFAULT_RULES.years.slice(),
      visits:Array.isArray(v.visits)?toInts(v.visits):DEFAULT_RULES.visits.slice(),
      windowDays:int(v.windowDays,DEFAULT_RULES.windowDays),
      soonDays:int(v.soonDays,DEFAULT_RULES.soonDays),
      gifts:v.gifts&&typeof v.gifts==="object"?{...v.gifts}:{},
    };
  }
  // 節目の名前
  function labelOf(id){
    const n=parseInt(String(id).slice(1),10);
    if(String(id)[0]==="v") return `来院${n}回目`;
    if(String(id)[0]==="y") return `${n}周年`;
    return `${n}日目`;
  }
  // 1人分（visits：日付順の [{date}]）。today 時点の 何日目・来院回数・達成した節目・次の節目
  function forPatient(visits,today,rules){
    const R=normRules(rules);
    const v=(visits||[]).filter(x=>x&&x.date&&x.date<=today);
    if(!v.length) return null;
    const first=v[0].date;
    const dayNo=daysBetween(first,today)+1;
    const all=[];
    R.days.forEach(n=>all.push({id:"d"+n,kind:"days",n,label:labelOf("d"+n),date:addDays(first,n-1)}));
    R.years.forEach(n=>all.push({id:"y"+n,kind:"days",n:daysBetween(first,addYears(first,n))+1,label:labelOf("y"+n),date:addYears(first,n)}));
    R.visits.forEach(n=>all.push({id:"v"+n,kind:"visits",n,label:labelOf("v"+n),date:v[n-1]?v[n-1].date:null}));
    const reached=all.filter(m=>m.date&&m.date<=today).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.kind<b.kind?-1:1));
    // 次の節目：日数は日付がわかる。回数はあと何回か
    const nextDays=all.filter(m=>m.kind==="days"&&m.date>today).sort((a,b)=>a.n-b.n)[0]||null;
    const nextVisits=all.filter(m=>m.kind==="visits"&&!m.date).sort((a,b)=>a.n-b.n)[0]||null;
    return {first,dayNo,visitCount:v.length,lastVisit:v[v.length-1].date,reached,
      nextDays:nextDays?{...nextDays,inDays:daysBetween(today,nextDays.date)}:null,
      nextVisits:nextVisits?{...nextVisits,left:nextVisits.n-v.length}:null};
  }
  const giftKey=(key,id)=>`${key}|${id}`;
  // まだお渡ししていない節目（達成から windowDays 以内）。新しい順
  function pendingFor(info,key,today,rules,gifts){
    if(!info) return [];
    const R=normRules(rules), g=gifts||{};
    const from=addDays(today,-R.windowDays);
    return info.reached.filter(m=>m.date>=from&&!g[giftKey(key,m.id)]).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:0);
  }
  // 一覧（byKey は ChurnLogic.visitsByPatient の結果）
  //   pending：節目を迎えた・まだお渡ししていない方
  //   soon：soonDays 以内に日数の節目／あと1回で回数の節目を迎える方
  //   given：お渡しした記録（新しい順）
  function lists(byKey,today,rules,gifts){
    const R=normRules(rules), g=gifts||{};
    const pending=[], soon=[], all=[];
    Object.values(byKey||{}).forEach(e=>{
      const info=forPatient(e.visits,today,R);
      if(!info) return;
      const row={key:e.key,name:e.name,phone:e.phone||"",...info,staffId:(e.visits[e.visits.length-1]||{}).staffId||null,store:(e.visits[e.visits.length-1]||{}).store||null};
      all.push(row);
      pendingFor(info,e.key,today,R,g).forEach(m=>pending.push({...row,milestone:m,gift:R.gifts[m.id]||""}));
      if(info.nextDays&&info.nextDays.inDays<=R.soonDays) soon.push({...row,milestone:info.nextDays,gift:R.gifts[info.nextDays.id]||"",when:`${info.nextDays.inDays}日後`});
      if(info.nextVisits&&info.nextVisits.left===1) soon.push({...row,milestone:info.nextVisits,gift:R.gifts[info.nextVisits.id]||"",when:"次の来院"});
    });
    pending.sort((a,b)=>a.milestone.date<b.milestone.date?1:a.milestone.date>b.milestone.date?-1:0);
    soon.sort((a,b)=>(a.milestone.date||"9999")<(b.milestone.date||"9999")?-1:1);
    const given=Object.entries(g).map(([k,x])=>{ const i=k.lastIndexOf("|"); return {key:k.slice(0,i),id:k.slice(i+1),label:labelOf(k.slice(i+1)),...x}; })
      .sort((a,b)=>String(a.date)<String(b.date)?1:String(a.date)>String(b.date)?-1:0);
    return {pending,soon,given,all};
  }
  const api={DEFAULT_RULES,normRules,labelOf,forPatient,pendingFor,lists,giftKey,addDays,addYears,daysBetween};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  root.MilestoneLogic=api;
})(typeof window!=="undefined"?window:globalThis);

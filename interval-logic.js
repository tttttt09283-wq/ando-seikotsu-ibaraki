// 通院間隔の分析と、離反しそうな方（対象者）の一覧。画面から切り離した関数。テストは test/interval.test.js
// ・目安の間隔＝その月の日数 ÷ 平均通院回数（月次KPIの「平均通院回数」）。例：31日 ÷ 4.1回 → 8日
// ・対象者＝最後の来院から「目安の間隔」以上あいていて、次の予約が無い方
// ・間隔の分布＝来院と来院のあいだの日数（戻ってきた方）と、いまその日数あいている方（まだ戻っていない方）
// byKey は ChurnLogic.visitsByPatient の結果（患者ごとの来院・日付順）
(function(root){
  const norm=s=>String(s||"").replace(/[\s　]/g,"");
  const DAY=86400000;
  const daysBetween=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/DAY);
  const daysInMonth=ym=>{ const [y,m]=ym.split("-").map(Number); return new Date(Date.UTC(y,m,0)).getUTCDate(); };
  const BANDS=[
    {id:"1-3",label:"1〜3日",min:1,max:3},{id:"4-7",label:"4〜7日",min:4,max:7},{id:"8-10",label:"8〜10日",min:8,max:10},
    {id:"11-14",label:"11〜14日",min:11,max:14},{id:"15-21",label:"15〜21日",min:15,max:21},{id:"22-30",label:"22〜30日",min:22,max:30},
    {id:"31-60",label:"31〜60日",min:31,max:60},{id:"61+",label:"61日以上",min:61,max:null},
  ];
  const bandOf=d=>BANDS.find(b=>d>=b.min&&(b.max==null||d<=b.max))||null;

  // 目安の間隔（日）。平均通院回数が無いときは null
  function thresholdDays(monthDays,avgVisits){
    if(!avgVisits||!(avgVisits>0)||!monthDays) return null;
    return Math.max(1,Math.round(monthDays/avgVisits));
  }

  // 本人の平均の間隔（最初〜最後の来院の日数 ÷ （来院回数−1））。2回未満は null
  function ownGap(visits){
    if(!visits||visits.length<2) return null;
    return daysBetween(visits[0].date,visits[visits.length-1].date)/(visits.length-1);
  }

  // 次の予約（今日より後・キャンセル除く）
  function nextBookings(bookings,today,opts){
    const o=opts||{}, next={};
    (bookings||[]).forEach(b=>{
      if(!b||b.cancelled||b.is_training||!b.date||b.date<=today) return;
      if(o.storeId!=null&&(b.store_id||o.firstStoreId||1)!==o.storeId) return;
      const k=norm(b.patient_name); if(!k) return;
      if(!next[k]||b.date<next[k]) next[k]=b.date;
    });
    return next;
  }

  // 間隔の分布。from〜to に「次の来院」があった間隔を数える（再診までの日数）。
  // open＝いま最後の来院からその日数あいていて、次の予約が無い方（まだ戻っていない）
  function gapHistogram(byKey,{from,to,today,next}){
    const rows=BANDS.map(b=>({...b,back:0,open:0}));
    const gaps=[];
    Object.values(byKey||{}).forEach(e=>{
      e.visits.forEach((v,i)=>{
        if(i===0) return;
        if((from&&v.date<from)||(to&&v.date>to)) return;
        const d=daysBetween(e.visits[i-1].date,v.date); if(d<1) return;
        gaps.push(d); const b=bandOf(d); rows[BANDS.indexOf(b)].back++;
      });
      const last=e.visits[e.visits.length-1];
      if(last&&today&&!(next&&next[e.key])){ const d=daysBetween(last.date,today); const b=d>=1?bandOf(d):null; if(b) rows[BANDS.indexOf(b)].open++; }
    });
    const total=gaps.length;
    let cum=0;
    rows.forEach(r=>{ cum+=r.back; r.pct=total?r.back/total:null; r.cumPct=total?cum/total:null; });
    gaps.sort((a,b)=>a-b);
    const q=p=>total?gaps[Math.min(total-1,Math.floor(p*total))]:null;
    const atLeast=d=>total?gaps.filter(g=>g>=d).length/total:null;
    return {atLeast,rows,total,median:q(0.5),p80:q(0.8),p90:q(0.9),avg:total?gaps.reduce((a,b)=>a+b,0)/total:null};
  }

  // 対象者：最後の来院から threshold 日以上で maxDays 日以下、次の予約が無い方
  function targets(byKey,{today,threshold,maxDays,next}){
    if(!threshold) return [];
    return Object.values(byKey||{}).map(e=>{
      const last=e.visits[e.visits.length-1]; if(!last) return null;
      const days=daysBetween(last.date,today);
      if(days<threshold||(maxDays!=null&&days>maxDays)||(next&&next[e.key])) return null;
      const own=ownGap(e.visits);
      return {key:e.key,name:e.name,phone:e.phone||"",lastVisit:last.date,days,visits:e.visits.length,staffId:last.staffId,store:last.store,
        ownGap:own,over:days-threshold,ownRatio:own?days/own:null,churned:days>=31};
    }).filter(Boolean).sort((a,b)=>a.days-b.days||a.name.localeCompare(b.name,"ja"));
  }

  // 患者様ごと・月ごとの来院回数（来院＝会計のある日。同じ日は1回）。months は "YYYY-MM" の配列
  // 返す行：{key,name,phone,counts:{月:回数},total,activeMonths,avg（来た月だけの平均）,first,last,staffId}
  // dist：月ごとの「1回の人・2回…・TOP回以上」の人数（b1〜bTOP。TOP は opt.top、既定 8）
  function monthlyCounts(byKey,months,opt){
    const top=(opt&&opt.top)||8;
    const set=new Set(months||[]);
    const rows=[];
    Object.values(byKey||{}).forEach(e=>{
      const counts={}; let total=0, lastV=null;
      e.visits.forEach(v=>{ const m=v.date.slice(0,7); if(!set.has(m)) return; counts[m]=(counts[m]||0)+1; total++; lastV=v; });
      if(!total) return;
      const active=Object.keys(counts).length;
      rows.push({key:e.key,name:e.name,phone:e.phone||"",counts,total,activeMonths:active,avg:total/active,perMonth:total/(months.length||1),
        first:e.visits[0].date,last:e.visits[e.visits.length-1].date,staffId:lastV.staffId,store:lastV.store});
    });
    const dist={};
    (months||[]).forEach(m=>{ const d=dist[m]={people:0,visits:0,top};
      for(let i=1;i<=top;i++) d["b"+i]=0;
      rows.forEach(r=>{ const c=r.counts[m]||0; if(!c) return; d.people++; d.visits+=c; d["b"+Math.min(top,c)]++; });
      d.avg=d.people?d.visits/d.people:null; });
    return {rows,dist};
  }

  // 予約なしリスト：来院（会計）があって、今日より後の予約が無い方（今日の予約でまだお会計前の方も「予約あり」）。days＝最後の来院から今日までの日数
  // 予約一覧（bookings）があれば、最後の来院のメニューと、その方の来院前のキャンセル数も付ける
  const NOBOOK_BANDS=[
    {id:"d0",label:"今日・昨日",min:0,max:1},{id:"d2",label:"2〜7日",min:2,max:7},{id:"d8",label:"8〜14日",min:8,max:14},
    {id:"d15",label:"15〜30日",min:15,max:30},{id:"d31",label:"31〜60日",min:31,max:60},{id:"d61",label:"61〜90日",min:61,max:90},
    {id:"d91",label:"91〜180日",min:91,max:180},{id:"d181",label:"181日以上",min:181,max:null},
  ];
  function noBookingList(byKey,{today,next,bookings}){
    const lastBk={};
    (bookings||[]).forEach(b=>{ if(!b||b.cancelled||!b.date||b.date>today) return; const k=norm(b.patient_name); if(!k) return; if(!lastBk[k]||b.date>lastBk[k].date||(b.date===lastBk[k].date&&String(b.time||"")>String(lastBk[k].time||""))) lastBk[k]=b; });
    const todayBooked={};
    (bookings||[]).forEach(b=>{ if(b&&!b.cancelled&&!b.is_training&&b.date===today){ const k=norm(b.patient_name); if(k) todayBooked[k]=true; } });
    const rows=[];
    Object.values(byKey||{}).forEach(e=>{
      if(!e.visits.length||(next||{})[e.key]) return;
      const last=e.visits[e.visits.length-1];
      if(last.date>today) return;
      if(todayBooked[e.key]&&last.date<today) return; // 今日の予約があって、まだお会計前＝予約あり
      const days=daysBetween(last.date,today);
      const band=NOBOOK_BANDS.find(b=>days>=b.min&&(b.max==null||days<=b.max));
      const lb=lastBk[e.key];
      rows.push({key:e.key,name:e.name,phone:e.phone||(lb&&lb.phone)||"",lastVisit:last.date,days,band:band&&band.id,visits:e.visits.length,
        first:e.visits[0].date,staffId:last.staffId,store:last.store,menu:lb&&lb.date===last.date?(lb.menu||""):""});
    });
    rows.sort((a,b)=>a.days-b.days||a.name.localeCompare(b.name,"ja"));
    return rows;
  }

  const api={noBookingList,NOBOOK_BANDS,monthlyCounts,BANDS,bandOf,daysBetween,daysInMonth,thresholdDays,ownGap,nextBookings,gapHistogram,targets};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  root.IntervalLogic=api;
})(typeof window!=="undefined"?window:globalThis);

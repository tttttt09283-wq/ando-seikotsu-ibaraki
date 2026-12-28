// 患者様1人の数値（患者管理の「📊 数値分析」）。画面から切り離した関数。テストは test/patient-stats.test.js
// ・来院＝会計のある日（同じ日は1回。返金・練習は数えない）
// ・支払合計＝窓口でいただいた金額の合計から返金を引いたもの
// ・LTV＝支払合計＋保険請求（見込み：柔整・鍼灸の請求する来院 × SalesReport.CLAIM_PER_VISIT。鍼灸の償還払いは請求しない）
// ・自費の内訳＝会計の自費項目（jifee_items）を種類ごとに。項目が無い自費は「その他の自費」
// ・家族＝同じ電話番号の方（自動）＋手で登録した方
(function(root){
  const norm=s=>String(s||"").replace(/[\s　]/g,"");
  const digits=s=>String(s||"").replace(/\D/g,"");
  const DAY=86400000;
  const daysBetween=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/DAY);
  // 自費の種類（上から順に当てはめる）
  const JIFEE_KINDS=[
    {id:"pass",label:"フリーパス",re:/フリーパス|FP/i},
    {id:"ticket",label:"回数券",re:/回券|回数券/},
    {id:"beauty",label:"美容鍼",re:/美容鍼/},
    {id:"sixpad",label:"SIXPAD・EMS",re:/SIXPAD|EMS|シックスパッド/i},
    {id:"nail",label:"巻き爪",re:/巻き爪/},
    {id:"slim",label:"痩身",re:/痩身|ダイエット/},
    {id:"acu",label:"鍼灸（自費）",re:/鍼|灸/},
    {id:"jibai",label:"自賠責・労災",re:/自賠|労災/},
    {id:"karte",label:"カルテ管理料",re:/カルテ管理料/},
  ];
  function jifeeKind(label,isGoods){
    const l=String(label||"");
    if(isGoods&&isGoods(l)) return {id:"goods",label:"物販"};
    return JIFEE_KINDS.find(k=>k.re.test(l))||{id:"other",label:"その他の自費"};
  }

  // pays：その方の会計（返金の行も含む）。opt：{today,SalesReport,mark,bookings(その方の予約)}
  function stats(pays,opt){
    const o=opt||{}, SR=o.SalesReport||root.SalesReport||null;
    const claimPer=(SR&&SR.CLAIM_PER_VISIT)||{ju:1000,acu:1000};
    const isGoods=SR&&SR.isGoods;
    const list=(pays||[]).filter(p=>p&&!p.is_training&&p.payment_date);
    const real=list.filter(p=>!p.is_refund), refunds=list.filter(p=>p.is_refund);
    // 来院（同じ日は1回）
    const byDate={};
    real.forEach(p=>{ (byDate[p.payment_date]=byDate[p.payment_date]||[]).push(p); });
    const dates=Object.keys(byDate).sort();
    let juVisits=0, acuVisits=0, acuClaimVisits=0, jifeeVisits=0;
    dates.forEach(d=>{
      const ps=byDate[d];
      const dep=ps.map(p=>SR?SR.insuranceDepts(p):{ju:(Number(p.insurance_amount)||0)>0,acu:false});
      if(dep.some(x=>x.ju)) juVisits++;
      if(dep.some(x=>x.acu)){ acuVisits++; if(ps.some((p,i)=>dep[i].acu&&!p.acu_reimburse)) acuClaimVisits++; }
      if(ps.some(p=>(Number(p.jifee_amount)||0)>0)) jifeeVisits++;
    });
    const sum=(a,f)=>a.reduce((s,p)=>s+(Number(p[f])||0),0);
    const paidGross=sum(real,"total_amount");
    const refundTotal=-Math.abs(sum(refunds,"total_amount")); // 返金はマイナス
    const paid=paidGross+refundTotal;
    const insurancePaid=sum(real,"insurance_amount");
    const jifeePaid=sum(real,"jifee_amount");
    const claimJu=juVisits*claimPer.ju, claimAcu=acuClaimVisits*claimPer.acu;
    const ltv=paid+claimJu+claimAcu;
    // 自費の内訳
    const kinds={};
    const addKind=(k,amount,label)=>{ const r=kinds[k.id]=kinds[k.id]||{id:k.id,label:k.label,amount:0,count:0,items:{}}; r.amount+=amount; r.count++; if(label) r.items[label]=(r.items[label]||0)+amount; };
    real.forEach(p=>{
      const items=Array.isArray(p.jifee_items)?p.jifee_items.filter(Boolean):[];
      let itemSum=0;
      items.forEach(i=>{ const a=Number(i.amount)||0; if(!a) return; itemSum+=a; addKind(jifeeKind(i.label,isGoods),a,String(i.label||"").trim()); });
      const rest=(Number(p.jifee_amount)||0)-itemSum;
      if(rest>0) addKind({id:"other",label:"その他の自費"},rest,"（項目なし）");
    });
    const jifeeBreakdown=Object.values(kinds).map(k=>({...k,items:Object.entries(k.items).map(([label,amount])=>({label,amount})).sort((a,b)=>b.amount-a.amount)})).sort((a,b)=>b.amount-a.amount);
    // 期間
    const first=dates[0]||null, last=dates[dates.length-1]||null;
    const today=o.today||null;
    const spanDays=first&&last?daysBetween(first,last)+1:0;
    const months=first&&last?((+last.slice(0,4))-(+first.slice(0,4)))*12+(+last.slice(5,7))-(+first.slice(5,7))+1:0;
    const gaps=dates.slice(1).map((d,i)=>daysBetween(dates[i],d));
    const avgGap=gaps.length?gaps.reduce((s,g)=>s+g,0)/gaps.length:null;
    // 予約（キャンセル・次回予約）
    const bks=(o.bookings||[]);
    const cancelled=bks.filter(b=>b.cancelled).length;
    const nextBooking=today?(bks.filter(b=>!b.cancelled&&b.date>today).map(b=>b.date).sort()[0]||null):null;
    // 月ごとの来院・支払
    const byMonth={};
    dates.forEach(d=>{ const m=d.slice(0,7); const r=byMonth[m]=byMonth[m]||{month:m,visits:0,paid:0}; r.visits++; });
    list.forEach(p=>{ const m=p.payment_date.slice(0,7); const r=byMonth[m]=byMonth[m]||{month:m,visits:0,paid:0}; r.paid+=p.is_refund?-Math.abs(Number(p.total_amount)||0):(Number(p.total_amount)||0); });
    return {
      visits:dates.length, juVisits, acuVisits, acuClaimVisits, jifeeVisits,
      paid, paidGross, refundTotal, refundCount:refunds.length, insurancePaid, jifeePaid,
      claimJu, claimAcu, claim:claimJu+claimAcu, ltv,
      perVisit:dates.length?paid/dates.length:null, ltvPerMonth:months?ltv/months:null,
      jifeeBreakdown, first, last, spanDays, months,
      visitsPerMonth:months?dates.length/months:null, avgGap,
      daysSinceLast:today&&last?daysBetween(last,today):null,
      cancelled, nextBooking,
      monthly:Object.values(byMonth).sort((a,b)=>a.month<b.month?-1:1),
    };
  }

  // 家族：同じ電話番号の方（自動）＋手で登録した方（manual：{患者キー:[名前...]}）。自分は除く
  // people：[{name,phone}]（予約から作る。同じ名前は1人）
  function family(name,phone,people,manual){
    const me=norm(name), tel=digits(phone);
    const out={};
    if(tel.length>=10) (people||[]).forEach(p=>{ const k=norm(p.name); if(k&&k!==me&&digits(p.phone)===tel&&!out[k]) out[k]={name:p.name,auto:true,manual:false}; });
    ((manual||{})[me]||[]).forEach(n=>{ const k=norm(n); if(!k||k===me) return; out[k]=out[k]?{...out[k],manual:true}:{name:n,auto:false,manual:true}; });
    return Object.values(out).sort((a,b)=>a.name.localeCompare(b.name,"ja"));
  }
  // 家族の手での登録・解除（両方向に入れる）。manual をコピーして返す
  function linkFamily(manual,a,b,on){
    const m=JSON.parse(JSON.stringify(manual||{}));
    const ka=norm(a), kb=norm(b); if(!ka||!kb||ka===kb) return m;
    const put=(k,n)=>{ const arr=(m[k]||[]).filter(x=>norm(x)!==norm(n)); if(on) arr.push(n); if(arr.length) m[k]=arr; else delete m[k]; };
    put(ka,b); put(kb,a);
    return m;
  }

  const api={stats,family,linkFamily,jifeeKind,JIFEE_KINDS};
  root.PatientStats=api;
})(typeof window!=="undefined"?window:globalThis);

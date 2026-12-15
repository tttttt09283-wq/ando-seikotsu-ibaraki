// 予約分析・サマリーの単価・来院数のカード（全体単価・窓口単価・新規単価・LTV・総人数・新規・再訪・継続・平均通院回数・総来院数・柔整/鍼灸カルテ数）
// 画面から切り離した関数。先月（前の期間）も同じ式で出して比べる。テストは test/stats-kpi.test.js
// bookings：院・スタッフで絞った予約（全期間）、payments：院・スタッフで絞った会計（全期間・返金の行を含む）
(function(root){
  const norm=s=>String(s||"").replace(/[\s　]/g,"");
  const yen=n=>"¥"+Math.round(n||0).toLocaleString("ja-JP");
  const div=(a,b)=>b?a/b:null;
  // 保険の部門（会計の保険区分）。柔整＝手技（保険診療）、鍼灸＝鍼灸併用・鍼灸のみ
  function depts(p){
    const t=String((p&&p.insurance_type)||""), ins=Number(p&&p.insurance_amount)||0;
    const ju=Number(p&&p.ju_insurance_amount)||0, acu=Number(p&&p.acu_insurance_amount)||0;
    return {ju:/手技/.test(t)||(!t&&ins>0)||ju>0, acu:/鍼灸/.test(t)||acu>0};
  }
  function tileKpis({bookings,payments,start,end}){
    const inR=d=>d&&d>=start&&d<=end;
    const bks=(bookings||[]).filter(b=>inR(b.date));
    const pays=(payments||[]).filter(p=>inR(p.payment_date));
    const paidBk=pays.filter(p=>!p.is_refund).length;
    const confirmedBk=bks.filter(b=>!b.cancelled).length;
    const totalSales=pays.reduce((s,p)=>s+(Number(p.total_amount)||0),0);
    const insSales=pays.reduce((s,p)=>s+(Number(p.insurance_amount)||0),0);
    const unique=[...new Set(bks.map(b=>b.patient_name))];
    const firstDate={};
    (bookings||[]).forEach(b=>{ if(b.date&&(!firstDate[b.patient_name]||b.date<firstDate[b.patient_name])) firstDate[b.patient_name]=b.date; });
    const newNames=new Set(unique.filter(n=>inR(firstDate[n])));
    const newCount=newNames.size, revisitCount=unique.length-newCount;
    const bookingById={}; (bookings||[]).forEach(b=>{ bookingById[b.id]=b; });
    const newSales=pays.reduce((s,p)=>{ const b=bookingById[p.booking_id]; return b&&newNames.has(b.patient_name)?s+(Number(p.total_amount)||0):s; },0);
    // カルテ数＝保険の会計があった実人数（柔整・鍼灸。保険診療＋鍼灸併用は両方に数える）
    const ju=new Set(), acu=new Set();
    pays.forEach(p=>{ if(p.is_refund) return; const b=bookingById[p.booking_id]; const k=norm((b&&b.patient_name)||p.patient_name); if(!k) return; const d=depts(p); if(d.ju) ju.add(k); if(d.acu) acu.add(k); });
    // 人の一覧（カードを押すと出す）：名前・この期間の来院回数・最後の来院日
    const visitsOf={}, nameOf={};
    bks.filter(b=>!b.cancelled).forEach(b=>{ const k=norm(b.patient_name); nameOf[k]=nameOf[k]||b.patient_name; const x=visitsOf[k]=visitsOf[k]||{n:0,last:""}; x.n++; if(b.date>x.last) x.last=b.date; });
    unique.forEach(n=>{ const k=norm(n); nameOf[k]=nameOf[k]||n; });
    const person=k=>({name:nameOf[k]||k,visits:(visitsOf[k]||{}).n||0,last:(visitsOf[k]||{}).last||"",first:firstDate[nameOf[k]]||""});
    const byName=(a,b)=>String(a.name).localeCompare(String(b.name),"ja");
    const keysOf=list=>[...new Set(list.map(norm))];
    const lists={
      totalUnique:keysOf(unique).map(person).sort(byName),
      newCount:keysOf([...newNames]).map(person).sort(byName),
      revisitCount:keysOf(unique.filter(n=>!newNames.has(n))).map(person).sort(byName),
      juKarte:[...ju].map(person).sort(byName),
      acuKarte:[...acu].map(person).sort(byName),
    };
    const v={totalSales,insSales,paidBk,confirmedBk,totalUnique:unique.length,newCount,revisitCount,newSales,
      continued:Math.max(0,confirmedBk-newCount),juKarte:ju.size,acuKarte:acu.size,lists};
    v.allUnit=div(totalSales,paidBk); v.windowUnit=div(insSales,paidBk); v.newUnit=div(newSales,newCount);
    v.ltv=div(totalSales,unique.length); v.avgVisits=div(confirmedBk,unique.length);
    return v;
  }
  // カードの並び（表示名・値・書式・計算式）
  const TILES=[
    {key:"allUnit",label:"全体単価",fmt:"yen",fx:v=>`売上 ${yen(v.totalSales)} ÷ 会計件数 ${v.paidBk}件`},
    {key:"windowUnit",label:"窓口単価",fmt:"yen",fx:v=>`保険の窓口負担 ${yen(v.insSales)} ÷ 会計件数 ${v.paidBk}件`},
    {key:"newUnit",label:"新規単価",fmt:"yen",fx:v=>`新規の方の売上 ${yen(v.newSales)} ÷ 新規 ${v.newCount}人`},
    {key:"ltv",label:"LTV",fmt:"yen",fx:v=>`売上 ${yen(v.totalSales)} ÷ 総人数 ${v.totalUnique}人`},
    {key:"totalUnique",label:"総人数",fmt:"people",fx:v=>`期間に予約があった実人数（同じ名前は1人）`},
    {key:"newCount",label:"新規来院",fmt:"people",fx:v=>`総人数のうち、初めての予約がこの期間の方`},
    {key:"revisitCount",label:"再訪来院",fmt:"people",fx:v=>`総人数 ${v.totalUnique}人 − 新規 ${v.newCount}人`},
    {key:"juKarte",label:"柔整カルテ数",fmt:"people",fx:v=>`柔整（保険診療）の会計があった実人数`},
    {key:"acuKarte",label:"鍼灸カルテ数",fmt:"people",fx:v=>`鍼灸保険（鍼灸併用・鍼灸のみ）の会計があった実人数`},
    {key:"continued",label:"継続来院（延べ）",fmt:"times",fx:v=>`総来院数 ${v.confirmedBk}回 − 新規 ${v.newCount}人`},
    {key:"avgVisits",label:"平均通院回数",fmt:"times1",fx:v=>`総来院数 ${v.confirmedBk}回 ÷ 総人数 ${v.totalUnique}人`},
    {key:"confirmedBk",label:"総来院数",fmt:"times",fx:v=>`期間の予約のうち、キャンセルを除いた数`},
  ];
  function fmtTile(fmt,x){
    if(x==null) return "—";
    if(fmt==="yen") return yen(x);
    if(fmt==="people") return Math.round(x)+"人";
    if(fmt==="times1") return (Math.round(x*10)/10).toFixed(1)+"回";
    if(fmt==="pct") return (x*100).toFixed(1)+"%";
    return Math.round(x)+"回";
  }
  // 1か月前の同じ期間（日は月末に丸める）
  function shiftMonth(ymd,n){
    const [y,m,d]=ymd.split("-").map(Number);
    const last=new Date(Date.UTC(y,m-1+n+1,0)).getUTCDate();
    return new Date(Date.UTC(y,m-1+n,Math.min(d,last))).toISOString().slice(0,10);
  }
  function prevRange(start,end){
    const s=shiftMonth(start,-1);
    // 期間の終わりが月末なら、前の月も月末まで
    const [y,m,d]=end.split("-").map(Number);
    const isEom=d===new Date(Date.UTC(y,m,0)).getUTCDate();
    const e=isEom?new Date(Date.UTC(y,m-1,0)).toISOString().slice(0,10):shiftMonth(end,-1);
    return {start:s,end:e};
  }
  // 離反（churn-logic.js と同じ「最後の来院から1か月来なかった方」。1か月たった日＝離反日がこの期間の方）
  // 離反率＝離反数 ÷ 前の期間（1か月前の同じ日付の範囲）に来院した実人数。byKey・events は ChurnLogic.visitsByPatient / churnEvents の結果
  function churnKpis({byKey,events,start,end}){
    const pr=prevRange(start,end);
    const ev=(events||[]).filter(e=>e.churnDate>=start&&e.churnDate<=end);
    const base=new Set();
    Object.values(byKey||{}).forEach(e=>{ if(e.visits.some(v=>v.date>=pr.start&&v.date<=pr.end)) base.add(e.key); });
    return {churn:ev.length,churnBase:base.size,churnRate:base.size?ev.length/base.size:null,churnBack:ev.filter(e=>e.back).length,churnList:ev};
  }
  TILES.push(
    {key:"churn",label:"離反数",fmt:"people",fx:v=>`最後の来院から1か月来なかった方（1か月たった日がこの期間）${v.churnBack!=null?`。うち戻った ${v.churnBack}人`:""}`},
    {key:"churnRate",label:"離反率",fmt:"pct",fx:v=>`離反数 ${v.churn}人 ÷ 前の期間に来院した実人数 ${v.churnBase}人`},
  );
  // 先月との差の「人」：今月だけの方（増えた）・先月だけの方（減った）。名前の空白は同じ人とみなす
  function diffPeople(curList,prevList){
    const key=x=>norm(x&&x.name);
    const ck=new Set((curList||[]).map(key)), pk=new Set((prevList||[]).map(key));
    return {added:(curList||[]).filter(x=>!pk.has(key(x))),removed:(prevList||[]).filter(x=>!ck.has(key(x)))};
  }
  // 純カルテ数の一覧：期間に保険（柔整・鍼灸）の会計があった実人数（両方の方は1人）。院で絞る
  // 1人ずつ：柔整か鍼灸か、期間の来院回数、最後の来院日、最後の担当
  function karteList({bookings,payments,start,end,storeId,firstStoreId}){
    const bookingById={}; (bookings||[]).forEach(b=>{ bookingById[b.id]=b; });
    const m={};
    (payments||[]).forEach(p=>{
      if(!p||p.is_refund||p.is_training||!p.payment_date||p.payment_date<start||p.payment_date>end) return;
      const b=bookingById[p.booking_id]||null;
      if(storeId!=null&&((b&&b.store_id)||firstStoreId||1)!==storeId) return;
      const name=(b&&b.patient_name)||p.patient_name||""; const k=norm(name); if(!k) return;
      const d=depts(p);
      const e=m[k]=m[k]||{key:k,name,phone:(b&&b.phone)||"",ju:false,acu:false,days:new Set(),last:"",staffId:null};
      if(d.ju) e.ju=true; if(d.acu) e.acu=true;
      e.days.add(p.payment_date);
      if(p.payment_date>=e.last){ e.last=p.payment_date; e.staffId=(b&&b.staff_id)||p.staff_id||e.staffId; }
    });
    return Object.values(m).filter(e=>e.ju||e.acu).map(e=>({key:e.key,name:e.name,phone:e.phone,ju:e.ju,acu:e.acu,visits:e.days.size,last:e.last,staffId:e.staffId}))
      .sort((a,b)=>a.last<b.last?1:a.last>b.last?-1:String(a.name).localeCompare(String(b.name),"ja"));
  }
  const api={tileKpis,TILES,fmtTile,prevRange,shiftMonth,churnKpis,diffPeople,karteList};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  root.StatsKpi=api;
})(typeof window!=="undefined"?window:globalThis);

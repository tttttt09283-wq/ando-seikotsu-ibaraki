// 離反の推移・最終来院チェックの計算（画面から切り離した関数。テストは test/churn.test.js）
// 離反＝最後の来院から1か月、通院が無かった方。「1か月たった日」（離反日）の月に1人と数える
//   （月次KPIの「離反数」と同じ数え方。まだ1か月たっていない方は数えない）
// 来院＝会計のある日（返金・練習は除く）。患者様は名前の空白を除いて同じ人とみなす
(function(root){
  const norm=s=>String(s||"").replace(/[\s　]/g,"");
  const DAY=86400000;
  const daysBetween=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/DAY);
  // 1か月後の同じ日（月末は丸める）
  function oneMonthAfter(d){
    const [y,m,dd]=d.split("-").map(Number);
    const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();
    return new Date(Date.UTC(y,m,Math.min(dd,last))).toISOString().slice(0,10);
  }
  const addMonths=(ym,n)=>{ const [y,m]=ym.split("-").map(Number); return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7); };
  function monthsBetween(fromYm,toYm){ const out=[]; let m=fromYm; while(m<=toYm&&out.length<120){ out.push(m); m=addMonths(m,1); } return out; }

  // 患者ごとの来院（日付順）。bookingById があれば担当・院・名前をそこから取る
  function visitsByPatient(payments,bookings,opts){
    const o=opts||{};
    const bookingById={}; (bookings||[]).forEach(b=>{ bookingById[b.id]=b; });
    const byKey={};
    (payments||[]).forEach(p=>{
      if(!p||p.is_refund||p.is_training||!p.payment_date) return;
      const b=bookingById[p.booking_id]||null;
      const store=(b&&b.store_id)||o.firstStoreId||1;
      if(o.storeId!=null&&store!==o.storeId) return;
      const name=(b&&b.patient_name)||p.patient_name||"";
      const key=norm(name); if(!key) return;
      const e=byKey[key]=byKey[key]||{key,name,phone:"",visits:[]};
      if(b&&b.phone&&!e.phone) e.phone=b.phone;
      const vkey=p.booking_id!=null?"b"+p.booking_id:"p"+p.id;
      if(e.visits.some(v=>v.vkey===vkey||v.date===p.payment_date)) return; // 同じ日は1回
      e.visits.push({vkey,date:p.payment_date,staffId:(b&&b.staff_id)||p.staff_id||null,store});
    });
    Object.values(byKey).forEach(e=>e.visits.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0));
    return byKey;
  }

  // 離反の一覧（患者×その来院）。back＝あとで戻ってきた日（戻っていなければ null）
  function churnEvents(byKey,today){
    const out=[];
    Object.values(byKey).forEach(e=>{
      e.visits.forEach((v,i)=>{
        const next=e.visits[i+1]?e.visits[i+1].date:null;
        const t=oneMonthAfter(v.date);
        if(t>today) return;              // まだ1か月たっていない
        if(next&&next<=t) return;        // 1か月以内に来ている
        out.push({key:e.key,name:e.name,lastVisit:v.date,churnDate:t,staffId:v.staffId,store:v.store,visitsBefore:i+1,back:next});
      });
    });
    return out.sort((a,b)=>a.churnDate<b.churnDate?-1:a.churnDate>b.churnDate?1:0);
  }

  // 期間（from〜to の月）の月ごとの推移：離反数・離反率（前の月の実人数に対して）・その後戻った人
  function monthlyChurn(byKey,today,fromYm,toYm){
    const events=churnEvents(byKey,today);
    const peopleByMonth={};
    Object.values(byKey).forEach(e=>e.visits.forEach(v=>{ const m=v.date.slice(0,7); (peopleByMonth[m]=peopleByMonth[m]||new Set()).add(e.key); }));
    return monthsBetween(fromYm,toYm).map(m=>{
      const ev=events.filter(x=>x.churnDate.slice(0,7)===m);
      const base=(peopleByMonth[addMonths(m,-1)]||new Set()).size;
      const people=(peopleByMonth[m]||new Set()).size;
      const back=ev.filter(x=>x.back).length;
      return {month:m,churn:ev.length,base,people,rate:base?ev.length/base:null,back,backRate:ev.length?back/ev.length:null,
        future:m>today.slice(0,7),partial:m===today.slice(0,7)};
    });
  }

  // 担当別（最後に来院したときの担当）
  function churnByStaff(events){
    const m={};
    events.forEach(x=>{ const k=x.staffId==null?"":String(x.staffId); const r=m[k]=m[k]||{staffId:x.staffId,churn:0,back:0}; r.churn++; if(x.back) r.back++; });
    return Object.values(m).sort((a,b)=>b.churn-a.churn);
  }

  // 最終来院チェック：いま来ていない方を、最後の来院からの日数で分ける
  // bands：[{id,min,max}]（max は含む。null は上限なし）。次の予約がある方は hasNext
  const LAST_VISIT_BANDS=[
    {id:"d20",label:"20日以上",min:20,max:59},
    {id:"d60",label:"60日以上",min:60,max:89},
    {id:"d90",label:"90日以上",min:90,max:null},
  ];
  function lastVisitCheck(byKey,bookings,today,opts){
    const o=opts||{};
    const bands=o.bands||LAST_VISIT_BANDS;
    const next={};
    (bookings||[]).forEach(b=>{
      if(!b||b.cancelled||b.is_training||!b.date||b.date<=today) return;
      if(o.storeId!=null&&(b.store_id||o.firstStoreId||1)!==o.storeId) return;
      const k=norm(b.patient_name); if(!k) return;
      if(!next[k]||b.date<next[k]) next[k]=b.date;
    });
    const rows=Object.values(byKey).map(e=>{
      const last=e.visits[e.visits.length-1]; if(!last) return null;
      const days=daysBetween(last.date,today);
      const band=bands.find(b=>days>=b.min&&(b.max==null||days<=b.max));
      return {key:e.key,name:e.name,phone:e.phone,lastVisit:last.date,days,staffId:last.staffId,store:last.store,visits:e.visits.length,
        firstVisit:e.visits[0].date,next:next[e.key]||null,band:band?band.id:null};
    }).filter(Boolean);
    const out={};
    bands.forEach(b=>{ out[b.id]=rows.filter(r=>r.band===b.id).sort((a,b2)=>b2.days-a.days||a.name.localeCompare(b2.name)); });
    return {bands,byBand:out,all:rows};
  }

  // カレンダーの上に出す「フォローが必要な方」
  // ・cancelled：キャンセルした予約（予約日が今日から cancelDays（14）日前〜先）のあと、次の予約が無く、来院もしていない方
  // ・noVisit：最後の来院から minDays〜maxDays 日、来院が無く、次の予約も無い方
  function followCandidates({payments,bookings,today,storeId,firstStoreId,cancelDays=14,minDays=20,maxDays=30}){
    const byKey=visitsByPatient(payments,bookings,{storeId,firstStoreId});
    const inStore=b=>storeId==null||(b.store_id||firstStoreId||1)===storeId;
    const next={}, cancels={};
    const from=new Date(Date.parse(today+"T00:00:00Z")-cancelDays*DAY).toISOString().slice(0,10);
    (bookings||[]).forEach(b=>{
      if(!b||b.is_training||!b.date||!inStore(b)) return;
      const k=norm(b.patient_name); if(!k) return;
      if(!b.cancelled&&b.date>=today){ if(!next[k]||b.date<next[k]) next[k]=b.date; return; }
      if(b.cancelled&&b.date>=from){ const c=cancels[k]; if(!c||b.date>c.date) cancels[k]=b; }
    });
    const lastOf=k=>{ const e=byKey[k]; return e&&e.visits.length?e.visits[e.visits.length-1]:null; };
    const cancelled=Object.entries(cancels).filter(([k,b])=>{
      if(next[k]) return false;
      const last=lastOf(k);
      return !(last&&last.date>=b.date);      // キャンセルのあとに来院していたら外す
    }).map(([k,b])=>{ const last=lastOf(k); return {key:k,name:b.patient_name,phone:b.phone||(byKey[k]&&byKey[k].phone)||"",
      cancelDate:b.date,cancelTime:b.time||"",cancelReason:b.cancel_reason||"",viaLine:!!b.cancelled_via_line,staffId:b.staff_id||null,
      lastVisit:last?last.date:null,visits:byKey[k]?byKey[k].visits.length:0}; })
      .sort((a,b)=>a.cancelDate<b.cancelDate?1:a.cancelDate>b.cancelDate?-1:0);
    const noVisit=Object.values(byKey).map(e=>{
      const last=e.visits[e.visits.length-1]; if(!last) return null;
      const days=daysBetween(last.date,today);
      if(days<minDays||days>maxDays||next[e.key]) return null;
      return {key:e.key,name:e.name,phone:e.phone,lastVisit:last.date,days,staffId:last.staffId,visits:e.visits.length};
    }).filter(Boolean).sort((a,b)=>b.days-a.days);
    return {cancelled,noVisit};
  }

  const api={oneMonthAfter,addMonths,monthsBetween,visitsByPatient,churnEvents,monthlyChurn,churnByStaff,LAST_VISIT_BANDS,lastVisitCheck,followCandidates,daysBetween};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  root.ChurnLogic=api;
})(typeof window!=="undefined"?window:globalThis);

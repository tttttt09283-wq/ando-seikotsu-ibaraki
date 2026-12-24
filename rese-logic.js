// レセ（療養費の申請書）を今月もらったかどうか。管理画面のカレンダー・予約の詳細と、会計画面（pos.html）で共通。テストは test/rese.test.js
// ・いるレセ：その月の会計の保険区分で決める（手技＝柔整レセ、鍼灸＝鍼灸レセ。「手技療法＋鍼灸併用」は2枚）。
//   その月にまだ保険の会計が無いときは、いちばん最近の保険の会計と同じ種類がいると見込む（月の1回目の来院でも出るように）
// ・もらった記録：patient_marks.rese_months（文字の配列）。"YYYY-MM"＝柔整レセ（1枚だけの方はその1枚）、"YYYY-MM:acu"＝鍼灸レセ
//   （前からの「レセ済み」の記録は "YYYY-MM" なので、1枚だけの方はそのまま「済み」）
(function(root){
  function depts(p){
    const t=String((p&&p.insurance_type)||""), ins=Number(p&&p.insurance_amount)||0;
    return {ju:/手技/.test(t)||(!t&&ins>0), acu:/鍼灸/.test(t)};
  }
  const ok=p=>p&&!p.is_refund&&!p.is_training&&p.payment_date;
  function needFor(pays,month){
    const valid=(pays||[]).filter(p=>ok(p)&&p.payment_date.slice(0,7)<=month);
    let ju=false, acu=false, src=null;
    valid.filter(p=>p.payment_date.slice(0,7)===month).forEach(p=>{ const d=depts(p); if(d.ju||d.acu) src="month"; ju=ju||d.ju; acu=acu||d.acu; });
    if(!src){
      const prev=valid.filter(p=>p.payment_date.slice(0,7)<month).sort((a,b)=>a.payment_date<b.payment_date?1:-1).find(p=>{ const d=depts(p); return d.ju||d.acu; });
      if(prev){ const d=depts(prev); ju=d.ju; acu=d.acu; src="prev"; }
    }
    return {ju,acu,both:ju&&acu,src};
  }
  function status(mark,month,need){
    const ms=Array.isArray(mark&&mark.rese_months)?mark.rese_months:[];
    const base=ms.includes(month), acuMark=ms.includes(month+":acu");
    const n=need||{ju:false,acu:false,both:false};
    let juDone=base, acuDone=acuMark;
    if(n.acu&&!n.ju) acuDone=base||acuMark;
    const missing=[]; if(n.ju&&!juDone) missing.push("ju"); if(n.acu&&!acuDone) missing.push("acu");
    return {juDone,acuDone,missing,needed:(n.ju?1:0)+(n.acu?1:0),allDone:(n.ju||n.acu)&&missing.length===0};
  }
  // 済み／未 を切り替えたあとの rese_months
  function toggle(months,month,kind,on,need){
    let ms=(Array.isArray(months)?months:[]).slice();
    const n=need||{};
    const tags=kind==="acu"?(n.acu&&!n.ju?[month,month+":acu"]:[month+":acu"]):[month];
    if(on){ const t=kind==="acu"?month+":acu":month; if(!ms.includes(t)) ms.push(t); }
    else ms=ms.filter(m=>!tags.includes(m));
    return ms.sort();
  }
  const api={depts,needFor,status,toggle};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  root.ReseLogic=api;
})(typeof window!=="undefined"?window:globalThis);

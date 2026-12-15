// イベント企画（クリスマスプレゼントなど）の共通ロジック
// 患者様のページ（christmas.html）と、スタッフの集計画面（core-test.html の「イベント企画」）で同じものを使う。
// 個人情報は扱わない。数えるのは「端末ごとの匿名ID・院・出た特典・選んだ特典・押したボタン・来院で使ったか」だけ。
(function(root){
  // 院の並び順＝画面に出る順。code は URL（/christmas/hirakata など）とデータベースの clinic に入る。
  //   lineUrl：公式LINE（友だち追加のリンク）。lineBasicId（@から始まるID）を入れると、文章入りでトークが開き送信するだけになる。
  //   bookingUrl：Web予約のページ（無い院は空）。codeHead：確認コードの頭の2文字。
  const CLINICS=[
    {code:"hirakata",    name:"枚方本院",   codeHead:"HR", lineBasicId:"", lineUrl:"https://lin.ee/7aHfOAl", bookingUrl:""},
    {code:"taguchiyama", name:"田口山分院", codeHead:"TG", lineBasicId:"", lineUrl:"https://lin.ee/QTaExis", bookingUrl:""},
    {code:"katano",      name:"交野院",     codeHead:"KT", lineBasicId:"", lineUrl:"https://lin.ee/VP7LG1I", bookingUrl:""},
    {code:"ibaraki",     name:"茨木院",     codeHead:"IB", lineBasicId:"", lineUrl:"https://lin.ee/oG4Yspx", bookingUrl:"/booking-ibaraki.html"},
    {code:"tsuda",       name:"津田院",     codeHead:"TD", lineBasicId:"", lineUrl:"https://lin.ee/8RkSbCs", bookingUrl:""},
    {code:"owada",       name:"大和田院",   codeHead:"OW", lineBasicId:"", lineUrl:"https://lin.ee/w57TFnA", bookingUrl:""},
    // 香里園院の公式LINEは未確認。今は予約ページ（booking.html）にあるリンクを仮に入れている
    {code:"kourien",     name:"香里園院",   codeHead:"KR", lineBasicId:"", lineUrl:"https://lin.ee/UmNuuyy", bookingUrl:"/booking.html"},
  ];
  const clinicByCode=c=>CLINICS.find(x=>x.code===c)||null;

  // 企画ごとの特典。weight＝3つの候補に入りやすさ（大きいほど出やすい）
  const CAMPAIGNS={
    xmas2026:{
      id:"xmas2026", name:"2026 クリスマスプレゼント", label:"クリスマスプレゼント", path:"/christmas", expire:"2027年1月31日", offerCount:3,
      shareText:"スマホでサンタさんの袋をタッチすると、プレゼントが3つ出てきて好きなのを1つ選べるよ！中身は開けてからのお楽しみ✨",
      gifts:[
        {key:"ext10",   name:"施術時間 10分延長",    desc:"料金そのままで、施術を10分長くします。",            weight:20, icon:"clock"},
        {key:"off10",   name:"自費メニュー 10%オフ", desc:"自費のメニューが10%オフになります。",              weight:20, icon:"pct"},
        {key:"ems",     name:"EMS 無料",             desc:"電気の刺激で、筋肉をしっかり動かします。",          weight:20, icon:"ems"},
        {key:"beauty",  name:"美容メニュー 無料",    desc:"美容メニューを無料で体験できます。",                weight:10, icon:"beauty"},
        {key:"skeletal",name:"骨格矯正 1回お試し",   desc:"骨格のゆがみを整える施術を1回お試しできます。",      weight:15, icon:"spine"},
        {key:"stretch", name:"ストレッチ 1回お試し", desc:"からだをしっかり伸ばすストレッチを1回お試しできます。", weight:15, icon:"stretch"},
        // ↓ 香里園院だけで出す特典（only の院以外の抽選には入らない）
        {key:"biyoshin", name:"美容鍼 or 美容灸 1回無料", desc:"美容鍼か美容灸のどちらか1つを、1回無料で受けられます。",          weight:0, icon:"acu",     only:["kourien"]},
        {key:"ems1",     name:"EMS 1回無料",             desc:"電気の刺激で、筋肉をしっかり動かします。",          weight:0, icon:"ems",     only:["kourien"]},
        {key:"massage10",name:"延長マッサージ 10分",     desc:"マッサージを10分長くします。",                     weight:1, icon:"clock",   only:["kourien"]},
        {key:"scapula",  name:"肩甲骨はがし 1回お試し", desc:"かたまった肩甲骨まわりをほぐす施術を1回お試しできます。", weight:1, icon:"scapula", only:["kourien"]},
      ],
      // 院ごとの出し方。fixed＝必ず出る特典、pickOne＝この中から1つをランダム（同じ確率）
      clinicOffers:{
        kourien:{ fixed:["biyoshin","ems1"], pickOne:["skeletal","massage10","scapula"] },
      },
    },
    // お正月の運だめし：ルーレットの運勢ごとに、決まった3つの特典から1つ選ぶ（運勢と特典の組み合わせは omikuji.html）
    newyear2027:{
      id:"newyear2027", name:"2027 お正月 運だめし", label:"お正月の運だめし", path:"/omikuji", expire:"2027年2月28日", offerCount:3,
      shareText:"スマホでルーレットを回すと、運勢と特典が出るよ！",
      gifts:[
        {key:"half",    name:"施術1回 半額",      desc:"次回の施術料金が半額になります。",           icon:"ticket"},
        {key:"ext10",   name:"施術時間 10分延長", desc:"料金そのままで、施術を10分長くします。",       icon:"clock"},
        {key:"pelvis",  name:"骨盤チェック 無料", desc:"骨盤のゆがみをくわしく確かめます。",          icon:"pelvis"},
        {key:"posture", name:"姿勢分析 無料",     desc:"写真で姿勢をはかり、結果をお渡しします。",    icon:"posture"},
        {key:"ems",     name:"EMS 無料",          desc:"電気の刺激で、筋肉をしっかり動かします。",     icon:"ems"},
        {key:"stretch", name:"セルフケア指導",    desc:"ご自宅でできるストレッチをお伝えします。",    icon:"stretch"},
      ],
    },
  };
  const giftOf=(campaign,key)=>((CAMPAIGNS[campaign]||{}).gifts||[]).find(g=>g.key===key)||null;

  // 重みつきで、重ならないように n 個えらぶ（rand は 0以上1未満を返す関数）
  function drawOffers(gifts,n,rand){
    rand=rand||Math.random; const pool=gifts.slice(), out=[];
    while(out.length<n&&pool.length){
      const total=pool.reduce((a,g)=>a+g.weight,0); let r=rand()*total, i=0;
      for(;i<pool.length-1;i++){ r-=pool[i].weight; if(r<0) break; }
      out.push(pool[i].key); pool.splice(i,1);
    }
    return out;
  }

  // その院で出す特典を決める。clinicOffers があればその決まりで、無ければ重みつきで n 個
  function drawOffersFor(campaign,clinicCode,rand){
    const c=CAMPAIGNS[campaign]; if(!c) return [];
    const rule=(c.clinicOffers||{})[clinicCode];
    if(rule){
      rand=rand||Math.random;
      const one=rule.pickOne&&rule.pickOne.length?[rule.pickOne[Math.min(rule.pickOne.length-1,Math.floor(rand()*rule.pickOne.length))]]:[];
      return [...rule.fixed,...one];
    }
    const pool=c.gifts.filter(g=>!g.only||g.only.includes(clinicCode));
    return drawOffers(pool.filter(g=>g.weight>0),c.offerCount,rand);
  }

  function makeCode(head,rand){
    rand=rand||Math.random; const cs="ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c="";
    for(let i=0;i<6;i++) c+=cs[Math.floor(rand()*cs.length)];
    return (head||"XM")+c.slice(0,2)+"-"+c.slice(2);
  }

  function lineMessage(clinic,gift,code,label){
    return `あんど整骨院 ${clinic.name}さん、こんにちは。\n${label||"クリスマスプレゼント"}で「${gift.name}」が当たりました！（コード：${code}）\nこの特典を使って予約をお願いします。`;
  }
  // 文章入りでトークを開くURL（ベーシックIDがあるときだけ）。無ければ null
  function lineSendUrl(clinic,message){
    if(!clinic||!clinic.lineBasicId) return null;
    const id=clinic.lineBasicId.startsWith("@")?clinic.lineBasicId:"@"+clinic.lineBasicId;
    return `https://line.me/R/oaMessage/${encodeURIComponent(id)}/?${encodeURIComponent(message)}`;
  }

  const pct=(a,b)=>b>0?a/b:null; // 分母ゼロは null（「—」と表示する）

  // 集計。rows は campaign_draws の行（clinic, offered[], chosen, line_at, booking_at, redeemed_at, created_at）
  function summarize(rows,campaign){
    const gifts=((CAMPAIGNS[campaign]||{}).gifts)||[];
    const emptyClinic=()=>({opened:0,chosen:0,line:0,booking:0,redeemed:0,shared:0,fromShare:0});
    const byClinic={}; CLINICS.forEach(c=>byClinic[c.code]=emptyClinic());
    const byGift={}; gifts.forEach(g=>byGift[g.key]={offered:0,chosen:0,redeemed:0});
    const byDay={}; const byVia={}; const total=emptyClinic();
    for(const r of rows||[]){
      const c=byClinic[r.clinic]||(byClinic[r.clinic]=emptyClinic());
      const add=k=>{ c[k]++; total[k]++; };
      add("opened");
      if(r.chosen) add("chosen");
      if(r.line_at) add("line");
      if(r.booking_at) add("booking");
      if(r.redeemed_at) add("redeemed");
      if(r.shared_at) add("shared");
      if(r.via==="share") add("fromShare");
      const v=r.via||"direct"; byVia[v]=(byVia[v]||0)+1;
      for(const k of r.offered||[]){ (byGift[k]||(byGift[k]={offered:0,chosen:0,redeemed:0})).offered++; }
      if(r.chosen){ const g=byGift[r.chosen]||(byGift[r.chosen]={offered:0,chosen:0,redeemed:0}); g.chosen++; if(r.redeemed_at) g.redeemed++; }
      const d=String(r.created_at||"").slice(0,10); if(d) byDay[d]=(byDay[d]||0)+1;
    }
    const rate=x=>({...x,chooseRate:pct(x.chosen,x.opened),lineRate:pct(x.line,x.chosen),redeemRate:pct(x.redeemed,x.chosen)});
    const clinics=Object.keys(byClinic).map(code=>({code,name:(clinicByCode(code)||{name:code}).name,...rate(byClinic[code])}));
    const giftRows=Object.keys(byGift).map(key=>({key,name:(gifts.find(g=>g.key===key)||{name:key}).name,...byGift[key],
      // 候補に出たうち選ばれた割合＝その特典へのニーズの強さ
      pickRate:pct(byGift[key].chosen,byGift[key].offered)}));
    giftRows.sort((a,b)=>(b.pickRate??-1)-(a.pickRate??-1));
    const days=Object.keys(byDay).sort().map(d=>({date:d,count:byDay[d]}));
    const vias=Object.keys(byVia).map(via=>({via,count:byVia[via]})).sort((a,b)=>b.count-a.count);
    return {total:rate(total),clinics,gifts:giftRows,days,vias};
  }

    // お友達に送る文章（特典の中身は書かない）
  function shareMessage(clinic,campaign){
    const c=CAMPAIGNS[campaign]||{};
    const head=`あんど整骨院 ${clinic?clinic.name:""}で${c.label||"イベント"}をやってるよ🎁`;
    return c.shareText?head+"\n"+c.shareText:head;
  }
  const VIA_LABELS={direct:"直接（院のLINE・QRなど）",share:"お友達からの共有",threads:"Threads",instagram:"Instagram",line:"LINE配信"};
  function viaLabel(v){ return VIA_LABELS[v]||v; }
  function lineShareUrl(text){ return "https://line.me/R/share?text="+encodeURIComponent(text); }
  // URLの ?via= を読む（英数字・-・_ の20文字まで。ほかは無視）
  function viaOf(search){
    const m=/[?&]via=([^&#]*)/.exec(String(search||""));
    let v=""; if(m){ try{ v=decodeURIComponent(m[1].replace(/\+/g," ")); }catch(e){ v=""; } }
    v=v.toLowerCase();
    return /^[a-z0-9_-]{1,20}$/.test(v)?v:null;
  }

  const api={CLINICS,clinicByCode,CAMPAIGNS,giftOf,drawOffers,drawOffersFor,makeCode,lineMessage,lineSendUrl,shareMessage,lineShareUrl,viaOf,viaLabel,summarize,pct};
  if(typeof module!=="undefined"&&module.exports) module.exports=api; else root.CampaignLogic=api;
})(typeof window!=="undefined"?window:globalThis);

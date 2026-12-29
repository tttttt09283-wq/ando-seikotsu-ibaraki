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
    // 香里園院の公式LINEは https://lin.ee/UmNuuyy（予約ページと同じ。院に確認済み）
    {code:"kourien",     name:"香里園院",   codeHead:"KR", lineBasicId:"", lineUrl:"https://lin.ee/UmNuuyy", bookingUrl:"/booking.html", campaignBooking:true},
  ];
  const clinicByCode=c=>CLINICS.find(x=>x.code===c)||null;

  // 企画ごとの特典。weight＝3つの候補に入りやすさ（大きいほど出やすい）
  const CAMPAIGNS={
    xmas2026:{
      id:"xmas2026", name:"2026 クリスマスプレゼント", label:"クリスマスプレゼント", path:"/christmas", expire:"2027年1月31日", offerCount:3,
      // SNSでシェアした投稿のリンクから誰かが来たら、残りの候補からもう1つ選べる院（データベースの campaigns.bonus_clinics と同じにする）
      bonusClinics:["kourien"],
      shareText:"スマホでサンタさんの袋をタッチすると、プレゼントが3つ出てきて好きなのを1つ選べるよ！中身は開けてからのお楽しみ✨",
      // extra：その特典を使う予約で、いつもの施術時間に足す分（予約ページで枠を長く取る）
      gifts:[
        {key:"ext10",   name:"施術時間 10分延長",    desc:"料金そのままで、施術を10分長くします。",            weight:20, icon:"clock", extra:10},
        {key:"off10",   name:"自費メニュー 10%オフ", desc:"自費のメニューが10%オフになります。",              weight:20, icon:"pct"},
        {key:"ems",     name:"EMS 無料",             desc:"電気の刺激で、筋肉をしっかり動かします。",          weight:20, icon:"ems", extra:20},
        {key:"beauty",  name:"美容メニュー 無料",    desc:"美容メニューを無料で体験できます。",                weight:10, icon:"beauty", extra:30},
        {key:"skeletal",name:"骨格矯正 1回お試し",   desc:"骨格のゆがみを整える施術を1回お試しできます。",      weight:15, icon:"spine", extra:10},
        {key:"stretch", name:"ストレッチ 1回お試し", desc:"からだをしっかり伸ばすストレッチを1回お試しできます。", weight:15, icon:"stretch", extra:10},
        // ↓ 香里園院だけで出す特典（only の院以外の抽選には入らない）
        {key:"biyoshin", name:"美容鍼 or 美容灸 1回無料", desc:"美容鍼か美容灸のどちらか1つを、1回無料で受けられます。",          weight:0, icon:"acu",     only:["kourien"], extra:30},
        {key:"ems1",     name:"EMS 1回無料",             desc:"電気の刺激で、筋肉をしっかり動かします。",          weight:0, icon:"ems",     only:["kourien"], extra:20},
        {key:"massage10",name:"延長マッサージ 10分",     desc:"マッサージを10分長くします。",                     weight:1, icon:"clock",   only:["kourien"], extra:10},
        {key:"scapula",  name:"肩甲骨はがし 1回お試し", desc:"かたまった肩甲骨まわりをほぐす施術を1回お試しできます。", weight:1, icon:"scapula", only:["kourien"], extra:10},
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
        {key:"half",    name:"施術1回 半額",      desc:"次回の施術料金が半額になります。",           icon:"ticket", normal:3600, price:1800},
        {key:"ext10",   name:"施術時間 10分延長", desc:"料金そのままで、施術を10分長くします。",       icon:"clock", extra:10, normal:3600, price:0},
        {key:"pelvis",  name:"骨盤チェック 無料", desc:"骨盤のゆがみをくわしく確かめます。",          icon:"pelvis", normal:3600, price:0},
        {key:"posture", name:"姿勢分析 無料",     desc:"写真で姿勢をはかり、結果をお渡しします。",    icon:"posture", normal:3600, price:0},
        {key:"ems",     name:"EMS 無料",          desc:"電気の刺激で、筋肉をしっかり動かします。",     icon:"ems", extra:20, normal:3600, price:0},
        {key:"stretch", name:"セルフケア指導",    desc:"ご自宅でできるストレッチをお伝えします。",    icon:"stretch", normal:3600, price:0},
        // 超大吉（1%・院ごとに1人だけ）にだけ出る特典。super:true
        {key:"freepass3", name:"フリーパス 3ヶ月無料", desc:"姿勢矯正・骨盤矯正・ストレッチが、3ヶ月やり放題になります。", icon:"pass", super:true, normal:38000, price:0},
      ],
    },
  };
  // 特典の「通常〇〇円 → 〇円」「〇〇円分おトク」。normal（通常の税込価格）が無い特典は null
  const yen=n=>Number(n).toLocaleString("ja-JP")+"円";
  const priceOf=g=>{
    if(!g||!(g.normal>0))return null;
    const price=Math.max(0,Number(g.price)||0), save=g.normal-price;
    return {normal:"通常"+yen(g.normal), now:price?yen(price):"0円", save:yen(save)+"分おトク", saveYen:save};
  };
  const maxSaveOf=(campaign,superToo)=>((CAMPAIGNS[campaign]||{}).gifts||[]).filter(g=>superToo||!g.super).reduce((m,g)=>Math.max(m,(priceOf(g)||{saveYen:0}).saveYen),0);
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

  function lineMessage(clinic,gift,code,label,bonusGift){
    const names=bonusGift?`「${gift.name}」と「${bonusGift.name}」`:`「${gift.name}」`;
    // 院の公式LINEに送る文なので、院名のあいさつ（「あんど整骨院 ○○院さん、こんにちは。」）は付けない
    return `${label||"クリスマスプレゼント"}で${names}が当たりました！（コード：${code}）\nこの特典を使って予約をお願いします。`;
  }
  // SNSシェアで2つ目が選べる院か
  function bonusEligible(campaign,clinicCode){ const c=CAMPAIGNS[campaign]; return !!(c&&c.bonusClinics&&c.bonusClinics.includes(clinicCode)); }
  // 2つ目に選べる特典＝候補に出たうち、1つ目以外
  function bonusOptions(offered,chosen){ return (offered||[]).filter(k=>k!==chosen); }
  // Threads の投稿画面を文章入りで開くURL。院の特典つきの投稿なので #PR を付ける（ステマ規制）
  function threadsPostUrl(text){ return "https://www.threads.net/intent/post?text="+encodeURIComponent(text); }
  // 文章入りでトークを開くURL（ベーシックIDがあるときだけ）。無ければ null
  function lineSendUrl(clinic,message){
    if(!clinic||!clinic.lineBasicId) return null;
    const id=clinic.lineBasicId.startsWith("@")?clinic.lineBasicId:"@"+clinic.lineBasicId;
    return `https://line.me/R/oaMessage/${encodeURIComponent(id)}/?${encodeURIComponent(message)}`;
  }

  const pct=(a,b)=>b>0?a/b:null; // 分母ゼロは null（「—」と表示する）

  // 集計。rows は campaign_draws の行（clinic, offered[], chosen, line_at, booking_at, redeemed_at, shared_at, via, ref_code, code, created_at）
  //       visits は campaign_visits の行（clinic, via, visits, first_at）。無ければページを開いた数は null（未取得）
  // booked：予約に残った確認コード（bookedCodesOf で作る）。渡したときだけ「予約できた」を数える
  function summarize(rows,campaign,visits,booked){
    const gifts=((CAMPAIGNS[campaign]||{}).gifts)||[];
    const hasVisits=Array.isArray(visits);
    const bookedSet=Array.isArray(booked)?new Set(booked):null;
    const empty=()=>({visited:hasVisits?0:null,opened:0,chosen:0,line:0,booking:0,booked:bookedSet?0:null,redeemed:0,shared:0,fromShare:0,bonus:0,bonusRedeemed:0});
    const byClinic={}; CLINICS.forEach(c=>byClinic[c.code]=empty());
    const byGift={}; gifts.forEach(g=>byGift[g.key]={offered:0,chosen:0,redeemed:0,bonus:0});
    const byDay={}; const byVia={}; const total=empty();
    const viaRow=v=>byVia[v]||(byVia[v]=empty());
    for(const r of visits||[]){
      const c=byClinic[r.clinic]||(byClinic[r.clinic]=empty());
      c.visited++; total.visited++; viaRow(r.via||"direct").visited++;
    }
    const byCode={};
    for(const r of rows||[]){
      if(r.code) byCode[r.code]=r;
      const c=byClinic[r.clinic]||(byClinic[r.clinic]=empty());
      const vr=viaRow(r.via||"direct");
      const add=k=>{ c[k]++; total[k]++; vr[k]++; };
      add("opened");
      if(r.chosen) add("chosen");
      if(r.line_at) add("line");
      if(r.booking_at) add("booking");
      if(bookedSet&&r.code&&bookedSet.has(r.code)) add("booked");
      if(r.redeemed_at) add("redeemed");
      if(r.shared_at) add("shared");
      if(r.via==="share") add("fromShare");
      if(r.bonus_chosen) add("bonus");
      if(r.bonus_chosen&&r.bonus_redeemed_at) add("bonusRedeemed");
      for(const k of r.offered||[]){ (byGift[k]||(byGift[k]={offered:0,chosen:0,redeemed:0,bonus:0})).offered++; }
      if(r.chosen){ const g=byGift[r.chosen]||(byGift[r.chosen]={offered:0,chosen:0,redeemed:0,bonus:0}); g.chosen++; if(r.redeemed_at) g.redeemed++; }
      if(r.bonus_chosen){ const b=byGift[r.bonus_chosen]||(byGift[r.bonus_chosen]={offered:0,chosen:0,redeemed:0,bonus:0,bonusRedeemed:0}); b.bonus++; if(r.bonus_redeemed_at) b.bonusRedeemed=(b.bonusRedeemed||0)+1; }
      const d=String(r.created_at||"").slice(0,10); if(d) byDay[d]=(byDay[d]||0)+1;
    }
    const rate=x=>({...x,openRate:pct(x.opened,x.visited),chooseRate:pct(x.chosen,x.opened),lineRate:pct(x.line,x.chosen),redeemRate:pct(x.redeemed,x.chosen)});
    const clinics=Object.keys(byClinic).map(code=>({code,name:(clinicByCode(code)||{name:code}).name,...rate(byClinic[code])}));
    const giftRows=Object.keys(byGift).map(key=>({key,name:(gifts.find(g=>g.key===key)||{name:key}).name,...byGift[key],
      // 候補に出たうち選ばれた割合＝その特典へのニーズの強さ
      pickRate:pct(byGift[key].chosen,byGift[key].offered)}));
    giftRows.sort((a,b)=>(b.pickRate??-1)-(a.pickRate??-1));
    const days=Object.keys(byDay).sort().map(d=>({date:d,count:byDay[d]}));
    const vias=Object.keys(byVia).map(via=>({via,count:byVia[via].opened,...rate(byVia[via])})).sort((a,b)=>b.opened-a.opened||(b.visited||0)-(a.visited||0));
    // 紹介：お友達に教えた人（紹介元の確認コード）ごとに、来たお友達の数
    const refs={};
    for(const r of rows||[]){
      if(!r.ref_code) continue;
      const x=refs[r.ref_code]||(refs[r.ref_code]={code:r.ref_code,friends:0,chosen:0,redeemed:0});
      x.friends++; if(r.chosen) x.chosen++; if(r.redeemed_at) x.redeemed++;
    }
    const referrers=Object.values(refs).map(x=>{ const o=byCode[x.code]; return {...x,clinic:o?(clinicByCode(o.clinic)||{name:o.clinic}).name:null,
      gift:o&&o.chosen?((gifts.find(g=>g.key===o.chosen)||{name:o.chosen}).name):null,referrerRedeemed:!!(o&&o.redeemed_at)}; })
      .sort((a,b)=>b.friends-a.friends||b.redeemed-a.redeemed||a.code.localeCompare(b.code));
    return {total:rate(total),clinics,gifts:giftRows,days,vias,referrers};
  }

  // CSV（Excelで開けるよう先頭にBOM）。1行＝1人（袋をあけた／ルーレットを回した人）
  function csvOf(rows,campaign){
    const gifts=((CAMPAIGNS[campaign]||{}).gifts)||[];
    const gn=k=>k?((gifts.find(g=>g.key===k)||{name:k}).name):"";
    const t=v=>v?String(v).replace("T"," ").slice(0,19):"";
    const q=v=>{ v=v==null?"":String(v); if(/^[=+\-@\t\r]/.test(v)) v="'"+v; return /[",\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
    const head=["参加日時","院","来た経路","紹介元コード","確認コード","候補に出た特典","選んだ特典","選んだ日時","2つ目の特典","LINEを押した","予約ページへ","友達に教えた","来院で使った","2つ目を来院で使った"];
    const lines=[head.join(",")];
    for(const r of rows||[]){
      lines.push([t(r.created_at),(clinicByCode(r.clinic)||{name:r.clinic}).name,viaLabel(r.via||"direct"),r.ref_code||"",r.code||"",
        (r.offered||[]).map(gn).join(" / "),gn(r.chosen),t(r.chosen_at),gn(r.bonus_chosen),t(r.line_at),t(r.booking_at),t(r.shared_at),t(r.redeemed_at),t(r.bonus_redeemed_at)].map(q).join(","));
    }
    return "\ufeff"+lines.join("\r\n")+"\r\n";
  }

  // 受付：redeem_campaign_code の答えを、出す文とボタンにする（特典が2つあるときは特典ごとに使用済みにできる）
  //   actions: [{label, which:"main"|"bonus", undo}]
  // 患者様の画面：campaign_code_status の答えから、どの特典を使ったか（日付は日本時間の「12月28日」）
  function usedOf(r){
    if(!r||r.ok!==true) return null;
    const jst=t=>{ const ms=Date.parse(t||""); if(!isFinite(ms)) return null; const d=new Date(ms+9*3600e3); return `${d.getUTCMonth()+1}月${d.getUTCDate()}日`; };
    const main=r.redeemed_at?jst(r.redeemed_at)||"":null;
    const bonus=r.bonus&&r.bonus_redeemed_at?jst(r.bonus_redeemed_at)||"":null;
    const all=main!==null&&(!r.bonus||bonus!==null);
    return {main,bonus,hasBonus:!!r.bonus,any:main!==null||bonus!==null,all};
  }
  function redeemView(r,fmtDate){
    fmtDate=fmtDate||(s=>String(s||"").slice(0,10));
    if(!r) return {ok:false,text:"記録できませんでした",actions:[]};
    if(r.reason==="not_found") return {ok:false,text:"このコードは見つかりません。打ち間違いがないか確かめてください。",actions:[]};
    if(r.reason==="not_chosen") return {ok:false,text:"特典がまだ選ばれていないコードです。",actions:[]};
    if(r.reason==="bad_which"||r.reason==="no_bonus") return {ok:false,text:"このコードでは、その操作はできません。",actions:[]};
    const cl=r.clinic?(clinicByCode(r.clinic)||{name:r.clinic}).name:"";
    const nm=k=>k?((giftOf(r.campaign,k)||{name:k}).name):"";
    const g={main:nm(r.chosen),bonus:nm(r.bonus)};
    const used={main:r.redeemed_at,bonus:r.bonus_redeemed_at};
    const two=!!r.bonus;
    const other=w=>w==="main"?"bonus":"main";
    const mark=w=>({label:`「${g[w]}」を使用済みにする`,which:w,undo:false});
    const undo=w=>({label:`「${g[w]}」の使用済みを取り消す`,which:w,undo:true});
    if(r.reason==="choose") return {ok:false,choose:true,text:`${cl}：特典が2つあるコードです（2つとも次回以降のご来院で使えます）。今日お使いになる特典を押してください。`,actions:[mark("main"),mark("bonus")]};
    const w=r.which||"main";
    const rest=two&&!used[other(w)]?`（もう1つ「${g[other(w)]}」はまだ使えます）`:"";
    if(r.reason==="already"){
      return {ok:false,already:true,text:`すでに使用済みです（${cl}・${g[w]}・${fmtDate(used[w])}）${rest}`,
        actions:[...(rest?[mark(other(w))]:[]),undo(w)]};
    }
    if(r.ok){
      if(r.undo) return {ok:true,text:`取り消しました（${cl}・${g[w]}）`,actions:[]};
      return {ok:true,text:`✅ 使用済みにしました：${cl}・${g[w]}${rest}`,actions:[...(rest?[{...mark(other(w)),label:`「${g[other(w)]}」も今日使う`}]:[]),undo(w)]};
    }
    return {ok:false,text:"記録できませんでした",actions:[]};
  }

  // ---- 特典を使って予約する（予約ページ /booking.html が ?src=campaign&cp=&cc=&g= を読む） ----
  function giftExtra(campaign,key){ const g=giftOf(campaign,key); return g&&g.extra>0?g.extra:0; }
  // 予約ページへのリンク。特典つきの予約に対応した院（campaignBooking）だけ、企画・確認コード・特典を付ける
  // via：その人がどこから来たか（instagram・threads など）。予約にも残して、SNSごとに予約数を分けられるようにする
  function bookingLink(clinic,campaign,code,keys,via){
    if(!clinic||!clinic.bookingUrl) return null;
    if(!clinic.campaignBooking) return clinic.bookingUrl;
    const ks=(keys||[]).filter(k=>giftOf(campaign,k));
    const v=via?viaOf("?via="+via):null;
    return clinic.bookingUrl+"?src=campaign&cp="+encodeURIComponent(campaign)+"&cc="+encodeURIComponent(code||"")+"&g="+ks.map(encodeURIComponent).join(",")+(v&&v!=="direct"?"&via="+v:"");
  }
  // 予約ページ側：URLの値を確かめて、特典の一覧（名前・足す分）にする。おかしい値は捨てる
  function bookingRefOf(search){
    const get=k=>{ const m=new RegExp("[?&]"+k+"=([^&#]*)").exec(String(search||"")); if(!m) return ""; try{ return decodeURIComponent(m[1]); }catch(e){ return ""; } };
    if(get("src")!=="campaign") return null;
    const cp=get("cp"), c=CAMPAIGNS[cp]; if(!c) return null;
    const code=get("cc").toUpperCase(); if(!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return null;
    const keys=[]; get("g").split(",").forEach(k=>{ if(giftOf(cp,k)&&!keys.includes(k)&&keys.length<2) keys.push(k); });
    if(!keys.length) return null;
    const via=viaOf(search);
    return {campaign:cp,label:c.label,code,via:via&&via!=="direct"?via:null,gifts:keys.map(k=>({key:k,name:giftOf(cp,k).name,extra:giftExtra(cp,k)}))};
  }
  // 今回の予約で使う特典（keys）の、足す分の合計
  // 予約の「何で知った」に先に入れておく答え（Instagram・Threads から来た新しい方だけ。変えられる）
  function howKnowOf(ref){ return ref&&ref.via==="instagram"?"Instagram":ref&&ref.via==="threads"?"Threads":""; }
  // 予約の一覧から、特典で予約した確認コードを取り出す（キャンセル・練習は除く）
  function bookedCodesOf(bookings){
    const out=[];
    for(const b of bookings||[]){ if(!b||b.cancelled||b.is_training) continue; const m=/（([A-Z0-9]{4}-[A-Z0-9]{4})[）・]/.exec(String(b.campaign_note||"")); if(m&&!out.includes(m[1])) out.push(m[1]); }
    return out;
  }
  function extraFor(ref,keys){ if(!ref) return 0; return ref.gifts.filter(g=>!keys||keys.includes(g.key)).reduce((n,g)=>n+g.extra,0); }
  // 予約に残す一文（スタッフが予約表で見る）
  function bookingNote(ref,keys){
    if(!ref) return null;
    const gs=ref.gifts.filter(g=>!keys||keys.includes(g.key)); if(!gs.length) return null;
    const ex=gs.reduce((n,g)=>n+g.extra,0);
    return `🎁 ${ref.label}（${ref.code}${ref.via?"・"+viaLabel(ref.via)+"から":""}）：${gs.map(g=>g.name).join("＋")}${ex?`（＋${ex}分）`:""}`;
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
  // URLの ?ref=（お友達に教えた人の確認コード。形式が合わなければ無視）
  function refOf(search){
    const m=/[?&]ref=([A-Za-z0-9-]{9})(?:[&#]|$)/.exec(String(search||""));
    const v=m?m[1].toUpperCase():"";
    return /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(v)?v:null;
  }
  function viaOf(search){
    const m=/[?&]via=([^&#]*)/.exec(String(search||""));
    let v=""; if(m){ try{ v=decodeURIComponent(m[1].replace(/\+/g," ")); }catch(e){ v=""; } }
    v=v.toLowerCase();
    return /^[a-z0-9_-]{1,20}$/.test(v)?v:null;
  }

  const api={priceOf,maxSaveOf,usedOf,CLINICS,clinicByCode,CAMPAIGNS,giftOf,drawOffers,drawOffersFor,makeCode,lineMessage,lineSendUrl,redeemView,giftExtra,bookingLink,bookingRefOf,extraFor,bookingNote,howKnowOf,bookedCodesOf,bonusEligible,bonusOptions,threadsPostUrl,shareMessage,lineShareUrl,viaOf,refOf,viaLabel,summarize,csvOf,pct};
  if(typeof module!=="undefined"&&module.exports) module.exports=api; else root.CampaignLogic=api;
})(typeof window!=="undefined"?window:globalThis);

// 売上日報・日計／累計表（POSの「総合売上日報」「日計／累計表」と同じ集計）
// 画面（index.html の SalesReportPanel）から切り離した純粋な関数。テストは test/sales-report.test.js。
(function(root){
  const norm=s=>String(s||"").replace(/[\s　]/g,"");

  // ===== 商品（物販）の分け方 =====
  const GOODS_KINDS=[
    {key:"corset",label:"コルセット",words:["コルセット","サポーター","骨盤ベルト"]},
    {key:"taping",label:"テーピング",words:["テーピング","テープ"]},
    {key:"shippu",label:"シップ",words:["シップ","湿布"]},
  ];
  // 商品＝「物販：」で始まる項目、または物販らしい名前（テーピングは「物販：」が付いたときだけ商品。施術のテーピングは技術）
  function isGoods(label){
    const s=String(label||"");
    if(s.startsWith("物販：")) return true;
    return ["物販","商品","インソール","サンダル","コルセット","サポーター","シップ","湿布","サプリ"].some(w=>s.includes(w));
  }
  function goodsKind(label){
    const s=String(label||"");
    const k=GOODS_KINDS.find(g=>g.words.some(w=>s.includes(w)));
    return k?k.key:"other";
  }

  // ===== 支払方法（"現金:¥800・カード:¥3,600" の形） =====
  const PAY_KINDS=[
    {key:"cash",label:"現金",match:m=>/現金/.test(m)},
    {key:"credit",label:"クレジット",match:m=>/カード|クレジット/.test(m)},
    {key:"emoney",label:"電子マネー（PayPay等）",match:m=>/PayPay|ペイペイ|電子|QR|楽天|d払い|au\s?PAY|メルペイ|Suica|交通系|iD|QUICPay/i.test(m)},
  ];
  function parsePayments(text,total){
    const out=[];
    String(text||"").split("・").forEach(part=>{
      const m=part.match(/^(.*?)[:：]\s*[¥￥]?\s*([\d,]+)/);
      if(!m) return;
      const amt=Number(m[2].replace(/,/g,""))||0;
      const kind=(PAY_KINDS.find(k=>k.match(m[1]))||{key:"other"}).key;
      out.push({kind,amount:amt});
    });
    // 書き方が違う古いデータ：方法の名前だけで判定し、金額は会計の合計
    if(!out.length&&text){ const kind=(PAY_KINDS.find(k=>k.match(String(text)))||{key:"other"}).key; out.push({kind,amount:Number(total)||0}); }
    return out;
  }

  // ===== 患者さんごとの来院の記録（来店区分・性別・年代・きっかけに使う） =====
  // 来院＝会計のある予約（同じ予約の会計はまとめて1回）。¥0（回数券・FPの消化など）も来院に数える
  function visitsOf(payments){
    const m={};
    (payments||[]).forEach(p=>{
      if(p.is_refund||!p.payment_date) return;
      const key=p.booking_id!=null?"b"+p.booking_id:"p"+p.id;
      const v=m[key]=m[key]||{key,bookingId:p.booking_id,patient:norm(p.patient_name),date:p.payment_date,staffId:p.staff_id||0,payments:[]};
      if(p.payment_date<v.date) v.date=p.payment_date;
      v.payments.push(p);
    });
    return Object.values(m);
  }
  // 来店区分：新規＝初めて、再来＝2回目、固定＝3回目以上で前回から gapDays 日以内、ごぶさた＝前回から gapDays 日を超えて来院
  function classifyVisits(allVisits,gapDays){
    const gap=gapDays||90;
    const byPatient={};
    allVisits.forEach(v=>{ (byPatient[v.patient]=byPatient[v.patient]||[]).push(v); });
    const cls={};
    Object.values(byPatient).forEach(list=>{
      list.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:String(a.key).localeCompare(String(b.key)));
      list.forEach((v,i)=>{
        if(!v.patient){ cls[v.key]="guest"; return; }
        if(i===0){ cls[v.key]="new"; return; }
        const days=Math.round((Date.parse(v.date)-Date.parse(list[i-1].date))/86400000);
        if(days>gap) cls[v.key]="lapsed";
        else cls[v.key]=i===1?"return":"regular";
      });
    });
    return cls;
  }
  const VISIT_CLASSES=[{key:"new",label:"新規"},{key:"return",label:"再来"},{key:"regular",label:"固定"},{key:"lapsed",label:"ごぶさた"},{key:"guest",label:"ゲスト"}];

  // 予約（問診票）から患者さんごとの性別・年齢・きっかけ（いちばん新しい記入）
  function patientProfiles(bookings){
    const m={};
    [...(bookings||[])].sort((a,b)=>String(a.date).localeCompare(String(b.date))).forEach(b=>{
      const k=norm(b.patient_name); if(!k) return;
      const r=m[k]=m[k]||{};
      if(b.gender) r.gender=b.gender;
      if(b.age!==null&&b.age!==undefined&&b.age!=="") r.age=Number(b.age);
      if(b.how_know&&String(b.how_know).trim()) r.howKnow=String(b.how_know).trim();
    });
    return m;
  }
  const GENDERS=[{key:"female",label:"女性"},{key:"male",label:"男性"},{key:"unknown",label:"不明"}];
  const genderKey=g=>/女/.test(g||"")?"female":/男/.test(g||"")?"male":"unknown";
  const AGE_BANDS=[
    {key:"u10",label:"10歳未満"},{key:"10",label:"10歳代"},{key:"20",label:"20歳代"},{key:"30",label:"30歳代"},{key:"40",label:"40歳代"},
    {key:"50",label:"50歳代"},{key:"60",label:"60歳代"},{key:"70",label:"70歳代"},{key:"80",label:"80歳以上"},{key:"unknown",label:"不明"},
  ];
  function ageBand(age){
    if(age===null||age===undefined||!Number.isFinite(Number(age))) return "unknown";
    const a=Number(age);
    if(a<10) return "u10";
    if(a>=80) return "80";
    return String(Math.floor(a/10)*10);
  }
  const SOURCES=[
    {key:"referral",label:"紹介",re:/紹介/},
    {key:"google",label:"Google",re:/google|グーグル|検索|マップ/i},
    {key:"hp",label:"ホームページ",re:/ホームページ|HP|ウェブ|web/i},
    {key:"instagram",label:"Instagram",re:/instagram|インスタ/i},
    {key:"sns",label:"SNS（Threads等）",re:/threads|sns|tiktok|facebook|line|x\(|twitter|youtube/i},
    {key:"hotpepper",label:"ホットペッパー",re:/ホットペッパー|hot\s?pepper/i},
    {key:"ekiten",label:"エキテン",re:/エキテン/},
    {key:"tissue",label:"ティッシュ",re:/ティッシュ/},
    {key:"flyer",label:"チラシ",re:/チラシ|ポスティング/},
    {key:"walkby",label:"通りがかり・看板",re:/通りがかり|看板|近所|通勤/},
    {key:"other",label:"その他",re:/./},
  ];
  const sourceKey=t=>{ const s=String(t||"").trim(); if(!s) return "none"; return SOURCES.find(x=>x.re.test(s)).key; };

  // ===== 保険の窓口負担の柔整・鍼灸の内訳 =====
  // 会計で分けて保存した金額（ju_insurance_amount／acu_insurance_amount）を使う。
  // 分けて保存していない古い会計は、区分が「鍼灸～」（鍼灸併用・鍼灸のみ）なら鍼灸、それ以外は柔整
  function insuranceSplit(p){
    const ins=Number(p&&p.insurance_amount)||0;
    const ju=p&&p.ju_insurance_amount, acu=p&&p.acu_insurance_amount;
    if((ju!==null&&ju!==undefined)||(acu!==null&&acu!==undefined)) return {ju:Number(ju)||0,acu:Number(acu)||0};
    return /^鍼灸/.test(String((p&&p.insurance_type)||""))?{ju:0,acu:ins}:{ju:ins,acu:0};
  }

  // ===== 部門（柔整＝保険診療／鍼灸）=====
  // 保険診療＋鍼灸併用の会計は両方の部門に入る。医療助成の0円の会計も、区分を選んでいれば部門に数える
  function insuranceDepts(p){
    const t=String((p&&p.insurance_type)||""), sp=insuranceSplit(p), ins=Number(p&&p.insurance_amount)||0;
    return {
      ju:/手技/.test(t)||(!t&&ins>0)||sp.ju>0,
      acu:/鍼灸/.test(t)||sp.acu>0,
    };
  }
  // 保険の請求（見込み）：部門ごとに 来院回数 × この金額（あとで実際の請求額に合わせて変えられるよう定数にしておく）
  const CLAIM_PER_VISIT={ju:1000,acu:1000};
  // 鍼灸保険の償還払い（payments.acu_reimburse）は、患者様ご自身が保険者に請求するので、院の保険請求の見込みに数えない
  // 1回の来院の鍼灸の会計が全部 償還払いなら請求しない来院
  const acuClaimable=payments=>(payments||[]).some(p=>insuranceDepts(p).acu&&!p.acu_reimburse);
  const DEPTS=[{key:"ju",label:"柔整（保険診療）"},{key:"acu",label:"鍼灸保険"}];

  // ===== 会計1件の内訳 =====
  // 技術＝保険の窓口負担＋自費の施術（回数券・FPを含む）。商品＝物販。消費税は自費・商品（課税）にだけ内税10%（保険は非課税）
  function splitAmounts(p){
    const total=Number(p.total_amount)||0, ins=Number(p.insurance_amount)||0;
    if(p.is_refund) return {total,ins:Number(p.insurance_amount)||0,tech:total,goods:0,goodsByKind:{}};
    let goods=0; const goodsByKind={};
    (Array.isArray(p.jifee_items)?p.jifee_items:[]).forEach(i=>{
      const a=Number(i&&i.amount)||0; if(!a||!isGoods(i.label)) return;
      goods+=a; const k=goodsKind(i.label); goodsByKind[k]=(goodsByKind[k]||0)+a;
    });
    return {total,ins,tech:total-goods,goods,goodsByKind};
  }
  const rateKey=r=>{ const s=String(r||""); if(/助成|0割|０割/.test(s)) return "subsidy"; if(/1|１/.test(s)) return "r1"; if(/2|２/.test(s)) return "r2"; return "r3"; };
  const TECH_ROWS=[{key:"r3",label:"保険 3割"},{key:"r2",label:"保険 2割"},{key:"r1",label:"保険 1割"},{key:"subsidy",label:"医療助成"},{key:"other",label:"上記以外（自費・回数券・FP等）"}];

  // ===== 総合売上日報・日計／累計表 =====
  // opts: {from, to, storeId|null, bookings, registerClosings, gapDays}
  // 日ごとの保険請求（見込み）。buildReport の dept.ju.claim・dept.acu.claim を日ごとに分けたもの（足すと期間の請求と同じ）
  // 戻り値：{日付:{juVisits,acuClaimVisits,claimJu,claimAcu,claim}}
  function dailyClaims(payments,opts){
    const o=opts||{};
    const bookingById={}; (o.bookings||[]).forEach(b=>{ bookingById[b.id]=b; });
    const inStore=p=>o.storeId==null||p.booking_id==null||((bookingById[p.booking_id]||{}).store_id||1)===o.storeId;
    const out={};
    visitsOf((payments||[]).filter(inStore)).forEach(v=>{
      if(!v.date||(o.from&&v.date<o.from)||(o.to&&v.date>o.to)) return;
      const d=out[v.date]=out[v.date]||{juVisits:0,acuClaimVisits:0,claimJu:0,claimAcu:0,claim:0};
      if(v.payments.some(p=>insuranceDepts(p).ju)){ d.juVisits++; d.claimJu+=CLAIM_PER_VISIT.ju; }
      if(v.payments.some(p=>insuranceDepts(p).acu)&&acuClaimable(v.payments)){ d.acuClaimVisits++; d.claimAcu+=CLAIM_PER_VISIT.acu; }
      d.claim=d.claimJu+d.claimAcu;
    });
    return out;
  }
  function buildReport(payments,opts){
    const o=opts||{};
    const bookingById={}; (o.bookings||[]).forEach(b=>{ bookingById[b.id]=b; });
    const inStore=p=>o.storeId==null||p.booking_id==null||((bookingById[p.booking_id]||{}).store_id||1)===o.storeId;
    const inPeriod=d=>d&&(!o.from||d>=o.from)&&(!o.to||d<=o.to);
    const allVisits=visitsOf((payments||[]).filter(inStore));
    const cls=classifyVisits(allVisits,o.gapDays);
    const profiles=patientProfiles(o.bookings);
    const visits=allVisits.filter(v=>inPeriod(v.date));
    const refunds=(payments||[]).filter(p=>p.is_refund&&inPeriod(p.payment_date)&&inStore(p));

    const zero=()=>({count:0,amount:0});
    const r={
      days:new Set(visits.map(v=>v.date)).size,
      total:zero(),tech:zero(),goods:zero(),
      techRows:Object.fromEntries(TECH_ROWS.map(t=>[t.key,zero()])),
      juIns:zero(), acuIns:zero(),
      dept:{ju:{visits:0,claimVisits:0,people:new Set(),amount:0},acu:{visits:0,claimVisits:0,people:new Set(),amount:0}},
      goodsRows:Object.fromEntries([...GOODS_KINDS.map(g=>g.key),"other"].map(k=>[k,zero()])),
      visitClass:Object.fromEntries(VISIT_CLASSES.map(c=>[c.key,zero()])),
      gender:Object.fromEntries(GENDERS.map(g=>[g.key,zero()])),
      sources:{}, ages:{},
      taxable:0, nonTaxable:0,
      pay:Object.fromEntries([...PAY_KINDS.map(k=>k.key),"other"].map(k=>[k,zero()])),
      refund:{count:refunds.length,amount:refunds.reduce((s,p)=>s-(Number(p.total_amount)||0),0)},
      staffCount:0,
    };
    SOURCES.concat([{key:"none"}]).forEach(s=>{ r.sources[s.key]=Object.fromEntries(GENDERS.map(g=>[g.key,0])); });
    AGE_BANDS.forEach(a=>{ r.ages[a.key]=Object.fromEntries(GENDERS.map(g=>[g.key,0])); });
    const staff=new Set();

    visits.forEach(v=>{
      const sum={total:0,ins:0,tech:0,goods:0,goodsByKind:{},ju:0,acu:0};
      v.payments.forEach(p=>{
        const sp=insuranceSplit(p); sum.ju+=sp.ju; sum.acu+=sp.acu;
        const a=splitAmounts(p);
        sum.total+=a.total; sum.ins+=a.ins; sum.tech+=a.tech; sum.goods+=a.goods;
        Object.entries(a.goodsByKind).forEach(([k,x])=>{ sum.goodsByKind[k]=(sum.goodsByKind[k]||0)+x; });
        // 支払内訳は実際に受け取った金額：現金＝会計の合計−現金以外（お預かりのお釣りは含めない）
        Object.entries(methodAmounts(p)).forEach(([k,x])=>{ if(x>0&&r.pay[k]){ r.pay[k].count++; r.pay[k].amount+=x; } });
      });
      staff.add(v.staffId);
      r.total.count++; r.total.amount+=sum.total;
      r.tech.count++; r.tech.amount+=sum.tech; // 来院は全員「技術」の客数（POSと同じ）
      if(sum.goods>0){ r.goods.count++; r.goods.amount+=sum.goods; }
      Object.entries(sum.goodsByKind).forEach(([k,x])=>{ r.goodsRows[k].count++; r.goodsRows[k].amount+=x; });
      // 技術の内訳：保険の窓口負担は保険の割合ごと、残り（自費の施術など）は「上記以外」
      const b=bookingById[v.bookingId]||{};
      if(sum.ins>0){ const k=rateKey(b.insurance_rate); r.techRows[k].count++; r.techRows[k].amount+=sum.ins; }
      if(sum.tech-sum.ins>0){ r.techRows.other.count++; r.techRows.other.amount+=sum.tech-sum.ins; }
      r.nonTaxable+=sum.ins; r.taxable+=sum.total-sum.ins;
      // 部門ごとの来院数・実人数・窓口負担（保険診療＋鍼灸併用は両方に数える）
      const dj=v.payments.some(p=>insuranceDepts(p).ju), da=v.payments.some(p=>insuranceDepts(p).acu);
      if(dj){ r.dept.ju.visits++; r.dept.ju.claimVisits++; r.dept.ju.people.add(v.patient||v.key); r.dept.ju.amount+=sum.ju; }
      if(da){ r.dept.acu.visits++; r.dept.acu.people.add(v.patient||v.key); r.dept.acu.amount+=sum.acu; if(acuClaimable(v.payments)) r.dept.acu.claimVisits++; }
      if(sum.ju>0){ r.juIns.count++; r.juIns.amount+=sum.ju; }
      if(sum.acu>0){ r.acuIns.count++; r.acuIns.amount+=sum.acu; }
      const c=cls[v.key]||"guest"; r.visitClass[c].count++; r.visitClass[c].amount+=sum.total;
      const prof=profiles[v.patient]||{};
      const g=genderKey(prof.gender); r.gender[g].count++; r.gender[g].amount+=sum.total;
      r.ages[ageBand(prof.age)][g]++;
      if(c==="new") r.sources[sourceKey(prof.howKnow)][g]++;
    });
    // 返金は返金日の売上から引く（客数は数えない）
    // 保険分の返金は保険（非課税・その割合の行）から、それ以外は自費（課税・上記以外）から引く
    refunds.forEach(p=>{
      const a=Number(p.total_amount)||0, ins=Math.max(a,Number(p.insurance_amount)||0), rest=a-ins;
      r.total.amount+=a; r.tech.amount+=a;
      // 支払内訳からも、返金した方法（現金など）で引く（件数は数えない）。これで支払内訳の合計＝総売上になる
      const rk=(PAY_KINDS.find(k=>k.match(String(p.refund_method||"現金")))||{key:"other"}).key;
      r.pay[rk].amount+=a;
      if(ins){ r.techRows[rateKey((bookingById[p.booking_id]||{}).insurance_rate)].amount+=ins; r.nonTaxable+=ins; r.juIns.amount+=ins; }
      if(rest){ r.techRows.other.amount+=rest; r.taxable+=rest; }
    });
    r.staffCount=[...staff].filter(Boolean).length;
    // 実人数と請求（見込み）
    // 請求（見込み）＝請求する来院回数×金額（鍼灸の償還払いは院から請求しないので数えない）
    DEPTS.forEach(d=>{ const x=r.dept[d.key]; x.peopleCount=x.people.size; x.reimburseVisits=x.visits-x.claimVisits; x.claim=x.claimVisits*CLAIM_PER_VISIT[d.key]; delete x.people; });
    r.taxIncluded=Math.round(r.taxable*10/110);
    r.netSales=r.total.amount-r.taxIncluded;

    // レジ締め（期間の最初の日のつり銭準備金、期間の現金売上、最後に締めた日の金種）
    const closings=(o.registerClosings||[]).filter(c=>inPeriod(c.date)&&(o.storeId==null||(c.store_id||1)===o.storeId)).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    r.register=closings.length?{
      floatStart:Number(closings[0].float_start)||0,
      cashSales:closings.reduce((s,c)=>s+(Number(c.cash_sales)||0),0),
      lastDate:closings[closings.length-1].date,
      denominations:closings[closings.length-1].denominations||{},
      actual:Number(closings[closings.length-1].actual)||0,
      diff:closings.reduce((s,c)=>s+(Number(c.diff)||0),0),
      // 過不足があった日（合計だけだと、いつの過不足か分からないため）
      diffDays:closings.filter(c=>(Number(c.diff)||0)!==0).map(c=>({date:c.date,diff:Number(c.diff)||0,memo:c.memo||""})),
      lastDiff:Number(closings[closings.length-1].diff)||0,
      days:closings.length,
    }:null;
    return r;
  }

  // ===== 月次KPI（期ごとの月別の表：売上・来院数・カルテ枚数・単価・LTV・離反など） =====
  // 店舗ごとの年度の始まりの月（香里園駅前院は2026年10月開業のため10月始まり、ほかは7月始まりの「期」）
  const fiscalStartMonth=storeName=>/香里園/.test(String(storeName||""))?10:7;
  // 売上＝窓口の売上（返金を引く）＋保険請求。保険請求・施術者人数・営業利益は月ごとに手入力でき、
  // 入っていない月は 保険請求＝来院回数×1,000円（柔整・鍼灸それぞれ）、施術者人数＝その月に担当した人数 で仮に計算する
  const addMonthsYm=(ym,n)=>{ const [y,m]=ym.split("-").map(Number); const d=new Date(Date.UTC(y,m-1+n,1)); return d.toISOString().slice(0,7); };
  function fiscalMonths(startYm,count){ return Array.from({length:count||12},(_,i)=>addMonthsYm(startYm,i)); }
  function buildMonthlyKpi(payments,opts){
    const o=opts||{};
    const bookingById={}; (o.bookings||[]).forEach(b=>{ bookingById[b.id]=b; });
    const inStore=p=>o.storeId==null||p.booking_id==null||((bookingById[p.booking_id]||{}).store_id||1)===o.storeId;
    const pays=(payments||[]).filter(inStore);
    const visits=visitsOf(pays);
    // 再診＝前回の来院から1か月以上あいて来た来院（日計表と同じ）
    const byPatient={};
    visits.forEach(v=>{ (byPatient[v.patient]=byPatient[v.patient]||[]).push(v); });
    const revisit=new Set(), firstVisit=new Set(), firstAcu=new Set();
    // 離反＝最後の来院から1か月、通院が無かった方。1か月たった日の月に1人と数える（まだ1か月たっていない方は数えない）
    const oneMonthAfter=d=>{ const [y,m,dd]=d.split("-").map(Number); const last=new Date(Date.UTC(y,m+1,0)).getUTCDate(); return new Date(Date.UTC(y,m,Math.min(dd,last))).toISOString().slice(0,10); };
    const today=o.today||"9999-12-31";
    const churnByMonth={}, churnBaseByMonth={};
    Object.values(byPatient).forEach(list=>{
      list.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
      // 鍼灸保険を始めた来院（その方が初めて鍼灸保険の会計をした来院）
      const fa=list.find(v=>v.payments.some(p=>insuranceDepts(p).acu)); if(fa) firstAcu.add(fa.key);
      list.forEach((v,i)=>{
        const next=list[i+1]?list[i+1].date:null;
        const t=oneMonthAfter(v.date);
        if(next!==v.date&&(!next||next>t)&&t<=today) churnByMonth[t.slice(0,7)]=(churnByMonth[t.slice(0,7)]||0)+1;
        if(i===0){ firstVisit.add(v.key); return; }
        const prev=list[i-1].date, back=addMonthsYm(prev.slice(0,7),1)+prev.slice(7);
        if(v.date>=back) revisit.add(v.key);
      });
    });
    const manual=o.manual||{};
    const num=v=>v===""||v===null||v===undefined?null:(Number.isFinite(Number(v))?Number(v):null);
    const rowOf=month=>{
      const mv=visits.filter(v=>v.date.slice(0,7)===month);
      const refunds=pays.filter(p=>p.is_refund&&String(p.payment_date||"").slice(0,7)===month);
      const counter=Object.fromEntries(["ju","acu"].map(k=>[k,{visits:0,people:new Set()}]));
      const people=new Set(), staff=new Set(), days=new Set();
      let window_=0;
      mv.forEach(v=>{
        people.add(v.patient||v.key); staff.add(v.staffId); days.add(v.date);
        v.payments.forEach(p=>{ window_+=Number(p.total_amount)||0; });
        const dj=v.payments.some(p=>insuranceDepts(p).ju), da=v.payments.some(p=>insuranceDepts(p).acu);
        if(dj){ counter.ju.visits++; counter.ju.people.add(v.patient||v.key); }
        if(da){ counter.acu.visits++; counter.acu.people.add(v.patient||v.key); if(acuClaimable(v.payments)) counter.acu.claimVisits=(counter.acu.claimVisits||0)+1; }
      });
      refunds.forEach(p=>{ window_+=Number(p.total_amount)||0; });
      const m=manual[month]||{};
      const claimJu=num(m.claimJu)!==null?num(m.claimJu):counter.ju.visits*CLAIM_PER_VISIT.ju;
      const claimAcu=num(m.claimAcu)!==null?num(m.claimAcu):(counter.acu.claimVisits||0)*CLAIM_PER_VISIT.acu;
      const claimEstimated=num(m.claimJu)===null||num(m.claimAcu)===null;
      const therapists=num(m.therapists)!==null?num(m.therapists):[...staff].filter(Boolean).length;
      const sales=window_+claimJu+claimAcu;
      const n=mv.length, d=days.size, ppl=people.size;
      const karte=new Set([...counter.ju.people,...counter.acu.people]).size;
      // 離反数＝この月に「最後の来院から1か月通院が無い」状態になった方。離反率は前の月の実人数に対する割合
      const prevPeople=new Set(visits.filter(v=>v.date.slice(0,7)===addMonthsYm(month,-1)).map(v=>v.patient||v.key));
      const churn=churnByMonth[month]||0;
      const div=(a,b)=>b?a/b:null;
      const op=num(m.operatingProfit);
      // 新患売上＝初めての来院の窓口の合計（保険請求は入れない）。初回平均単価＝新患売上÷新患数
      const newMv=mv.filter(v=>firstVisit.has(v.key));
      const newSales=newMv.reduce((t,v)=>t+v.payments.reduce((a,p)=>a+(Number(p.total_amount)||0),0),0);
      // 鍼灸保険の促し＝この月に初めて鍼灸保険を使った方（新患で最初から鍼灸保険の方も入る）。促し率＝そのうち通院中の方（新患を除く）÷柔整カルテ枚数
      const acuStart=mv.filter(v=>firstAcu.has(v.key));
      const acuStartFromJu=acuStart.filter(v=>!firstVisit.has(v.key)).length;
      return {
        month, empty:n===0,
        sales, windowSales:window_, claimJu, claimAcu, claim:claimJu+claimAcu, claimEstimated,
        visits:n, karte,
        karteJu:counter.ju.people.size, karteAcu:counter.acu.people.size, acuVisits:counter.acu.visits, juVisits:counter.ju.visits, acuClaimVisits:counter.acu.claimVisits||0, prevPeople:prevPeople.size, manualClaimJu:num(m.claimJu)!==null, manualClaimAcu:num(m.claimAcu)!==null,
        newPatients:newMv.length, newSales, newUnit:div(newSales,newMv.length),
        acuStart:acuStart.length, acuStartFromJu, acuStartRate:counter.ju.people.size?acuStartFromJu/counter.ju.people.size*100:null,
        revisits:mv.filter(v=>revisit.has(v.key)).length,
        windowUnit:div(window_,n), claimUnit:div(claimJu+claimAcu,n),
        claimUnitJu:div(claimJu,counter.ju.visits), claimUnitAcu:div(claimAcu,counter.acu.visits),
        // LTV（1ヶ月）＝カルテ1枚あたりの月の売上、平均通院回数＝総来院数÷カルテ枚数
        totalUnit:div(sales,n), ltv:div(sales,karte), avgPerDay:div(n,d), avgVisitsPerPatient:div(n,karte),
        churn, churnRate:prevPeople.size?churn/prevPeople.size*100:null,
        therapists, therapistsEstimated:num(m.therapists)===null, productivity:div(sales,therapists), salesPerDay:div(sales,d),
        days:d, people:ppl, operatingProfit:op, operatingMargin:op===null?null:div(op,sales)!==null?div(op,sales)*100:null,
      };
    };
    return (o.months||[]).map(rowOf);
  }

  // ===== 技術・店販別売上集計 日別一覧（POSの帳票と同じ形：日ごと×支払方法ごとに 技術／店販／合計 とその累計） =====
  // 支払方法ごとの金額：お預かりにお釣りが含まれることがあるため、現金＝会計の合計−現金以外 とする。
  // 1つの会計に技術と店販（物販）がある場合は、各支払方法の金額を技術と店販の金額の割合で分ける。
  // 返金は返金日に、返金した方法（現金など）の技術からマイナスする。客数＝来院（同じ予約の会計は1人、¥0の会計も数える）
  const DAILY_METHODS=[{key:"cash",label:"現金"},{key:"credit",label:"クレジット"},{key:"emoney",label:"電子マネー（PayPay等）"},{key:"other",label:"その他"}];
  function methodAmounts(p){
    const total=Number(p.total_amount)||0;
    const parts=parsePayments(p.payment_method,total);
    const nonCash={credit:0,emoney:0,other:0};
    parts.forEach(x=>{ if(x.kind!=="cash") nonCash[x.kind]=(nonCash[x.kind]||0)+x.amount; });
    const nc=nonCash.credit+nonCash.emoney+nonCash.other;
    const hasCash=parts.some(x=>x.kind==="cash")||!parts.length;
    return {cash:hasCash?Math.max(0,total-nc):0,...nonCash};
  }
  function buildDailyMethodReport(payments,opts){
    const o=opts||{};
    const bookingById={}; (o.bookings||[]).forEach(b=>{ bookingById[b.id]=b; });
    const inStore=p=>o.storeId==null||p.booking_id==null||((bookingById[p.booking_id]||{}).store_id||1)===o.storeId;
    const zeroRow=()=>Object.fromEntries(DAILY_METHODS.map(m=>[m.key,{tech:0,goods:0}]));
    const days=[];
    for(let d=o.from; d&&d<=o.to; ){ days.push(d); const t=new Date(d+"T00:00:00Z"); t.setUTCDate(t.getUTCDate()+1); d=t.toISOString().slice(0,10); }
    const byDay=Object.fromEntries(days.map(d=>[d,{date:d,visits:new Set(),rows:zeroRow()}]));
    (payments||[]).filter(inStore).forEach(p=>{
      const day=byDay[p.payment_date]; if(!day) return;
      if(p.is_refund){
        const kind=(PAY_KINDS.find(k=>k.match(String(p.refund_method||"現金")))||{key:"other"}).key;
        day.rows[kind].tech+=Number(p.total_amount)||0;
        return;
      }
      day.visits.add(p.booking_id!=null?"b"+p.booking_id:"p"+p.id);
      const a=splitAmounts(p), total=a.total;
      const goodsShare=total>0?a.goods/total:0;
      const m=methodAmounts(p);
      DAILY_METHODS.forEach(({key})=>{
        const amt=m[key]||0; if(!amt) return;
        const g=Math.round(amt*goodsShare);
        day.rows[key].goods+=g; day.rows[key].tech+=amt-g;
      });
    });
    const cum=zeroRow(); let cumVisits=0;
    return days.map(d=>{
      const x=byDay[d]; cumVisits+=x.visits.size;
      const rows={}, cumRows={};
      DAILY_METHODS.forEach(({key})=>{
        cum[key].tech+=x.rows[key].tech; cum[key].goods+=x.rows[key].goods;
        rows[key]={...x.rows[key],total:x.rows[key].tech+x.rows[key].goods};
        cumRows[key]={tech:cum[key].tech,goods:cum[key].goods,total:cum[key].tech+cum[key].goods};
      });
      const sumOf=rs=>({tech:DAILY_METHODS.reduce((s,m)=>s+rs[m.key].tech,0),goods:DAILY_METHODS.reduce((s,m)=>s+rs[m.key].goods,0)});
      const all=sumOf(rows), allCum=sumOf(cumRows);
      rows.all={...all,total:all.tech+all.goods}; cumRows.all={...allCum,total:allCum.tech+allCum.goods};
      return {date:d,visits:x.visits.size,cumVisits,rows,cumRows};
    });
  }

  const api={dailyClaims,buildDailyMethodReport,DAILY_METHODS,methodAmounts,buildMonthlyKpi,fiscalMonths,fiscalStartMonth,insuranceSplit,insuranceDepts,CLAIM_PER_VISIT,DEPTS,GOODS_KINDS,isGoods,goodsKind,PAY_KINDS,parsePayments,visitsOf,classifyVisits,VISIT_CLASSES,patientProfiles,GENDERS,genderKey,
    AGE_BANDS,ageBand,SOURCES,sourceKey,splitAmounts,rateKey,TECH_ROWS,buildReport};
  root.SalesReport=api;
})(typeof window!=="undefined"?window:globalThis);

// ===== 患者様向けアンケート（1画面1問）とフリーパス判定 =====
// 画面は survey.html（患者様）・survey-admin.html（スタッフ：料金設定・回答の確認と計画の変更）。テストは test/freepass.test.js
// ・質問は QUESTIONS の順に並び、when(回答) が true のものだけを出す（分岐・スキップ）。
// ・前の質問の回答を変えたら pruneAnswers で「今の流れに出てこない質問の回答」を消す（それ以降の分岐を計算し直す）。
// ・未回答は null のまま扱い、勝手に埋めない（結果画面では「未回答」と出す）。
// ・判定は院内で承認したルール（RULES）だけで決める。生成AIは提案理由・説明文の文章を書くだけで、判定は変えない。
// ・症状改善期間（improvement）とフリーパス契約期間（pass）は別々に計算する。
// ・危険なサインがあればフリーパスを提案せず、受診のご案内に切り替える。
// 症状からの施術の方向性は症状チェッカー（symptom-logic.js の SymptomLogic）を使う（読み込まれていれば）。
(function(root){
  "use strict";
  const RULES_VERSION="2026-12-01.1";

  // ---------- 料金（管理画面「フリーパス料金」で変更。app_settings の freepass_pricing） ----------
  // 金額は整数円。null は「未設定」（候補に出さない・比較しない）
  const DEFAULT_PRICING={m3:38000,m6:72600,m12:null,perVisit:null,perVisitFrom:false,aiExplain:false,rulesApprovedBy:"",rulesApprovedAt:""};
  function normalizePricing(p){
    const o={...DEFAULT_PRICING};
    if(p&&typeof p==="object"){
      ["m3","m6","m12","perVisit"].forEach(k=>{ if(k in p) o[k]=toYen(p[k]); });
      if("aiExplain" in p) o.aiExplain=p.aiExplain===true;
      if("perVisitFrom" in p) o.perVisitFrom=p.perVisitFrom===true; // 都度払いが「〜円から」のとき（施術内容で変わる）
      if(typeof p.rulesApprovedBy==="string") o.rulesApprovedBy=p.rulesApprovedBy.slice(0,40);
      if(typeof p.rulesApprovedAt==="string") o.rulesApprovedAt=p.rulesApprovedAt.slice(0,10);
    }
    return o;
  }
  // 「¥38,000」「38000」→ 38000。空・0以下・数字でない → null（未設定）
  function toYen(v){
    if(v===null||v===undefined||v==="") return null;
    const n=typeof v==="number"?v:Number(String(v).replace(/[^0-9.]/g,""));
    if(!isFinite(n)||n<=0) return null;
    return Math.round(n);
  }
  const PLAN_OPTIONS=[
    {id:"m3",label:"フリーパス 3ヶ月",months:3},
    {id:"m6",label:"フリーパス 6ヶ月",months:6},
    {id:"m12",label:"フリーパス 12ヶ月",months:12},
  ];
  const PER_VISIT={id:"per_visit",label:"都度払い"};
  const HOLD={id:"hold",label:"判定保留"};
  const REFER={id:"refer",label:"医療機関の受診をおすすめします"};

  // ---------- 質問 ----------
  // type: single（タップで次へ）／multi（複数選ぶ。「当てはまらない」はタップで次へ）／pain（0〜10）
  const REGIONS=[
    {v:"neck_shoulder",label:"首・肩",icon:"🙆",sym:"neck"},
    {v:"low_back",label:"腰",icon:"🧍",sym:"low_back"},
    {v:"back",label:"背中",icon:"🔙",sym:"back"},
    {v:"hip",label:"股関節・お尻",icon:"🦵",sym:"hip"},
    {v:"knee",label:"膝",icon:"🦿",sym:"knee"},
    {v:"ankle",label:"足首・足",icon:"🦶",sym:"ankle"},
    {v:"hand",label:"肘・手首・手",icon:"✋",sym:"elbow_hand"},
    {v:"head",label:"頭痛",icon:"🤕",sym:"head"},
  ];
  // 危険なサイン（regions を書いたものはその部位のときだけ出す）
  // level：emergency＝すぐに救急、hospital＝整骨院の前に医療機関で検査。dept：受診先の目安。why：体の中で起きているかもしれないこと
  const RED_FLAGS=[
    {v:"rf_trauma",label:"ケガのあと形が変わった・強く腫れている・体重をかけられない",level:"hospital",dept:"整形外科",why:"骨折や靭帯が切れているなど、レントゲン・MRIで確かめる必要があるケガの可能性があります"},
    {v:"rf_fever",label:"熱がある・体がとてもだるい",level:"hospital",dept:"内科",why:"体の中の炎症や感染が痛みの原因になっている可能性があります"},
    {v:"rf_night",label:"じっとしていても、夜中もずっと強く痛む",level:"hospital",dept:"整形外科・内科",why:"姿勢や動きで変わらない痛みは、筋肉や関節以外（内臓・骨の病気など）が原因のことがあります"},
    {v:"rf_weight",label:"理由のわからない体重の減少",level:"hospital",dept:"内科",why:"体重の減少と痛みが重なるときは、内科の病気が隠れていないか確かめる必要があります"},
    {v:"rf_palsy",label:"手足の力がどんどん入らなくなる",level:"emergency",dept:"救急・整形外科・脳神経外科",why:"神経が強く圧迫されている、または脳・脊髄の病気の可能性があり、早い治療が必要です"},
    {v:"rf_both",label:"両手・両脚にしびれが広がっている",level:"hospital",dept:"整形外科（脊椎）・脳神経内科",why:"首や腰の脊髄、または全身の神経の病気を確かめる必要があります"},
    {v:"rf_bladder",label:"尿や便が出にくい・もれる・股のまわりがしびれる",regions:["low_back","hip","back"],level:"emergency",dept:"救急・整形外科",why:"腰の神経の束（馬尾）が強く圧迫されている可能性があり、すぐに治療が必要です"},
    {v:"rf_chest",label:"胸の痛み・息苦しさ・冷や汗",regions:["back","neck_shoulder"],level:"emergency",dept:"救急（循環器内科）",why:"心臓や大きな血管の病気で、背中や肩に痛みが出ることがあります"},
    {v:"rf_thunder",label:"突然の激しい頭痛（今までで一番）",regions:["head","neck_shoulder"],level:"emergency",dept:"救急（脳神経外科）",why:"脳の血管の病気（くも膜下出血など）の可能性があります"},
    {v:"rf_neuro",label:"ろれつが回らない・顔のゆがみ・ものが二重に見える",regions:["head","neck_shoulder"],level:"emergency",dept:"救急（脳神経外科）",why:"脳の血管がつまる・破れるなどの可能性があります"},
  ];
  const NONE="none";
  const has=(a,id)=>a[id]!==undefined&&a[id]!==null;
  const isIn=(a,id,vals)=>vals.includes(a[id]);
  // 危険なサインの質問に答えたら、当てはまるものがあっても最後まで質問を続ける（結果で「すぐ病院へ／まず検査／整骨院で」を判断する）
  const noRedFlag=a=>Array.isArray(a.redflags);

  // 部位ごとの専用の質問（症状のタイプ）
  const TYPE_OPTIONS={
    neck_shoulder:[
      {v:"stiff",label:"こり・張り・重だるい"},
      {v:"move",label:"首を動かす・振り向くと痛い"},
      {v:"numb",label:"腕や手にしびれ・痛みが走る"},
      {v:"arm",label:"腕が上がらない・背中に手が回らない"},
    ],
    low_back:[
      {v:"flex",label:"前かがみ・動き始めが痛い"},
      {v:"extend",label:"反らすと痛い"},
      {v:"leg",label:"お尻〜脚にしびれ・痛みがある"},
      {v:"sit",label:"長く座る・立つと重だるい"},
    ],
    back:[
      {v:"stiff",label:"こり・張り"},
      {v:"breath",label:"深呼吸・ひねると痛む"},
      {v:"posture",label:"猫背・姿勢が気になる"},
    ],
    hip:[
      {v:"walk",label:"歩く・立ち上がると痛い"},
      {v:"leg",label:"お尻〜脚にしびれがある"},
      {v:"range",label:"開きにくい・靴下がはきにくい"},
    ],
    knee:[
      {v:"stairs",label:"階段・立ち上がりで痛い"},
      {v:"start",label:"歩き始め・朝が痛い"},
      {v:"lock",label:"曲げ伸ばしで引っかかる・ぐらつく"},
      {v:"swell",label:"腫れている・水がたまる"},
    ],
    ankle:[
      {v:"sprain",label:"ひねった・くじいた"},
      {v:"heel",label:"朝の一歩目・かかとが痛い"},
      {v:"toe",label:"足指・爪・外反母趾が痛い"},
    ],
    hand:[
      {v:"elbow",label:"物をつかむ・ひねると肘が痛い"},
      {v:"wrist",label:"手首・親指の付け根が痛い"},
      {v:"numb",label:"指先がしびれる"},
      {v:"finger",label:"指が引っかかる"},
    ],
    head:[
      {v:"band",label:"頭全体が締めつけられる"},
      {v:"neck",label:"首・肩こりからくる"},
      {v:"pulse",label:"ズキズキ脈打つ・吐き気・光がつらい"},
    ],
  };

  // 部位ごとの見分けのポイント（f：症状チェッカーの特徴。見分けに効くものだけ）
  const DETAIL_OPTIONS={
    neck_shoulder:[
      {v:"night",label:"夜中にうずいて目が覚める",f:["night_ache"]},
      {v:"armup",label:"腕を上げると痛い・途中で引っかかる",f:["raise_arm"]},
      {v:"behind",label:"背中に手が回らない・髪を結びにくい",f:["behind_back"]},
      {v:"weak",label:"腕に力が入りにくい",f:["weakness"]},
      {v:"radiate",label:"首を動かすと腕や手に響く",f:["radiate"]},
      {v:"lookup",label:"上を向くと痛い・響く",f:["extend"]},
      {v:"turn",label:"振り向くと痛い",f:["rotate"]},
      {v:"click",label:"肩を動かすと音がする・引っかかる",f:["click"]},
      {v:"headache",label:"頭痛もある",f:["headache_band"]},
    ],
    low_back:[
      {v:"flex",label:"前かがみ・顔を洗う姿勢がつらい",f:["flex"]},
      {v:"extend",label:"反らすと痛い",f:["extend"]},
      {v:"sit",label:"長く座っていると痛い",f:["sitting"]},
      {v:"cough",label:"咳・くしゃみで腰や脚に響く",f:["radiate"]},
      {v:"morning",label:"朝起きたときにこわばる",f:["morning_stiff"]},
      {v:"start",label:"立ち上がり・歩き始めが痛い",f:["first_step"]},
      {v:"point",label:"押すと痛い場所がはっきりある",f:["tender_point"]},
      {v:"weak",label:"脚に力が入りにくい",f:["weakness"]},
    ],
    back:[
      {v:"breath",label:"深呼吸・ひねると痛い",f:["rotate"]},
      {v:"rib",label:"肋骨に沿って痛みが走る",f:["radiate"]},
      {v:"point",label:"押すと痛い場所がある",f:["tender_point"]},
      {v:"move",label:"体を動かすと痛い",f:["move"]},
    ],
    hip:[
      {v:"sit",label:"長く座るとお尻が痛い",f:["sitting"]},
      {v:"radiate",label:"お尻から脚に響く",f:["radiate"]},
      {v:"start",label:"歩き始め・立ち上がりが痛い",f:["first_step"]},
      {v:"stairs",label:"階段がつらい",f:["stairs"]},
      {v:"click",label:"股関節で音がする・引っかかる",f:["click"]},
      {v:"point",label:"お尻の真ん中を押すと痛い",f:["tender_point"]},
    ],
    knee:[
      {v:"stairs",label:"階段の上り下りが痛い",f:["stairs"]},
      {v:"start",label:"歩き始め・立ち上がりが痛い",f:["first_step"]},
      {v:"lock",label:"急に膝が動かなくなる・引っかかる",f:["lock"]},
      {v:"unstable",label:"膝がぐらつく・抜ける感じ",f:["unstable"]},
      {v:"swell",label:"腫れている・熱っぽい",f:["swelling"]},
      {v:"inner",label:"膝の内側の少し下を押すと痛い",f:["tender_point"]},
      {v:"below",label:"お皿のすぐ下が痛い（ジャンプ・ダッシュで）",f:["tender_point","overuse"]},
    ],
    ankle:[
      {v:"heel",label:"朝の一歩目にかかとの裏が痛い",f:["first_step"]},
      {v:"achilles",label:"かかとの上（アキレス腱）が痛い",f:["tender_point","overuse"]},
      {v:"swell",label:"腫れている",f:["swelling"]},
      {v:"unstable",label:"足首がぐらつく",f:["unstable"]},
      {v:"toe",label:"親指の付け根が出っ張って靴に当たる",f:["tender_point"]},
    ],
    hand:[
      {v:"grip",label:"物をつかむ・ひねると痛い",f:["grip"]},
      {v:"thumb",label:"手首の親指側が痛い（親指を動かすと）",f:["tender_point"]},
      {v:"elbowout",label:"肘の外側を押すと痛い",f:["tender_point"]},
      {v:"night",label:"夜中や明け方に指がしびれる",f:["night_ache","numb"]},
      {v:"lock",label:"指が引っかかる・カクッとなる",f:["lock","click"]},
      {v:"morning",label:"朝、指がこわばる",f:["morning_stiff"]},
    ],
    head:[
      {v:"band",label:"頭全体が締めつけられる",f:["headache_band"]},
      {v:"pulse",label:"ズキズキ脈打つ",f:["headache_pulse"]},
      {v:"nausea",label:"吐き気・光や音がつらい",f:["headache_pulse"]},
      {v:"neck",label:"首・肩こりがひどい",f:["stiff"]},
    ],
  };

  const QUESTIONS=[
    {id:"region",type:"single",title:"いちばん気になるところは？",sub:"あとで施術者が全身を確認します。まずは1つ選んでください。",options:REGIONS},
    {id:"redflags",type:"multi",title:"当てはまるものはありますか？",sub:"安全に施術するための確認です。当てはまるものを全部選んでください。",
      options:a=>RED_FLAGS.filter(r=>!r.regions||r.regions.includes(a.region)),noneLabel:"どれも当てはまらない",danger:true},
    {id:"age",type:"single",title:"年代を教えてください",when:noRedFlag,
      options:[{v:"u20",label:"10代"},{v:"20s",label:"20〜30代"},{v:"40s",label:"40〜50代"},{v:"60s",label:"60代以上"}]},
    {id:"sex",type:"single",title:"性別を教えてください",sub:"体のつくりによって起こりやすい症状がちがうためです。",when:noRedFlag,
      options:[{v:"female",label:"女性"},{v:"male",label:"男性"},{v:"none",label:"答えない"}]},
    {id:"pregnant",type:"single",title:"妊娠中、または産後1年以内ですか？",sub:"体に負担の少ない施術を選ぶためです。",when:a=>noRedFlag(a)&&a.sex==="female"&&(a.age==="20s"||a.age==="40s"),
      options:[{v:"yes",label:"はい"},{v:"no",label:"いいえ"}]},
    {id:"pain",type:"pain",title:"今の痛み・つらさはどのくらい？",sub:"0＝まったくない、10＝想像できる一番の痛み",when:noRedFlag},
    {id:"symptom",type:"single",title:a=>`${regionLabel(a.region)}の、どんな症状ですか？`,sub:"いちばん近いものを1つ",when:a=>noRedFlag(a)&&!!TYPE_OPTIONS[a.region],
      options:a=>TYPE_OPTIONS[a.region]||[]},
    // 部位別：しびれがあるとき
    {id:"numb_side",type:"single",title:"しびれは片側ですか、両側ですか？",when:a=>noRedFlag(a)&&isIn(a,"symptom",["numb","leg"]),
      options:[{v:"one",label:"片側だけ"},{v:"both",label:"両側"}]},
    {id:"walk_rest",type:"single",title:"歩くと脚がしびれて、休むと楽になりますか？",when:a=>noRedFlag(a)&&a.region==="low_back"&&a.symptom==="leg",
      options:[{v:"yes",label:"はい"},{v:"no",label:"いいえ"}]},
    // 部位別：似た症状を見分けるための「当てはまるものを全部」
    {id:"detail",type:"multi",title:a=>`${regionLabel(a.region)}で、当てはまるものを全部選んでください`,sub:"近い症状のパターンを見つけるための質問です。",
      when:a=>noRedFlag(a)&&!!DETAIL_OPTIONS[a.region]&&has(a,"symptom"),options:a=>DETAIL_OPTIONS[a.region]||[],noneLabel:"どれも当てはまらない"},
    // 部位別：膝・股関節は体重のかかり方
    {id:"weight_bear",type:"single",title:"歩くとき、痛い脚に体重をかけられますか？",when:a=>noRedFlag(a)&&["knee","hip","ankle"].includes(a.region),
      options:[{v:"ok",label:"問題なくかけられる"},{v:"pain",label:"痛いがかけられる"},{v:"no",label:"かけられない"}]},
    // 部位別：首肩・頭痛はデスクワーク
    {id:"desk",type:"single",title:"デスクワーク・スマホの時間は1日どのくらい？",when:a=>noRedFlag(a)&&["neck_shoulder","head","back"].includes(a.region),
      options:[{v:"lt2",label:"2時間未満"},{v:"2to5",label:"2〜5時間"},{v:"gt5",label:"5時間以上"}]},
    // 頭痛：ズキズキ型は頻度を確認
    {id:"head_freq",type:"single",title:"その頭痛はどのくらいの頻度で起きますか？",when:a=>noRedFlag(a)&&a.region==="head",
      options:[{v:"rare",label:"月に1〜2回"},{v:"weekly",label:"週に1回以上"},{v:"daily",label:"ほぼ毎日"}]},
    {id:"onset",type:"single",title:"いつから気になっていますか？",when:noRedFlag,
      options:[{v:"1w",label:"1週間以内"},{v:"1m",label:"1ヶ月以内"},{v:"3m",label:"1〜3ヶ月"},{v:"6m",label:"3ヶ月〜半年"},{v:"1y",label:"半年以上"}]},
    {id:"cause",type:"single",title:"きっかけに心当たりはありますか？",when:a=>noRedFlag(a)&&a.region!=="head",
      options:a=>[
        {v:"trauma",label:"ぶつけた・転んだ・ひねった"},
        {v:"lifting",label:"重い物を持った・急な動き"},
        ...(a.region==="neck_shoulder"?[{v:"sleep",label:"朝起きたら痛かった（寝違え）"}]:[]),
        {v:"sports",label:"スポーツ・仕事などの使いすぎ"},
        {v:"traffic",label:"交通事故"},
        {v:"none",label:"思い当たらない・少しずつ"},
      ]},
    {id:"traffic_doctor",type:"single",title:"事故のあと、病院（整形外科など）を受診しましたか？",when:a=>noRedFlag(a)&&a.cause==="traffic",
      options:[{v:"yes",label:"受診した"},{v:"no",label:"まだ受診していない"}]},
    {id:"recur",type:"single",title:"同じ症状をくり返していますか？",when:a=>noRedFlag(a)&&a.cause!=="traffic",
      options:[{v:"first",label:"今回がはじめて"},{v:"yearly",label:"年に1〜2回"},{v:"months",label:"数ヶ月に1回"},{v:"monthly",label:"毎月のように"},{v:"always",label:"ずっと続いている"}]},
    {id:"life",type:"single",title:"生活への影響はどのくらいですか？",when:noRedFlag,
      options:[{v:"low",label:"ほとんどない"},{v:"some",label:"家事・仕事が少しつらい"},{v:"high",label:"仕事・家事に支障がある"},{v:"severe",label:"眠れない・日常生活がとても大変"}]},
    {id:"goal",type:"single",title:"いちばんの目標は？",when:a=>noRedFlag(a)&&a.cause!=="traffic",
      options:[{v:"pain",label:"まず痛みをとりたい"},{v:"daily",label:"仕事・家事を楽にこなしたい"},{v:"sports",label:"スポーツ・趣味を再開したい"},{v:"prevent",label:"くり返さない体にしたい"},{v:"posture",label:"姿勢・体のバランスを整えたい"}]},
    {id:"event",type:"single",title:"大会・試合など、目標の日はありますか？",when:a=>noRedFlag(a)&&(a.goal==="sports"||a.cause==="sports"),
      options:[{v:"1m",label:"1ヶ月以内"},{v:"3m",label:"3ヶ月以内"},{v:"none",label:"特にない"}]},
    {id:"freq",type:"single",title:"通院できるのはどのくらい？",sub:"お仕事やご予定に合わせて、無理のないペースを選んでください。",when:a=>noRedFlag(a)&&a.cause!=="traffic",
      options:[{v:"3",label:"週3回以上"},{v:"2",label:"週2回"},{v:"1",label:"週1回"},{v:"0.5",label:"2週に1回"},{v:"0.25",label:"月1回くらい"}]},
    {id:"attitude",type:"single",title:"通院への考えを教えてください",sub:"いちばん近いものを1つ選んでください。",when:a=>noRedFlag(a)&&a.cause!=="traffic",
      options:[
        {v:"keep",label:"時間がかかってもいい状態をキープしたい"},
        {v:"regular",label:"定期的に通いたい"},
        {v:"improve",label:"体が良くなるなら通いたい"},
        {v:"follow",label:"先生の指示に従うのが一番の近道だと思う"},
        {v:"once",label:"一回でよくなると思っている"},
        {v:"multiple",label:"よくなるには回数が必要"},
      ]},
  ];

  function regionLabel(v){ const r=REGIONS.find(x=>x.v===v); return r?r.label:""; }
  function resolve(x,a){ return typeof x==="function"?x(a):x; }
  function questionById(id){ return QUESTIONS.find(q=>q.id===id)||null; }
  function optionsOf(q,a){ return resolve(q.options,a)||[]; }

  // 今の回答で出てくる質問の並び（when は前の質問の回答だけを見る。まだ答えていない質問に左右される質問は、答えるまで出てこない）
  function computePath(answers){
    const a=pruneAnswers(answers); const path=[]; const b={};
    for(const q of QUESTIONS){
      if(q.when&&!q.when(b)) continue;
      path.push(q.id);
      if(has(a,q.id)) b[q.id]=a[q.id];
    }
    return path;
  }
  // 次に答える質問（全部答えたら null）
  function nextQuestion(answers){
    const a=pruneAnswers(answers);
    return computePath(a).find(id=>!has(a,id))||null;
  }
  // ある質問の次に出る質問（戻って答え直したあと、続きへ進むため）
  function questionAfter(answers,id){
    const p=computePath(answers); const i=p.indexOf(id);
    return i>=0&&i<p.length-1?p[i+1]:null;
  }
  function questionBefore(answers,id){
    const p=computePath(answers); const i=p.indexOf(id);
    return i>0?p[i-1]:null;
  }
  function isComplete(answers){ return !!(answers&&has(answers,"region"))&&nextQuestion(answers)===null; }
  // 今の流れに出てこない質問の回答・選べなくなった選択肢を消す（回答を変えたとき、それ以降の分岐を計算し直す）
  // 流れに残る質問の回答はそのまま（勝手に消さない・勝手に埋めない）
  function pruneAnswers(answers){
    const a=answers||{}; const b={};
    for(const q of QUESTIONS){
      if(q.when&&!q.when(b)) continue;
      if(!has(a,q.id)) continue;
      const v=validAnswer(q,a[q.id],b);
      if(v!==undefined) b[q.id]=v;
    }
    return b;
  }
  function validAnswer(q,val,a){
    if(q.type==="pain") return Number.isInteger(val)&&val>=0&&val<=10?val:undefined;
    const vals=optionsOf(q,a).map(o=>o.v);
    if(q.type==="multi"){
      if(!Array.isArray(val)) return undefined;
      const f=val.filter(v=>vals.includes(v));
      return f.length===val.length||f.length?f:undefined;
    }
    return vals.includes(val)?val:undefined;
  }
  // 回答する（後ろの回答は、分岐で出なくなったものだけ消える）
  function answer(answers,id,val){ return pruneAnswers({...(answers||{}),[id]:val}); }
  // 進み具合（0〜1）。危険なサインにまだ答えていないときは「当てはまらない」場合の質問数で見積もる（回答としては埋めない）
  function progress(answers){
    const a=pruneAnswers(answers);
    const done=computePath(a).filter(id=>has(a,id)).length;
    const total=Array.isArray(a.redflags)?computePath(a).length:computePath({...a,redflags:[]}).length;
    return total?Math.min(1,done/total):0;
  }
  function labelFor(id,val,answers){
    const q=questionById(id); if(!q) return "";
    if(val===undefined||val===null) return "未回答";
    if(q.type==="pain") return `${val} / 10`;
    const opts=optionsOf(q,answers||{});
    if(q.type==="multi"){ if(!val.length) return resolve(q.noneLabel,answers)||"なし"; return val.map(v=>(opts.find(o=>o.v===v)||{}).label||v).join("・"); }
    return (opts.find(o=>o.v===val)||{}).label||String(val);
  }

  // ---------- 判定のルール（院内で承認したもの。変えたら RULES_VERSION を上げる） ----------
  // 状態の型ごとの期間（週）と、すすめる通院頻度（週あたり回数）。初期・改善期・安定期の3つ＋メンテナンス期
  const TYPE_PLAN={
    acute:{label:"急なケガ・急な痛み",weeks:[1,2,3],freq:[3,2,1]},
    nerve:{label:"神経の症状（しびれ・放散痛）",weeks:[2,4,6],freq:[2,2,1]},
    chronic:{label:"慢性のこり・痛み",weeks:[2,4,6],freq:[2,1.5,1]},
    joint:{label:"関節の痛み・動きにくさ",weeks:[2,6,8],freq:[2,2,1]},
    tendon:{label:"使いすぎ（腱・付着部）",weeks:[2,3,4],freq:[2.5,2,1]},
    foot:{label:"足の形・爪",weeks:[2,4,4],freq:[1.5,1,0.5]},
  };
  const PHASE_INFO=[
    {key:"initial",name:"初期",goal:"痛み・炎症を落ち着かせ、悪化させない",home:["痛む動きを避ける","痛みの出ない範囲で休む"]},
    {key:"improve",name:"改善期",goal:"動きを取り戻し、日常の動作を楽にする",home:["教わったストレッチを1日2回","長時間同じ姿勢をとらない"]},
    {key:"stable",name:"安定期",goal:"よい状態を定着させ、再発しにくい体にする",home:["体幹・まわりの筋力の運動","姿勢・動き方に気をつける"]},
    {key:"maintain",name:"メンテナンス期",goal:"よい状態を保ち、くり返しを防ぐ",home:["運動・ストレッチの習慣","気になったら早めに来院"]},
  ];
  const TREAT={
    acute:[["アイシング・冷却","痛みの少ない範囲の手技","テーピング・固定（必要なとき）"],["手技（筋・関節の動き）","鍼灸","ストレッチ"],["体幹・まわりの筋力トレーニング","姿勢・動き方の指導","EMS"]],
    nerve:[["鍼灸（神経に沿った痛み）","痛みの出ない姿勢での手技","物理療法"],["鍼灸","手技（筋・関節）","神経の動きを助ける運動"],["体幹・股関節の運動","姿勢の指導","EMS"]],
    chronic:[["手技（筋緊張をゆるめる）","鍼灸","温熱"],["骨格・姿勢の調整","ストレッチ指導","EMS（インナーマッスル）"],["体のチェックと調整","セルフケアの見直し"]],
    joint:[["痛みの少ない範囲の手技","鍼灸","温熱・物理療法"],["関節の動きを出す手技","ストレッチ","まわりの筋の運動"],["筋力トレーニング・EMS","歩き方・動き方の指導"]],
    tendon:[["アイシング","テーピング・サポーター","手技・鍼灸"],["ストレッチ","手技・鍼灸","軽い負荷の運動"],["筋力トレーニング・EMS","フォーム・動き方の指導"]],
    foot:[["巻き爪・足の施術","テーピング","足のまわりの手技"],["インソール","足指の運動の指導"],["靴・インソールの見直し"]],
  };
  const MAINT_FREQ=0.5; // メンテナンス期：2週に1回
  const RULES=[
    "危険なサインが1つでもあれば、フリーパスは提案せず医療機関の受診をご案内する",
    "交通事故は自賠責の手続きと医療機関の受診が先のため、判定保留",
    "ズキズキ型の頭痛（片頭痛の疑い）、両側のしびれ、体重をかけられない、歩くと脚がしびれて休むと楽（狭窄の疑い）は、医療機関での確認を先にするため判定保留",
    "改善計画期間＝状態の型ごとの基本の期間×（60代以上1.3・発症3ヶ月以上1.2・痛み7以上1.15・生活に支障1.15・くり返し1.2）。通える回数がすすめる回数より少ないときは最大1.5倍まで延ばす",
    "フリーパスの契約期間は改善期間とは別に、通院を続ける期間（改善期間＋くり返し・再発予防・姿勢が目標ならメンテナンス3ヶ月）と通える頻度・金額から選ぶ",
    "通える頻度が2週に1回以下、または見込みの通院回数では都度払いのほうが安いときは都度払い",
    "「1回ずつ払いたい」とお答えの方は都度払いをおすすめし、フリーパスは参考として並べる",
    "料金が未設定のプランは候補に出さない",
  ];

  // 回答 → 症状チェッカーの特徴（施術の方向性を出すため）
  function toSymptomFactors(a){
    const f=[];
    if(a.onset==="1w") f.push("sudden"); else if(a.onset==="1m"||a.onset==="3m") f.push("gradual"); else if(a.onset) f.push("chronic");
    const c={trauma:"trauma",lifting:"lifting",sleep:"sleep",sports:"overuse",traffic:"traffic"}[a.cause]; if(c) f.push(c);
    if(a.cause==="sports"||a.goal==="sports") f.push("sports");
    if(a.age==="u20"||a.age==="20s") f.push("age_young"); else if(a.age==="40s") f.push("age_mid"); else if(a.age==="60s") f.push("age_old");
    if(a.desk==="gt5"||a.desk==="2to5") f.push("desk");
    const s={stiff:["stiff"],move:["move","rotate"],numb:["numb","radiate"],arm:["raise_arm","behind_back"],flex:["flex","move"],extend:["extend"],leg:["numb","radiate"],sit:["sitting","stiff"],
      breath:["rotate"],posture:["stiff","desk"],walk:["stairs","move"],range:["move"],stairs:["stairs"],start:["first_step","morning_stiff"],lock:["lock","unstable"],swell:["swelling"],
      sprain:["trauma","swelling"],heel:["first_step"],toe:["tender_point"],elbow:["grip"],wrist:["grip","tender_point"],finger:["lock","click"],band:["headache_band","stiff"],neck:["headache_band","stiff"],pulse:["headache_pulse"]}[a.symptom]||[];
    s.forEach(x=>{ if(!f.includes(x)) f.push(x); });
    if(a.walk_rest==="yes") f.push("walk_rest");
    if(a.sex==="female") f.push("female");
    if(a.pregnant==="yes") f.push("pregnant");
    if(Array.isArray(a.detail)) a.detail.forEach(v=>{ const o=(DETAIL_OPTIONS[a.region]||[]).find(x=>x.v===v); if(o) o.f.forEach(x=>{ if(!f.includes(x)) f.push(x); }); });
    return f;
  }
  function symptomLogic(){ return root.SymptomLogic||null; }

  // ---------- 近い症状のパターン（患者様にお伝えする） ----------
  // 点数＝症状チェッカー（symptom-logic.js）の重み ＋ このアンケートだけで分かる見分けのポイント（EXTRA）
  // 確からしさ＝院でよく見る状態ほど高い「もとの割合」（PRIOR）× exp(K×点数)
  // PRIOR の根拠：院の問診（2026-12 時点 154件：肩・腰・首が大半、1年以上前からが最多、こり・張り・痛みが中心）、
  //   腰痛の多くは非特異的（腰痛診療ガイドライン2019）、腱板断裂は60代に多い、変形性膝関節症は年齢とともに増え女性に多い（ROAD研究）
  // 施術者が初回評価で確かめた状態（survey-admin.html）がたまったら、この表を見直す（一致率は管理画面に出る）
  const MATCH_VERSION="2026-12-02.1";
  const MATCH_K=0.55;
  const SYM_REGIONS={neck_shoulder:["neck","shoulder"],low_back:["low_back"],back:["back"],hip:["hip"],knee:["knee"],ankle:["ankle"],hand:["elbow_hand"],head:["head"]};
  const PRIOR={
    stiff_neck:5,neck_sprain:1.5,cervical_radic:1,whiplash:0.5,tos:0.5,
    shoulder_stiff:6,frozen:2,rotator:1.2,impinge:0.8,
    back_myofascial:4,intercostal:1,
    chronic_lbp:5,acute_lbp:2,disc_hernia:1,stenosis:1,facet:1,si_joint:1,
    hip_oa:1,piriformis:1,
    knee_oa:3,pes:1,meniscus:1,jumper:0.6,knee_ligament:0.6,
    ankle_sprain:1.5,plantar:1.5,achilles:0.8,bunion:1,
    tennis:1.2,dequervain:1.2,trigger:1,carpal:1,
    tension_ha:3,migraine:1,
  };
  // このアンケートの答え（s:症状、d:見分けのポイント、q:そのほか）ごとの加点・減点
  const EXTRA={
    stiff_neck:{"q:sex=male":0.5,"d:headache":1},
    shoulder_stiff:{"q:sex=female":1,"s:stiff":1},
    neck_sprain:{"q:cause=sleep":2},
    cervical_radic:{"d:radiate":3,"d:lookup":1,"s:arm":-2},
    tos:{"s:numb":1,"d:radiate":-2,"d:lookup":-1},
    frozen:{"s:arm":2,"d:behind":2,"d:weak":-2,"q:age=u20":-3,"q:age=20s":-2},
    rotator:{"s:arm":2,"d:weak":2,"q:age=60s":1,"q:age=u20":-3},
    impinge:{"s:arm":2,"d:click":1,"q:cause=sports":2,"d:behind":-1,"d:weak":-1},
    chronic_lbp:{"s:sit":1},
    acute_lbp:{"q:onset=1w":1},
    disc_hernia:{"s:leg":1,"d:cough":2,"q:walk_rest=no":1,"q:age=60s":-1},
    stenosis:{"q:walk_rest=yes":2,"d:sit":-1,"d:cough":-1},
    facet:{"s:extend":2,"d:extend":1},
    si_joint:{"d:start":1,"d:point":1,"q:pregnant=yes":2},
    back_myofascial:{"d:point":1},
    intercostal:{"d:rib":3,"s:breath":1},
    hip_oa:{"d:start":1,"d:stairs":1,"q:weight_bear=pain":1},
    piriformis:{"d:sit":1,"d:radiate":1,"d:point":1,"s:leg":1},
    knee_oa:{"d:stairs":1,"d:start":1,"q:age=40s":1,"q:sex=female":1,"d:inner":-1,"d:below":-2},
    pes:{"d:inner":5,"d:below":-3},
    jumper:{"d:below":5,"d:inner":-3},
    meniscus:{"d:lock":2,"d:unstable":-1},
    knee_ligament:{"d:unstable":2,"d:lock":-1},
    ankle_sprain:{"s:sprain":3},
    plantar:{"d:heel":3,"d:achilles":-3},
    achilles:{"d:achilles":5,"d:heel":-2},
    bunion:{"d:toe":6,"s:toe":3},
    tennis:{"s:elbow":3,"d:elbowout":4,"d:thumb":-3},
    dequervain:{"s:wrist":3,"d:thumb":5,"d:elbowout":-3},
    trigger:{"s:finger":3},
    carpal:{"d:night":2,"s:numb":1},
    tension_ha:{"d:band":1,"d:neck":1},
    migraine:{"d:nausea":2,"s:pulse":2},
  };
  // 患者様向けの名前と説明（診断名として断定しない）
  const PATIENT_INFO={
    stiff_neck:{name:"首まわりの筋肉の緊張（首こり・ストレートネック傾向）",desc:"長い時間うつむく姿勢が続き、首を支える筋肉が疲れて硬くなっている状態の可能性があります。"},
    shoulder_stiff:{name:"肩まわりの筋肉の緊張（肩こり）",desc:"首から肩・肩甲骨まわりの筋肉がこわばり、血の巡りが悪くなっている状態の可能性があります。"},
    neck_sprain:{name:"寝違え（首の筋肉・関節の急な痛み）",desc:"寝ている間の姿勢などで、首の筋肉や関節に急に負担がかかった状態の可能性があります。"},
    cervical_radic:{name:"首の神経への負担（頚椎からくる腕のしびれ）",desc:"首の骨のあいだで神経が刺激され、腕や手に響いている状態の可能性があります。"},
    tos:{name:"首の付け根〜鎖骨まわりでの神経・血管の圧迫",desc:"なで肩や猫背で、腕へ向かう神経や血管が首の付け根で圧迫されている状態の可能性があります。"},
    whiplash:{name:"むち打ち（首の捻挫）",desc:"事故の衝撃で、首の筋肉や靭帯が引き伸ばされた状態の可能性があります。"},
    frozen:{name:"五十肩（肩の関節が硬くなる状態）",desc:"肩の関節を包む組織に炎症が起き、動かせる範囲が狭くなっている状態の可能性があります。"},
    rotator:{name:"肩のインナーマッスル（腱板）の傷み",desc:"腕を持ち上げる肩の深い筋肉の腱が傷み、力が入りにくくなっている状態の可能性があります。"},
    impinge:{name:"腕を上げるときの肩の挟まり（インピンジメント）",desc:"腕を上げる途中で、肩の中の腱が骨のあいだに挟まって痛む状態の可能性があります。"},
    back_myofascial:{name:"背中の筋肉・筋膜の痛み",desc:"姿勢や動きのくせで、背中の筋肉や膜が硬くなり痛みが出ている状態の可能性があります。"},
    intercostal:{name:"肋骨に沿った神経の痛み（肋間神経痛）",desc:"肋骨のあいだを通る神経が刺激されて、痛みが走る状態の可能性があります。"},
    chronic_lbp:{name:"慢性的な腰の筋肉の疲れ（慢性腰痛）",desc:"腰痛の多くはこのタイプです。筋肉の疲れや姿勢のくせが重なり、重だるさや痛みが続いている状態の可能性があります。"},
    acute_lbp:{name:"ぎっくり腰（急性の腰痛）",desc:"重い物を持つなどのきっかけで、腰の筋肉や関節に急に負担がかかった状態の可能性があります。"},
    disc_hernia:{name:"腰の神経への負担（椎間板ヘルニアの傾向）",desc:"背骨のクッションが神経に触れて、お尻や脚に痛み・しびれが響いている状態の可能性があります。"},
    stenosis:{name:"腰の神経の通り道が狭くなる状態（脊柱管狭窄の傾向）",desc:"歩くと脚がしびれ、少し休むと楽になる特徴があります。医療機関での確認もおすすめします。"},
    facet:{name:"腰の小さな関節の痛み（椎間関節性の腰痛）",desc:"背骨どうしをつなぐ小さな関節に負担がかかり、反ったときに痛む状態の可能性があります。"},
    si_joint:{name:"骨盤の関節の痛み（仙腸関節の痛み）",desc:"骨盤のつなぎ目に負担がかかり、お尻の上や腰骨の下が痛む状態の可能性があります。産後にも多いです。"},
    hip_oa:{name:"股関節の軟骨のすり減り（変形性股関節症の傾向）",desc:"股関節の軟骨が少しずつすり減り、歩き始めや階段で痛む状態の可能性があります。"},
    piriformis:{name:"お尻の深い筋肉による神経の圧迫（梨状筋症候群）",desc:"お尻の奥の筋肉が硬くなり、その下を通る神経を圧迫している状態の可能性があります。"},
    knee_oa:{name:"膝の軟骨のすり減り（変形性膝関節症の傾向）",desc:"年齢とともに増え、女性に多い状態です。立ち上がりや階段で痛みやすくなります。"},
    meniscus:{name:"膝のクッション（半月板）の傷み",desc:"膝の中のクッションが傷み、引っかかりや動かなくなる感じが出る状態の可能性があります。"},
    knee_ligament:{name:"膝の靭帯の傷み",desc:"膝を支える靭帯が傷み、ぐらつきや腫れが出ている状態の可能性があります。"},
    pes:{name:"膝の内側の腱の炎症（鵞足炎）",desc:"膝の内側の少し下に付く腱が、使いすぎで炎症を起こしている状態の可能性があります。"},
    jumper:{name:"お皿の下の腱の炎症（ジャンパー膝）",desc:"ジャンプやダッシュの繰り返しで、お皿の下の腱が傷んでいる状態の可能性があります。"},
    ankle_sprain:{name:"足首の捻挫",desc:"足首をひねって、外側の靭帯が引き伸ばされた状態の可能性があります。"},
    plantar:{name:"足の裏の膜の炎症（足底腱膜炎）",desc:"かかとから足指へ張る膜に負担がたまり、朝の一歩目に痛む状態の可能性があります。"},
    achilles:{name:"アキレス腱の炎症",desc:"走る・跳ぶの繰り返しで、アキレス腱に負担がたまっている状態の可能性があります。"},
    bunion:{name:"外反母趾・足の形による痛み",desc:"親指の付け根が外へ出っ張り、靴に当たって痛む状態の可能性があります。"},
    tennis:{name:"肘の外側の腱の炎症（テニス肘）",desc:"物をつかむ・ひねる動作で、肘の外側の腱に負担がたまっている状態の可能性があります。"},
    dequervain:{name:"手首の親指側の腱鞘炎",desc:"親指を動かす腱とその通り道がこすれて炎症を起こしている状態の可能性があります。産後にも多いです。"},
    trigger:{name:"指の腱鞘炎（ばね指）",desc:"指を曲げ伸ばしする腱の通り道が狭くなり、引っかかる状態の可能性があります。"},
    carpal:{name:"手首での神経の圧迫（手根管症候群）",desc:"手首のトンネルで神経が圧迫され、夜や明け方に指がしびれる状態の可能性があります。"},
    tension_ha:{name:"首・肩のこりからくる頭痛（緊張型頭痛）",desc:"首や肩の筋肉の緊張が続き、頭全体が締めつけられるように痛む状態の可能性があります。"},
    migraine:{name:"片頭痛の傾向",desc:"ズキズキ脈打つ痛みが特徴です。はじめての頭痛やいつもと違う頭痛は、医療機関で確認してください。"},
  };
  // ---------- 施術の選び方（整体・矯正・鍼灸）と体の仕組み ----------
  // 院のメニュー：整体＝手技療法（マッサージ）・ストレッチ／矯正＝姿勢矯正・骨盤矯正／鍼灸＝鍼・鍼治療ハイボルテージ（いずれも index.html の自費メニュー）
  const APPROACH_INFO={
    seitai:{key:"seitai",name:"手技療法",full:"手技療法（マッサージ・ストレッチ）",menus:["手技療法（マッサージ）","ストレッチ"],
      effect:"硬くなった筋肉や筋膜を手でゆるめ、血の巡りをよくします。動かせる範囲が広がり、痛みのもとになる物質が流れやすくなります。"},
    kyosei:{key:"kyosei",name:"矯正",full:"姿勢矯正・骨盤矯正",menus:["姿勢矯正","骨盤矯正"],
      effect:"背骨や骨盤のかたむき・ねじれを整え、特定の筋肉や関節にかかっていた負担を減らします。よい姿勢を保てる体にして、くり返しを防ぎます。"},
    shinkyu:{key:"shinkyu",name:"鍼灸治療",full:"鍼灸治療（鍼・ハイボルテージ）",menus:["鍼","鍼治療・ハイボルテージ"],
      effect:"手では届きにくい深い筋肉や神経のまわりに直接はたらきかけ、痛みの信号をしずめて血の巡りを上げます。炎症や神経の痛みに向いています。"},
  };
  // main：いちばんおすすめ、sub：組み合わせるとよいもの、why：この状態にその施術を選ぶ理由
  // body：体の仕組み（なぜ起きるか）、medical：first＝整骨院の前に医療機関で検査、parallel＝整骨院で見ながら必要なら医療機関も
  const CARE={
    stiff_neck:{main:"kyosei",sub:"seitai",why:"首・肩の深い筋肉の緊張を手技療法でゆるめ、鍼灸治療で手の届きにくい首の付け根の筋肉にはたらきかけます。頭が前に出る姿勢には姿勢矯正を組み合わせます。",
      body:"頭の重さは体重の約1割（4〜6kg）。うつむくと首の筋肉には何倍もの負担がかかり、首のカーブが減って筋肉が休めなくなります。"},
    shoulder_stiff:{main:"seitai",sub:"kyosei",why:"こり固まった僧帽筋や肩甲骨まわりの筋肉を手技療法でゆるめ、猫背・巻き肩の姿勢を矯正して、こりにくい状態を保ちます。",
      body:"首から肩・背中に広がる僧帽筋は、腕と頭の重さを支え続けています。同じ姿勢が続くと筋肉が縮んだまま血の巡りが悪くなり、疲れた物質がたまって重だるさ・痛みになります。"},
    neck_sprain:{main:"shinkyu",sub:"seitai",why:"急な痛みの時期は強く押さず、鍼灸治療で深い筋肉の緊張と痛みをしずめ、落ち着いてきたら手技療法で動きを取り戻します。",
      body:"寝ている間に首が不自然な角度のまま固まると、首の筋肉や小さな関節が軽く傷つき、守ろうとして筋肉がさらに縮こまって動かせなくなります。",ju:true},
    cervical_radic:{main:"shinkyu",sub:"kyosei",why:"神経のまわりの炎症と痛みには鍼灸治療が向いています。首を反らす負担を減らすため、姿勢の矯正を組み合わせます。",
      body:"首の骨のあいだから腕へ向かう神経が出ています。骨の変形や椎間板のふくらみで神経の出口が狭くなると、腕や手にしびれ・痛みが走ります。",medical:"parallel"},
    tos:{main:"kyosei",sub:"shinkyu",why:"首の付け根から鎖骨まわりの硬くなった筋肉を手技療法でゆるめ、神経のまわりの痛み・しびれには鍼灸治療を使います。なで肩・猫背には姿勢矯正を組み合わせます。",
      body:"腕へ向かう神経と血管は、首の付け根の筋肉や鎖骨・肋骨のすき間を通ります。姿勢がくずれるとそのすき間が狭くなり、腕を上げたときにしびれやだるさが出ます。"},
    whiplash:{main:"shinkyu",sub:"seitai",why:"痛みの強い時期は鍼灸治療で炎症と筋肉の緊張をしずめ、回復に合わせて手技療法で動きを戻します（自賠責保険が使えることが多いです）。",
      body:"追突の衝撃で首がむちのようにしなり、首の筋肉や靭帯が引き伸ばされます。数日たってから痛みや頭痛が強くなることもあります。",medical:"first"},
    frozen:{main:"shinkyu",sub:"seitai",why:"夜もうずく炎症の時期は鍼灸治療で痛みをしずめ、痛みが落ち着いたら手技療法で固まった関節の動きを少しずつ広げます。",
      body:"肩の関節を包む袋（関節包）に炎症が起き、やがて縮んで硬くなります。そのため腕が上がらない・背中に回らない状態になり、時期に合わせた施術が大切です。"},
    rotator:{main:"shinkyu",sub:"seitai",why:"傷んだ腱のまわりの痛みと炎症には鍼灸治療を中心に、まわりの筋肉の負担を手技療法で減らします。力が入らないときは整形外科で画像の確認もおすすめします。",
      body:"腕を持ち上げるときに働く肩の深い筋肉（腱板）の腱は、年齢とともに傷みやすく、60代に多いです。傷むと腕を上げる力が弱くなり、夜に痛むこともあります。",medical:"parallel"},
    impinge:{main:"kyosei",sub:"seitai",why:"肩甲骨まわりと肩の筋肉を手技療法でゆるめて動きを出し、肩の中の腱の痛みは鍼灸治療でしずめます。肩甲骨の位置がくずれているときは姿勢矯正も組み合わせます。",
      body:"腕を上げると、肩の中の腱が骨と骨のすき間を通ります。猫背や肩甲骨の動きの悪さでそのすき間が狭くなると、腱が挟まって痛みます。"},
    back_myofascial:{main:"seitai",sub:"kyosei",why:"背中の筋肉と筋膜のこわばりを手技療法でゆるめ、背中が丸くなる姿勢を矯正して負担がかからないようにします。",
      body:"背骨を支える筋肉は、同じ姿勢や片寄った使い方が続くと硬くなり、筋肉を包む膜（筋膜）どうしが張りついて、動くたびに痛みが出ます。"},
    intercostal:{main:"shinkyu",sub:"seitai",why:"肋骨に沿った神経の痛みには鍼灸治療が向いています。背中や胸まわりの筋肉の緊張を手技療法でゆるめます。",
      body:"肋骨のあいだには神経が通っています。姿勢や筋肉の緊張で刺激されると、肋骨に沿ってピリッと走る痛みになります。帯状疱疹の前ぶれのこともあるので、発疹が出たら医療機関へ。"},
    chronic_lbp:{main:"kyosei",sub:"seitai",why:"硬くなった腰・お尻・太もも裏の筋肉を手技療法でゆるめ、深い筋肉のこわばりと痛みには鍼灸治療を使います。骨盤のかたむきが強いときは骨盤矯正を組み合わせます。",
      body:"腰痛の多くは、画像では原因が見つからない「非特異的腰痛」です。骨盤のかたむきや股関節の硬さで腰の筋肉ばかりが働き、疲れがたまって重だるさが続きます。"},
    acute_lbp:{main:"shinkyu",sub:"seitai",why:"動けないほどの急な痛みには、鍼灸治療（ハイボルテージ）で痛みと筋肉の過剰な緊張をすばやくしずめ、落ち着いたら手技療法で動きを戻します（ケガとして保険が使えることがあります）。",
      body:"重い物を持つなどのきっかけで、腰の筋肉や関節が軽く傷つき、体を守ろうとして筋肉が一気に固まります。これが「ぎっくり腰」の強い痛みと動けなさです。",ju:true},
    disc_hernia:{main:"shinkyu",sub:"kyosei",why:"神経まわりの痛み・しびれには鍼灸治療を中心に、前かがみの負担を減らす姿勢・骨盤の矯正を組み合わせます。力が入らないときは整形外科も受診してください。",
      body:"背骨の骨と骨のあいだにはクッション（椎間板）があります。前かがみや座る姿勢で圧がかかり、中身が後ろへ飛び出すと、脚へ向かう神経に触れて痛み・しびれが出ます。",medical:"parallel"},
    stenosis:{main:"shinkyu",sub:"seitai",why:"医療機関で確認したうえで、鍼灸治療で神経まわりの血の巡りを上げ、手技療法で腰とお尻の筋肉の緊張をゆるめます。",
      body:"年齢とともに背骨の中の神経の通り道（脊柱管）が狭くなります。立ったり歩いたりすると神経が圧迫されて脚がしびれ、前かがみで休むと通り道が広がって楽になります。",medical:"first"},
    facet:{main:"kyosei",sub:"shinkyu",why:"反り腰で緊張した腰の筋肉を手技療法でゆるめ、背骨の小さな関節まわりの痛みを鍼灸治療でしずめます。骨盤のかたむきには骨盤矯正を組み合わせます。",
      body:"背骨どうしは後ろ側の小さな関節（椎間関節）でつながっています。反り腰になるとこの関節どうしが押しつけられ、反ったときに腰の片側が痛みます。"},
    si_joint:{main:"kyosei",sub:"seitai",why:"骨盤まわり・お尻の筋肉を手技療法でゆるめて関節の負担を減らし、痛みには鍼灸治療を使います。骨盤のつなぎ目のずれには骨盤矯正を組み合わせます。",
      body:"骨盤の後ろには、背骨の土台（仙骨）と骨盤をつなぐ仙腸関節があります。産後やかたよった姿勢でこの関節がゆるんだり固まったりすると、お尻の上が痛みます。"},
    hip_oa:{main:"seitai",sub:"shinkyu",why:"股関節まわりの筋肉をゆるめて動きを保つ手技療法を中心に、痛みには鍼灸治療を組み合わせます。体重をかけられないほどなら整形外科で確認を。",
      body:"股関節の骨の表面をおおう軟骨が少しずつすり減ると、関節が硬くなり、歩き始めや立ち上がりで痛みます。日本では女性に多く、生まれつきの形が影響することもあります。",medical:"parallel"},
    piriformis:{main:"shinkyu",sub:"seitai",why:"お尻の奥の筋肉は手が届きにくいため、鍼灸治療で直接ゆるめ、手技療法とストレッチで硬くなりにくくします。",
      body:"お尻の奥にある梨状筋のすぐ下を、脚へ向かう坐骨神経が通っています。長く座るなどで梨状筋が硬くなると神経を圧迫し、お尻から脚に響きます。"},
    knee_oa:{main:"shinkyu",sub:"kyosei",why:"膝の痛みには鍼灸治療を中心に、O脚や骨盤・股関節のかたむきで膝の内側に負担が集まらないよう、矯正で脚全体のバランスを整えます。",
      body:"膝の軟骨は年齢とともにすり減り、日本では40歳以上の女性の約6割にX線で変化が見られます。軟骨が減ると骨どうしの間が狭くなり、立ち上がり・階段で痛みます。"},
    meniscus:{main:"shinkyu",sub:"seitai",why:"引っかかりや動かなくなる症状があるときは、まず整形外科でMRIなどの確認を。そのうえで鍼灸治療で痛みをしずめ、手技療法で膝まわりの筋肉を整えます。",
      body:"膝の骨と骨のあいだには、C字形のクッション（半月板）があります。ひねる動きで傷つくと、めくれた部分が挟まって引っかかったり、急に動かなくなったりします。",medical:"first"},
    knee_ligament:{main:"shinkyu",sub:"seitai",why:"ぐらつきがあるときは靭帯が切れていないか整形外科で確認を。そのうえで鍼灸治療で腫れと痛みをしずめ、手技療法で筋力・動きを取り戻します。",
      body:"膝は4本の主な靭帯で支えられています。スポーツでひねったりぶつけたりして靭帯が伸びたり切れたりすると、膝がぐらつき、腫れます。",medical:"first",ju:true},
    pes:{main:"shinkyu",sub:"seitai",why:"腱の付け根の炎症には鍼灸治療が向いています。太ももの内側・裏側の筋肉の硬さを手技療法とストレッチでゆるめます。",
      body:"膝の内側の少し下には、太ももの3つの筋肉の腱がまとまって付いています（鵞足）。膝の曲げ伸ばしをくり返すと、ここがこすれて炎症を起こします。"},
    jumper:{main:"shinkyu",sub:"seitai",why:"お皿の下の腱の炎症には鍼灸治療を中心に、太もも前の筋肉の硬さを手技療法とストレッチでゆるめて腱を引っぱる力を減らします。",
      body:"太もも前の大きな筋肉は、お皿の下の腱（膝蓋腱）を通してすねの骨につながっています。ジャンプやダッシュのたびに腱が強く引っぱられ、傷みます。成長期に多いです。"},
    ankle_sprain:{main:"shinkyu",sub:"seitai",why:"腫れと痛みの時期は鍼灸治療（ハイボルテージ）で炎症をしずめ、回復期は手技療法で足首の動きとバランスを取り戻します（ケガとして保険が使えることがあります）。",
      body:"足首を内側にひねると、外くるぶしの靭帯が引き伸ばされます。しっかり治さないと靭帯がゆるんだままになり、捻挫をくり返しやすくなります。",ju:true},
    plantar:{main:"shinkyu",sub:"seitai",why:"かかとの付け根の炎症には鍼灸治療が向いています。ふくらはぎと足裏の硬さを手技療法とストレッチでゆるめます。",
      body:"足の裏には、かかとから指の付け根まで弓のように張る膜（足底腱膜）があります。立ち仕事や体重の負担で付け根に小さな傷がたまり、寝ている間に縮むため朝の一歩目が痛みます。"},
    achilles:{main:"shinkyu",sub:"seitai",why:"腱の炎症には鍼灸治療を中心に、ふくらはぎの硬さを手技療法とストレッチでゆるめて腱の負担を減らします。",
      body:"ふくらはぎの筋肉はアキレス腱を通してかかとの骨につながっています。走る・跳ぶをくり返すと、ふくらはぎが硬いほど腱が強く引っぱられて傷みます。"},
    bunion:{main:"kyosei",sub:"seitai",why:"足裏・ふくらはぎ・足指まわりの筋肉を手技療法でゆるめ、痛みには鍼灸治療を使います。足のアーチを支えるためにインソールや足の調整を組み合わせます。",
      body:"足には縦と横のアーチがあり、体重を分散しています。横のアーチがつぶれると親指が外側へ曲がり、付け根の骨が出っ張って靴に当たって痛みます。"},
    tennis:{main:"shinkyu",sub:"seitai",why:"肘の外側の腱の付け根の痛みには鍼灸治療が向いています。前腕の筋肉の硬さを手技療法でゆるめます。",
      body:"手首を反らす筋肉は肘の外側の骨に付いています。物をつかむ・ひねる動作をくり返すと、この付け根に小さな傷がたまって痛みます。"},
    dequervain:{main:"shinkyu",sub:"seitai",why:"腱とその通り道の炎症には鍼灸治療を中心に、前腕・親指まわりの筋肉を手技療法でゆるめます。",
      body:"親指を動かす2本の腱は、手首の親指側にあるトンネルを通ります。抱っこやスマホなどで親指を使いすぎると、腱とトンネルがこすれて腫れ、痛みます。"},
    trigger:{main:"shinkyu",sub:"seitai",why:"指の付け根の腱の通り道の炎症には鍼灸治療が向いています。改善しにくいときは整形外科の治療も選べます。",
      body:"指を曲げる腱は、指の付け根のトンネル（腱鞘）を通ります。腱や腱鞘が厚くなると引っかかり、無理に伸ばすとカクッと跳ねるように動きます。",medical:"parallel"},
    carpal:{main:"shinkyu",sub:"seitai",why:"手首での神経の圧迫には鍼灸治療を中心に、手首・前腕の筋肉を手技療法でゆるめます。親指の付け根がやせてきたら整形外科へ。",
      body:"手首の手のひら側には、骨と靭帯でできたトンネル（手根管）があり、指へ向かう神経が通っています。ここが狭くなると神経が圧迫され、夜や明け方に指がしびれます。",medical:"parallel"},
    tension_ha:{main:"seitai",sub:"kyosei",why:"首・肩・頭の筋肉の緊張をゆるめる手技療法を中心に、うつむき姿勢を矯正して頭痛が起きにくい状態にします。",
      body:"首の後ろや頭をおおう筋肉が長い時間緊張すると、血の巡りが悪くなって神経が刺激され、頭全体が締めつけられるように痛みます。"},
    migraine:{main:"seitai",sub:"shinkyu",why:"片頭痛の診断と薬は医療機関で。そのうえで、首・肩のこりや生活のリズムを整える手技療法・鍼灸治療で、頭痛が起きにくい体づくりをお手伝いします。",
      body:"片頭痛は、脳の血管が広がり、まわりの神経に炎症が起きて、ズキズキ脈打つ痛みになると考えられています。光や音がつらい・吐き気をともなうことがあります。",medical:"first"},
  };
  // メンテナンス期に組み込む SIXPAD（シックスパッド：EMSで筋肉を動かすトレーニング機器）
  // 部位で鍛える場所を変える。妊娠中・産後は電気を使わないので出さない
  const SIXPAD_TARGET={
    trunk:{where:"お腹・背中（体幹）",why:"体幹の深い筋肉が弱いと、骨盤や背骨を支えきれず、腰や首・肩の筋肉に負担が戻ってきます。"},
    legs:{where:"太もも・ふくらはぎ（脚）",why:"太もも・ふくらはぎの筋肉が弱いと、膝や足首の関節で体重を受け止めることになり、痛みがぶり返しやすくなります。"},
  };
  function sixpadFor(a,plan){
    if(a&&a.pregnant==="yes") return null;
    const t=a&&["knee","ankle"].includes(a.region)?SIXPAD_TARGET.legs:SIXPAD_TARGET.trunk;
    const m=plan?plan.phases[3]:null;
    return {name:"SIXPAD（シックスパッド）",where:t.where,
      effect:"EMS（電気の刺激）で筋肉を自動で動かし、自分では鍛えにくい深い筋肉までトレーニングします。痛みが落ち着いたあとの体を支える力をつけ、くり返しを防ぎます。",
      why:t.why+"メンテナンス期は、手技療法・鍼灸治療で整えた状態を保つために、SIXPADで"+t.where+"の筋肉を鍛えます。",
      when:"安定期のあと",freq:m?m.freq:null,
      trial:"はじめての方は、SIXPADの体験から始められます。",menus:["SIXPAD 体験","SIXPAD","SIXPAD 回数券"],
      caution:"ペースメーカーなど体に医療用の電子機器を入れている方、妊娠中の方は使えません。"};
  }
  // 状態から施術のおすすめ（手技療法・矯正・鍼灸治療）を作る
  function careFor(condId,a,plan){
    const c=CARE[condId]; if(!c) return null;
    const S=symptomLogic(); const cond=S&&S.CONDITIONS?S.CONDITIONS.find(x=>x.id===condId):null;
    const preg=a&&a.pregnant==="yes";
    const menu=k=>{ const m=APPROACH_INFO[k].menus.filter(x=>!(preg&&/ハイボルテージ/.test(x))); return {...APPROACH_INFO[k],menus:m}; };
    const notes=[];
    const acuteTrauma=a&&["trauma","lifting","sleep","sports"].includes(a.cause)&&(a.onset==="1w"||a.onset==="1m");
    if(c.ju&&acuteTrauma) notes.push("ケガ（捻挫・打撲など）の場合は健康保険が使えることがあります。来院時にいつ・どうして痛めたかをお聞きします。");
    if(cond&&cond.ins&&cond.ins.acu) notes.push("医師の同意書があれば、鍼灸を保険で受けられる症状です。");
    if(a&&a.cause==="traffic") notes.push("交通事故は自賠責保険で施術を受けられることが多いです。");
    if(preg) notes.push("妊娠中・産後は電気を使わず、体調に合わせた姿勢と施術を選びます。");
    // 当院のメインは手技療法と鍼灸治療。矯正は姿勢・骨盤が関わる状態にだけ組み合わせる
    const mainKey=["seitai","shinkyu"].includes(c.main)?c.main:(c.sub==="shinkyu"?"shinkyu":"seitai");
    const subKey=mainKey==="seitai"?"shinkyu":"seitai";
    const withKyosei=c.main==="kyosei"||c.sub==="kyosei";
    const schedule=plan?{months:plan.months,weeks:plan.totalWeeks,visits:plan.visits,
      steps:plan.phases.map(p=>({name:p.name,weeks:p.weeks,freq:p.freq,perWeek:p.perWeek}))}:null;
    return {main:menu(mainKey),sub:menu(subKey),extra:withKyosei?menu("kyosei"):null,why:c.why,body:c.body,notes,schedule,maintenance:sixpadFor(a,plan),
      months:plan?plan.months:null,weeks:plan?plan.totalWeeks:null,firstFreq:plan?plan.phases[0].freq:null};
  }

  // 通院への考えに合わせた、患者様へのひとこと（体の仕組みとともに）
  function visitNote(a,plan){
    const p=plan&&plan.phases?plan.phases[0]:null;
    const first=p?`最初の${p.weeks}週は${p.freq}`:"最初は間隔を詰めて";
    return {
      keep:"よい状態を長く保てるよう、改善期・安定期のあとのメンテナンス期まで続ける計画にしています。体は使い方のくせで少しずつ元に戻ろうとするため、間隔をあけながら定期的に整えるのが効果的です。",
      regular:"決まったペースで通っていただくと、毎回の体の変化を確かめながら計画を見直せます。良くなるにつれて通う間隔をあけていきます。",
      improve:`${first}の通院で変化を確かめ、再評価のときに良くなっているかを一緒に確認します。変化が分かってから続けるかどうかを決めていただけます。`,
      follow:"初回の検査のあと、施術者が通う間隔と期間をはっきりご説明します。体の変化に合わせて、再評価のたびに計画を調整します。",
      once:`1回の施術で楽になることもありますが、硬くなった筋肉や関節、刺激された神経が落ち着くには時間がかかります。体の組織は数週間〜数ヶ月かけて入れかわるため、施術の効果が戻ってしまう前に次の施術を重ねることが大切です。${first}の通院がおすすめです。`,
      multiple:`おっしゃるとおりです。施術の効果が残っているうちに次の施術を重ねると、体が良い状態を覚えていきます。${first}と間隔を詰め、良くなるにつれて間隔をあけていきます。`,
    }[a&&a.attitude]||null;
  }

  // ---------- 受診の判断（すぐ病院／まず検査／整骨院で見る） ----------
  function triage(a,match){
    const rf=(a.redflags||[]).map(v=>RED_FLAGS.find(r=>r.v===v)).filter(Boolean);
    const reasons=[]; const depts=[];
    const add=(why,dept)=>{ if(why&&!reasons.includes(why)) reasons.push(why); if(dept&&!depts.includes(dept)) depts.push(dept); };
    const em=rf.filter(r=>r.level==="emergency");
    if(em.length){ em.forEach(r=>add(r.label+"：" +r.why,r.dept));
      return {level:"emergency",title:"すぐに救急を受診してください",lead:"命や体の機能に関わる病気の可能性があります。迷ったら119番、または救急安心センター（#7119）に相談してください。",reasons,depts}; }
    rf.forEach(r=>add(r.label+"："+r.why,r.dept));
    if(a.traffic_doctor==="no") add("交通事故のあとは、まず医療機関で診察を受けてください（自賠責保険の手続きにも診断書が必要です）","整形外科");
    if(a.weight_bear==="no") add("体重をかけられない痛みは、骨折などをレントゲンで確かめる必要があります","整形外科");
    if(a.walk_rest==="yes") add("歩くと脚がしびれ、休むと楽になる症状は、腰の神経の通り道が狭くなっていないか確かめる必要があります","整形外科");
    if(a.numb_side==="both") add("両側のしびれは、首や腰の脊髄の確認が必要なことがあります","整形外科（脊椎）");
    if(a.symptom==="pulse"||(Array.isArray(a.detail)&&a.detail.includes("nausea"))) add("ズキズキする頭痛・吐き気をともなう頭痛は、はじめてのとき・いつもと違うときは医療機関で確かめてください","脳神経内科・頭痛外来");
    const top=match&&match.top&&match.top[0];
    if(top&&match.confidence!=="low"&&CARE[top.id]&&CARE[top.id].medical==="first") add(`「${top.name}」の可能性があり、画像検査などで確かめてから施術を決めるのが安心です`,(top.id==="migraine"?"脳神経内科・頭痛外来":"整形外科"));
    if(reasons.length) return {level:"hospital",title:"まず医療機関で検査を受けてください",lead:"整骨院の施術の前に、医療機関で原因を確かめるのがおすすめです。検査で問題がなければ、下の計画で当院で施術できます。",reasons,depts};
    const par=top&&CARE[top.id]&&CARE[top.id].medical==="parallel";
    if(Array.isArray(a.detail)&&a.detail.includes("weak")) add("力が入りにくい場合は、神経や腱の状態を整形外科でも確かめておくと安心です","整形外科");
    else if(par) add("施術で良くならないとき、しびれや力の弱さが強くなるときは、整形外科でも確かめてください","整形外科");
    return {level:"clinic",title:"整骨院で一度、体の状態を見せてください",lead:"アンケートからは、整骨院で施術できる体の状態の可能性が高いです。初回に検査をして、可能性のある症状を確かめます。",reasons,depts};
  }

  function answerKeys(a){
    const k=[];
    if(a.symptom) k.push("s:"+a.symptom);
    (Array.isArray(a.detail)?a.detail:[]).forEach(v=>k.push("d:"+v));
    ["age","sex","pregnant","onset","cause","walk_rest","weight_bear","numb_side"].forEach(id=>{ if(has(a,id)) k.push("q:"+id+"="+a[id]); });
    return k;
  }
  // 近い症状のパターン（上位3つと確からしさ）。答えが足りないときは null
  function matchSymptoms(answers){
    const a=answers||{}; const S=symptomLogic();
    if(!S||!S.CONDITIONS||!a.region||!has(a,"symptom")) return null;
    const regs=SYM_REGIONS[a.region]||[];
    const f=new Set(toSymptomFactors(a)); const keys=new Set(answerKeys(a));
    const list=S.CONDITIONS.filter(c=>regs.includes(c.region)).map(c=>{
      let score=0; const hits=[];
      Object.entries(c.w).forEach(([k,w])=>{ if(f.has(k)){ score+=w; if(w>0) hits.push(S.labelOf?S.labelOf(k):k); } });
      Object.entries(EXTRA[c.id]||{}).forEach(([k,w])=>{ if(keys.has(k)) score+=w; });
      return {id:c.id,score,hits,logw:Math.log(PRIOR[c.id]||1)+MATCH_K*score};
    });
    if(!list.length) return null;
    const m=Math.max(...list.map(x=>x.logw));
    const tot=list.reduce((t,x)=>t+Math.exp(x.logw-m),0);
    list.forEach(x=>{ x.p=Math.exp(x.logw-m)/tot; });
    list.sort((x,y)=>y.p-x.p);
    const top=list.slice(0,3).map(x=>{ const c=S.CONDITIONS.find(y=>y.id===x.id); const info=PATIENT_INFO[x.id]||{name:c.name,desc:""};
      return {id:x.id,name:info.name,desc:info.desc,staffName:c.name,pct:Math.round(x.p*100),hits:x.hits.slice(0,4),tests:c.tests,care:c.care}; });
    const p1=list[0].p, p2=list[1]?list[1].p:0;
    const confidence=p1>=0.55&&p1-p2>=0.2?"high":p1>=0.35?"mid":"low";
    return {version:MATCH_VERSION,confidence,confidenceLabel:{high:"可能性が高い",mid:"可能性がある",low:"いくつかの可能性"}[confidence],top};
  }

  // 状態の型（患者様の回答だけで決める。症状チェッカーの候補はスタッフ画面の参考にだけ出す）
  function decideType(a){
    if(a.symptom==="numb"||a.symptom==="leg") return "nerve";
    if(a.region==="ankle"&&a.symptom==="toe") return "foot";
    if(a.cause==="sports") return "tendon";
    if(a.onset==="1w"&&["trauma","lifting","sleep"].includes(a.cause)) return "acute";
    if(["knee","hip"].includes(a.region)&&a.age==="60s") return "joint";
    return "chronic";
  }

  // 保留・受診の理由（あればフリーパスを出さない）
  function holdReasons(a){
    const r=[];
    if(a.cause==="traffic") r.push(a.traffic_doctor==="no"?"交通事故のあとは、まず整形外科など医療機関を受診してください（自賠責保険の手続きにも診断が必要です）":"交通事故は自賠責保険で施術できることが多いため、料金プランは来院時に手続きと合わせてご案内します");
    if(a.symptom==="pulse") r.push("ズキズキ脈打つ頭痛は片頭痛の可能性があります。はじめての頭痛・いつもと違う頭痛は、先に医療機関で確認してください");
    if(a.numb_side==="both") r.push("両側のしびれは、首や腰の神経の確認が必要なことがあります。施術者が検査してからプランを決めます");
    if(a.weight_bear==="no") r.push("体重をかけられない痛みは、骨折などの確認が必要なことがあります。施術者が確認してからプランを決めます");
    if(a.walk_rest==="yes") r.push("歩くと脚がしびれて休むと楽になる症状は、医療機関での確認をおすすめします。確認後にプランを決めます");
    return r;
  }

  function freqLabel(perWeek){
    if(perWeek==null) return "未回答";
    if(perWeek>=3) return "週3回";
    if(perWeek>=2.5) return "週2〜3回";
    if(perWeek>=2) return "週2回";
    if(perWeek>=1.5) return "週1〜2回";
    if(perWeek>=1) return "週1回";
    if(perWeek>=0.5) return "2週に1回";
    return "月1回";
  }

  // ---------- 症状改善期間（フリーパスとは別に計算） ----------
  function improvementPlan(a,type){
    const tp=TYPE_PLAN[type];
    const factors=[];
    let k=1;
    if(a.age==="60s"){ k*=1.3; factors.push("60代以上"); }
    if((a.onset==="6m"||a.onset==="1y")&&type!=="chronic"){ k*=1.2; factors.push("3ヶ月以上続いている"); }
    if(Number.isInteger(a.pain)&&a.pain>=7){ k*=1.15; factors.push("痛みが強い（7以上）"); }
    if(a.life==="high"||a.life==="severe"){ k*=1.15; factors.push("生活への支障が大きい"); }
    if(a.recur==="monthly"||a.recur==="always"){ k*=1.2; factors.push("くり返している"); }
    const possible=a.freq!=null?Number(a.freq):null;
    let ext=1;
    if(possible!=null&&possible<tp.freq[0]){ ext=Math.min(1.5,Math.sqrt(tp.freq[0]/possible)); factors.push("通える回数に合わせて期間を長めに"); }
    const phases=tp.weeks.map((w,i)=>{
      const kk=i<2?k*ext:k;
      const weeks=Math.max(1,Math.round(w*kk));
      const rec=tp.freq[i];
      const perWeek=possible!=null?Math.min(rec,possible):rec;
      return {...PHASE_INFO[i],weeks,recommendedPerWeek:rec,perWeek,freq:freqLabel(perWeek),treat:[...TREAT[type][i]],home:[...PHASE_INFO[i].home]};
    });
    phases.push({...PHASE_INFO[3],weeks:null,recommendedPerWeek:MAINT_FREQ,perWeek:possible!=null?Math.min(MAINT_FREQ,possible):MAINT_FREQ,
      freq:freqLabel(possible!=null?Math.min(MAINT_FREQ,possible):MAINT_FREQ)+"〜月1回",treat:["体の状態のチェック","メンテナンスの手技療法・鍼灸治療","SIXPAD（EMSで体を支える筋肉のトレーニング）"],home:[...PHASE_INFO[3].home]});
    const totalWeeks=phases.slice(0,3).reduce((t,p)=>t+p.weeks,0);
    const visits=Math.round(phases.slice(0,3).reduce((t,p)=>t+p.weeks*p.perWeek,0));
    return {phases,totalWeeks,months:Math.max(1,Math.ceil(totalWeeks/4.345)),visits,factors,possiblePerWeek:possible};
  }

  // 契約期間の中で通う回数の見込み（改善期間の頻度＋その後はメンテナンスの頻度）
  function expectedVisits(plan,months){
    let weeksLeft=months*4.345, v=0;
    for(const p of plan.phases){
      const w=p.weeks==null?weeksLeft:Math.min(p.weeks,weeksLeft);
      v+=w*p.perWeek; weeksLeft-=w;
      if(weeksLeft<=0) break;
    }
    return Math.round(v);
  }

  // ---------- フリーパス（契約期間は改善期間とは別に計算） ----------
  function passRecommendation(a,plan,pricing){
    const P=normalizePricing(pricing);
    const maintainWanted=["prevent","posture"].includes(a.goal)||["monthly","always","months"].includes(a.recur)||["keep","regular"].includes(a.attitude);
    const supportMonths=plan.months+(maintainWanted?3:0);
    const options=PLAN_OPTIONS.map(o=>{
      const total=P[o.id];
      const visits=expectedVisits(plan,o.months);
      return {...o,total,monthly:total!=null?Math.round(total/o.months):null,visits,
        perVisitEquivalent:total!=null&&visits>0?Math.round(total/visits):null,
        perVisitTotal:P.perVisit!=null?P.perVisit*visits:null,available:total!=null};
    });
    const available=options.filter(o=>o.available);
    const perVisitVisits=expectedVisits(plan,Math.max(plan.months,1));
    const perVisitOption={...PER_VISIT,total:P.perVisit,visits:perVisitVisits,perVisitTotal:P.perVisit!=null?P.perVisit*perVisitVisits:null,available:P.perVisit!=null};
    const reasons=[];
    let pick=null, choice=null;
    const possible=plan.possiblePerWeek;
    if(!available.length){ choice=a.attitude==="once"?PER_VISIT.id:HOLD.id; reasons.push("フリーパスの料金がまだ設定されていません"); }
    else if(possible!=null&&possible<=0.5){ choice=PER_VISIT.id; reasons.push(`通える頻度（${freqLabel(possible)}）だと、通い放題より1回ずつのお支払いのほうが合っています`); }
    else{
      pick=available.find(o=>o.months>=supportMonths*0.8)||available[available.length-1];
      reasons.push(`改善の目安は約${plan.months}ヶ月${maintainWanted?"、くり返さないためのメンテナンスを含めて約"+supportMonths+"ヶ月":""}のため、${pick.label}が合っています`);
      if(pick.months<supportMonths*0.8) reasons.push(`より長いプランは料金が未設定のため、いちばん長い${pick.label}をご案内しています`);
      if(P.perVisit!=null&&pick.perVisitTotal!=null){
        if(pick.perVisitTotal<=pick.total){ reasons.push(`見込みの通院（${pick.visits}回）では都度払い（約¥${fmt(pick.perVisitTotal)}${P.perVisitFrom?"〜":""}）のほうが安くなります`); choice=PER_VISIT.id; }
        else reasons.push(`見込みの通院（${pick.visits}回）を都度払いにすると約¥${fmt(pick.perVisitTotal)}${P.perVisitFrom?"〜":""}。${pick.label}なら1回あたり約¥${fmt(pick.perVisitEquivalent)}です`);
      }
      if(!choice) choice=pick.id;
      if(possible!=null) reasons.push(`通える頻度（${freqLabel(possible)}）で、最初の${plan.phases[0].weeks}週は${plan.phases[0].freq}の通院を目安にしています`);
    }
    let respectNote=null;
    if(a.attitude==="once"&&choice!==PER_VISIT.id&&choice!==HOLD.id){
      respectNote=`「一回でよくなると思っている」とのお考えなので、まずは都度払いで変化を確かめるのがおすすめです。${(options.find(o=>o.id===choice)||{}).label}は参考として、回数が必要な理由と一緒にご説明ください`;
      choice=PER_VISIT.id;
    }
    if(a.attitude==="follow") reasons.push("「先生の指示に従うのが近道」とのお考えなので、初回の検査のあとに期間と通い方をはっきりお伝えしてください");
    if(P.perVisit==null) reasons.push("都度払いの料金は院でご案内します（管理画面で未設定）");
    const recommended=choice===PER_VISIT.id?perVisitOption:choice===HOLD.id?{...HOLD}:options.find(o=>o.id===choice);
    return {choice,recommended,options,perVisit:perVisitOption,reasons,respectNote,supportMonths,maintainWanted,reference:pick&&pick.id!==choice?pick.id:null};
  }
  function fmt(n){ return n==null?"—":Math.round(n).toLocaleString("ja-JP"); }

  // 月別ロードマップ（契約期間と改善期間の長いほう＋1ヶ月、最大12ヶ月）
  function roadmap(plan,months){
    const n=Math.min(12,Math.max(months||0,plan.months+1));
    const bounds=[]; let s=0;
    plan.phases.forEach(p=>{ const e=p.weeks==null?Infinity:s+p.weeks; bounds.push({p,s,e}); s=e; });
    const out=[];
    for(let m=1;m<=n;m++){
      const ms=(m-1)*4.345, me=m*4.345;
      const inMonth=bounds.filter(b=>b.s<me&&b.e>ms);
      const visits=inMonth.reduce((t,b)=>t+(Math.min(b.e,me)-Math.max(b.s,ms))*b.p.perWeek,0);
      const main=inMonth.reduce((x,b)=>{ const w=Math.min(b.e,me)-Math.max(b.s,ms); return !x||w>x.w?{b,w}:x; },null);
      out.push({month:m,phase:main.b.p.name,phases:inMonth.map(b=>b.p.name),visits:Math.round(visits),freq:main.b.p.freq,goal:main.b.p.goal});
    }
    return out;
  }
  // 再評価の時期（初期の終わり・改善期の終わり・安定期の終わり）
  function reevaluations(plan){
    let w=0; const out=[];
    plan.phases.slice(0,3).forEach(p=>{ w+=p.weeks; out.push({week:w,label:`${p.name}の終わり（約${w}週後）`}); });
    return out;
  }
  function painLabel(v){
    if(!Number.isInteger(v)) return "未回答";
    if(v===0) return "痛みなし"; if(v<=3) return "軽い"; if(v<=6) return "中くらい"; return "強い";
  }
  function bodyIssues(a,type,plan){
    const out=[];
    if(type==="acute") out.push("急な痛みで、炎症が起きている時期の可能性");
    if(type==="nerve") out.push("神経への負担（しびれ・放散痛）");
    if(type==="chronic") out.push("筋肉の緊張・姿勢のくせがたまっている");
    if(type==="joint") out.push("関節の動きの低下・まわりの筋力の低下");
    if(type==="tendon") out.push("使いすぎによる腱・付着部の負担");
    if(type==="foot") out.push("足の形・使い方による負担");
    if(a.desk==="gt5"||a.desk==="2to5") out.push("デスクワーク・スマホによる姿勢の負担");
    if(["monthly","always"].includes(a.recur)) out.push("くり返しやすい体の状態（再発予防が大切）");
    if(a.life==="high"||a.life==="severe") out.push("生活への影響が大きい");
    if(plan&&plan.possiblePerWeek!=null&&plan.possiblePerWeek<plan.phases[0].recommendedPerWeek) out.push("すすめる通院回数より通える回数が少ない（おうちでのケアが大切）");
    return out;
  }

  // ---------- まとめ：判定 ----------
  function evaluate(answers,pricing){
    const a=pruneAnswers(answers);
    const complete=isComplete(a);
    const summary=QUESTIONS.filter(q=>computePath(a).includes(q.id)).map(q=>({id:q.id,label:shortLabel(q.id),value:labelFor(q.id,a[q.id],a)}));
    const base={rulesVersion:RULES_VERSION,complete,answers:a,summary,region:a.region||null,regionLabel:regionLabel(a.region),
      pain:Number.isInteger(a.pain)?a.pain:null,painLabel:painLabel(a.pain),goal:has(a,"goal")?labelFor("goal",a.goal,a):"未回答"};
    if(!complete) return {...base,status:"incomplete"};
    const rf=(a.redflags||[]).map(v=>RED_FLAGS.find(r=>r.v===v)).filter(Boolean);
    const match=matchSymptoms(a);
    const tri=triage(a,match);
    // 可能性のある症状がはっきりしているときは、その状態の型で計画を立てる（あいまいなときは回答から決める）
    const S=symptomLogic();
    const mt=match&&match.confidence==="high"&&S&&S.PLAN_TYPE?S.PLAN_TYPE[match.top[0].id]:null;
    const type=mt&&TYPE_PLAN[mt]?mt:decideType(a);
    const plan=improvementPlan(a,type);
    // 妊娠中・産後は電気・EMSを使わない
    if(a.pregnant==="yes") plan.phases.forEach(p=>{ p.treat=p.treat.filter(t=>!/EMS|電気|物理療法|ハイボルテージ/.test(t)); if(!p.treat.some(t=>t.includes("妊娠中・産後"))) p.treat.push("妊娠中・産後に合わせた姿勢での施術"); });
    // 施術のおすすめ（整体・矯正・鍼灸）は、可能性のある症状がある程度しぼれたときだけ出す
    const care=match&&match.confidence!=="low"?careFor(match.top[0].id,a,plan):null;
    const treatments=care?[...care.main.menus,...(care.sub?care.sub.menus:[]),...(care.extra?care.extra.menus:[])]:[...new Set(plan.phases.slice(0,3).flatMap(p=>p.treat))].slice(0,8);
    const common={...base,type,typeLabel:TYPE_PLAN[type].label,issues:bodyIssues(a,type,plan),treatments,plan,
      reevaluations:reevaluations(plan),match,triage:tri,care,visitNote:visitNote(a,plan)};
    if(rf.length) return {...common,status:"refer",redFlags:rf.map(r=>r.label),
      message:tri.lead,recommended:{...REFER},pass:null,roadmap:roadmap(plan,plan.months),
      reasons:["危険なサインに当てはまるため、フリーパスなどの料金プランはご案内しません。医療機関で問題がないと言われたら、下の計画を目安にご相談ください"]};
    const holds=holdReasons(a);
    if(tri.level==="hospital") tri.reasons.forEach(r=>{ if(!holds.some(h=>h.slice(0,12)===r.slice(0,12))) holds.push(r); });
    if(holds.length){
      return {...common,status:"hold",recommended:{...HOLD},reasons:holds,pass:null,roadmap:roadmap(plan,plan.months)};
    }
    const pass=passRecommendation(a,plan,pricing);
    const contractMonths=(PLAN_OPTIONS.find(o=>o.id===pass.choice)||{}).months||0;
    return {...common,status:pass.choice===HOLD.id?"hold":"ok",recommended:pass.recommended,reasons:pass.reasons,pass,
      roadmap:roadmap(plan,Math.max(contractMonths,(PLAN_OPTIONS.find(o=>o.id===pass.reference)||{}).months||0))};
  }
  function shortLabel(id){
    return {region:"気になるところ",redflags:"確認事項",age:"年代",pain:"痛みの強さ",symptom:"症状",numb_side:"しびれ",walk_rest:"歩くとしびれ",weight_bear:"体重をかけると",
      desk:"デスクワーク・スマホ",sex:"性別",pregnant:"妊娠中・産後",detail:"当てはまること",head_freq:"頭痛の頻度",onset:"発症の時期",cause:"きっかけ",traffic_doctor:"事故後の受診",recur:"くり返し",life:"生活への影響",goal:"改善目標",event:"目標の日",freq:"通院できる頻度",attitude:"通院への考え"}[id]||id;
  }

  // ---------- 施術者の変更（初回評価のあと） ----------
  // edits：{phases:[{weeks,freq,goal,treat:[..]}...4つ], recommended:"m3"|"m6"|"m12"|"per_visit"|"hold", reason:"…", reevaluation:"YYYY-MM-DD", note:"…", treatments:[..]}
  function applyStaffEdits(result,edits,pricing){
    if(!result||!edits||typeof edits!=="object") return result;
    const r=JSON.parse(JSON.stringify(result));
    r.staffEdited=true;
    if(r.plan&&Array.isArray(edits.phases)){
      edits.phases.forEach((e,i)=>{
        const p=r.plan.phases[i]; if(!p||!e) return;
        if(Number.isInteger(e.weeks)&&e.weeks>0&&i<3) p.weeks=e.weeks;
        if(typeof e.freq==="string"&&e.freq.trim()) p.freq=e.freq.trim().slice(0,30);
        if(typeof e.perWeek==="number"&&e.perWeek>=0&&e.perWeek<=7) p.perWeek=e.perWeek;
        if(typeof e.goal==="string"&&e.goal.trim()) p.goal=e.goal.trim().slice(0,100);
        if(Array.isArray(e.treat)) p.treat=e.treat.map(t=>String(t).trim()).filter(Boolean).slice(0,10);
      });
      r.plan.totalWeeks=r.plan.phases.slice(0,3).reduce((t,p)=>t+p.weeks,0);
      r.plan.months=Math.max(1,Math.ceil(r.plan.totalWeeks/4.345));
      r.plan.visits=Math.round(r.plan.phases.slice(0,3).reduce((t,p)=>t+p.weeks*p.perWeek,0));
      r.reevaluations=reevaluations(r.plan);
    }
    if(Array.isArray(edits.treatments)) r.treatments=edits.treatments.map(t=>String(t).trim()).filter(Boolean).slice(0,10);
    const P=normalizePricing(pricing);
    if(typeof edits.recommended==="string"&&r.status!=="refer"){
      const id=edits.recommended;
      const opt=PLAN_OPTIONS.find(o=>o.id===id);
      if(opt&&P[id]!=null){
        const visits=r.plan?expectedVisits(r.plan,opt.months):null;
        r.recommended={...opt,total:P[id],monthly:Math.round(P[id]/opt.months),visits,perVisitEquivalent:visits?Math.round(P[id]/visits):null,available:true};
        r.status="ok";
      }else if(id===PER_VISIT.id){ r.recommended={...PER_VISIT,total:P.perVisit,available:P.perVisit!=null}; r.status="ok"; }
      else if(id===HOLD.id){ r.recommended={...HOLD}; r.status="hold"; }
    }
    if(typeof edits.reason==="string"&&edits.reason.trim()) r.staffReason=edits.reason.trim().slice(0,600);
    if(typeof edits.reevaluation==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(edits.reevaluation)) r.reevaluationDate=edits.reevaluation;
    if(typeof edits.note==="string"&&edits.note.trim()) r.staffNote=edits.note.trim().slice(0,600);
    // 施術者が初回評価で確かめた状態（精度を見直すための記録。患者様の画面にも「施術者の確認」として出す）
    const S=symptomLogic();
    if(typeof edits.confirmedCondition==="string"&&S&&S.CONDITIONS){
      const c=S.CONDITIONS.find(x=>x.id===edits.confirmedCondition);
      if(c){ const info=PATIENT_INFO[c.id]||{name:c.name,desc:""}; r.confirmed={id:c.id,name:info.name,desc:info.desc,staffName:c.name}; }
    }
    if(r.plan){
      const months=(PLAN_OPTIONS.find(o=>o.id===(r.recommended||{}).id)||{}).months||0;
      r.roadmap=roadmap(r.plan,months);
    }
    return r;
  }

  // 生成AIに渡す内容（個人を特定する情報は入れない。判定そのものは渡すだけで変えさせない）
  function aiPayload(result){
    if(!result||result.status==="incomplete") return null;
    return {
      status:result.status,region:result.regionLabel,pain:result.pain,goal:result.goal,typeLabel:result.typeLabel||null,
      issues:result.issues||[],summary:(result.summary||[]).filter(s=>!["redflags"].includes(s.id)).map(s=>`${s.label}：${s.value}`),
      improvementMonths:result.plan?result.plan.months:null,
      phases:result.plan?result.plan.phases.map(p=>({name:p.name,weeks:p.weeks,freq:p.freq,goal:p.goal})):[],
      recommended:result.recommended?{label:result.recommended.label,total:result.recommended.total??null,monthly:result.recommended.monthly??null}:null,
      ruleReasons:result.reasons||[],
    };
  }
  // ルールで作る説明文（AIを使わないとき・AIが使えないときに出す）
  function templateExplanation(result){
    if(!result||result.status==="incomplete") return "";
    if(result.status==="refer") return result.message;
    const p=result.plan;
    const head=`${result.regionLabel}の${result.typeLabel?"「"+result.typeLabel+"」":"症状"}について、改善の目安は約${p.months}ヶ月（${p.totalWeeks}週・${p.visits}回ほど）です。`;
    const first=`まず${p.phases[0].weeks}週間は${p.phases[0].freq}で「${p.phases[0].goal}」ことを目指し、その後は${p.phases[1].freq}、${p.phases[2].freq}と少しずつ間隔をあけていきます。`;
    const tail=result.status==="hold"?"料金プランは、施術者が確認してから一緒に決めましょう。":`お支払い方法は「${result.recommended.label}」をおすすめしますが、ご都合に合わせて選べます。`;
    return head+first+tail;
  }

  const api={RULES_VERSION,RULES,MATCH_VERSION,CARE,APPROACH_INFO,careFor,triage,PRIOR,EXTRA,PATIENT_INFO,DETAIL_OPTIONS,matchSymptoms,DEFAULT_PRICING,PLAN_OPTIONS,REGIONS,RED_FLAGS,TYPE_OPTIONS,QUESTIONS,TYPE_PLAN,PHASE_INFO,NONE,
    normalizePricing,toYen,questionById,optionsOf,resolve,computePath,nextQuestion,questionAfter,questionBefore,isComplete,pruneAnswers,answer,progress,labelFor,shortLabel,
    toSymptomFactors,decideType,holdReasons,improvementPlan,expectedVisits,passRecommendation,roadmap,reevaluations,painLabel,freqLabel,
    evaluate,visitNote,sixpadFor,applyStaffEdits,aiPayload,templateExplanation,fmt};
  root.FreepassLogic=api;
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
})(typeof window!=="undefined"?window:globalThis);

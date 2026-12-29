// 個人サマリー（スタッフ別の売上・客数・客単価）と、個人マンダラ・目標（KGI／KPI／KDI）の計算ロジック
// 画面（index.html の StaffSummaryPanel・StaffMandalaPanel）から切り離した純粋な関数。テストは test/staff-goals.test.js。
(function(root){
  // ===== 技術・商品の分け方 =====
  // 商品＝会計の自費項目のうち「物販：」で始まるもの（巻き爪 物販プランと同じ書き方）と、名前に物販らしい言葉を含むもの。
  // それ以外（保険・自費の施術・回数券・フリーパス・カルテ管理料など）は技術。
  const GOODS_PREFIX="物販：";
  const GOODS_WORDS=["物販","商品","インソール","サンダル","サポーター","サプリ","テーピング販売"];
  function isGoodsLabel(label){
    const s=String(label||"");
    return s.startsWith(GOODS_PREFIX)||GOODS_WORDS.some(w=>s.includes(w));
  }

  // 会計1件を、担当スタッフごとの 技術・商品 の金額に分ける。
  // 保険分＝insurance_staff_id（鍼灸保険の分は acu_insurance_staff_id）、自費の各項目＝項目の staff_id。指定が無いもの・項目の合計とのずれは会計の担当へ。
  // 返金（is_refund のマイナス行）は全額を元の担当の技術から引く。
  // 保険の窓口負担を担当ごとに分ける：鍼灸保険の担当（acu_insurance_staff_id）があれば、
  // 柔整の分（insurance_amount−acu_insurance_amount）＝insurance_staff_id、鍼灸の分＝acu_insurance_staff_id。
  // 鍼灸の担当が無い（古い会計など）・金額が合わないときは、これまでどおり全額を insurance_staff_id へ
  function insuranceShares(p,def){
    const ins=Number(p.insurance_amount)||0;
    if(!ins) return [];
    const juStaff=p.insurance_staff_id||def;
    const acu=Number(p.acu_insurance_amount)||0;
    if(!p.acu_insurance_staff_id||acu<=0||acu>ins) return [{staffId:juStaff,amount:ins}];
    return [{staffId:juStaff,amount:ins-acu},{staffId:p.acu_insurance_staff_id,amount:acu}].filter(x=>x.amount);
  }
  function splitPayment(p){
    const def=p.staff_id||0;
    const total=Number(p.total_amount)||0;
    const m={};
    const row=sid=>(m[sid]=m[sid]||{staffId:sid,tech:0,goods:0});
    if(p.is_refund){ row(def).tech+=total; return Object.values(m); }
    const items=Array.isArray(p.jifee_items)?p.jifee_items.filter(Boolean):[];
    const ins=Number(p.insurance_amount)||0;
    insuranceShares(p,def).forEach(x=>{ row(x.staffId).tech+=x.amount; });
    let rest=total-ins;
    items.forEach(i=>{
      const a=Number(i.amount)||0;
      if(!a) return;
      rest-=a;
      const r=row(i.staff_id||def);
      if(isGoodsLabel(i.label)) r.goods+=a; else r.tech+=a;
    });
    if(rest) row(def).tech+=rest;
    const out=Object.values(m).filter(r=>r.tech||r.goods);
    return out.length?out:[{staffId:def,tech:0,goods:0}];
  }

  // 患者ごとの初めての会計日（新規・再来の判定に使う）。返金行は見ない
  function firstVisitDates(payments){
    const first={};
    (payments||[]).forEach(p=>{
      if(p.is_refund||!p.patient_name||!p.payment_date) return;
      const k=String(p.patient_name).replace(/\s/g,"");
      if(!first[k]||p.payment_date<first[k]) first[k]=p.payment_date;
    });
    return first;
  }

  const emptyRow=staffId=>({staffId,total:0,tech:0,goods:0,visits:0,techVisits:0,goodsVisits:0,newVisits:0,repeatVisits:0,judoVisits:0,shinkyuVisits:0,judoClaimVisits:0,shinkyuClaimVisits:0});
  // 保険請求（見込み）の1回あたり（SalesReport.CLAIM_PER_VISIT と同じ。読み込まれていなければ 1,000円）
  const claimPer=()=>(root.SalesReport&&root.SalesReport.CLAIM_PER_VISIT)||{ju:1000,acu:1000};

  // 期間・店舗で絞った、スタッフごとの集計。客数は「1回の来院（予約）」を1人と数える（同じ予約の会計が複数あってもまとめて1人）。
  // 総合の客数・新規・再来＝会計の担当（予約の担当）として対応した人数。回数券・フリーパスの消化や無料体験などの ¥0 の会計も数える。
  // 技術・商品の客数＝その来院でその区分の売上を担当した人数（ほかの担当の患者さんの鍼などを手伝った分も入る）。¥0 の会計は担当の技術に数える。
  // opts: {from, to, storeId|null, storeOfBooking(bookingId)->storeId, firstDates}
  function summarize(payments,opts){
    const o=opts||{};
    const firstDates=o.firstDates||firstVisitDates(payments);
    const rows={};
    const visitSeen={}; // "staffId|来院キー" → {any,tech,goods}
    const claimSeen={}; // 請求：来院ごとに1回（"ju|来院キー"／"acu|来院キー"）
    (payments||[]).forEach(p=>{
      if(!p.payment_date||(o.from&&p.payment_date<o.from)||(o.to&&p.payment_date>o.to)) return;
      if(o.storeId!=null&&o.storeOfBooking&&p.booking_id!=null&&o.storeOfBooking(p.booking_id)!==o.storeId) return;
      const visitKey=p.booking_id!=null?"b"+p.booking_id:"p"+p.id;
      const name=String(p.patient_name||"").replace(/\s/g,"");
      const isNew=!!name&&firstDates[name]===p.payment_date;
      const main=p.staff_id||0;
      const parts=splitPayment(p);
      if(!p.is_refund&&!parts.some(x=>x.staffId===main)) parts.push({staffId:main,tech:0,goods:0});
      const paymentTotal=Number(p.total_amount)||0;
      // 保険請求（見込み）：施術した人に付ける。柔整＝insurance_staff_id、鍼灸＝acu_insurance_staff_id（無ければ柔整の担当→会計の担当）。
      // 来院ごとに1回。鍼灸の償還払い（acu_reimburse）は院から請求しないので数えない
      if(!p.is_refund){
        const t=String(p.insurance_type||""), ins=Number(p.insurance_amount)||0;
        const juStaff=p.insurance_staff_id||main, acuStaff=p.acu_insurance_staff_id||p.insurance_staff_id||main;
        const isJu=/手技/.test(t)||(!t&&ins>0)||(Number(p.ju_insurance_amount)||0)>0;
        const isAcu=/鍼灸/.test(t)||(Number(p.acu_insurance_amount)||0)>0;
        if(isJu&&!claimSeen["ju|"+visitKey]){ claimSeen["ju|"+visitKey]=true; (rows[juStaff]=rows[juStaff]||emptyRow(juStaff)).judoClaimVisits++; }
        if(isAcu&&!p.acu_reimburse&&!claimSeen["acu|"+visitKey]){ claimSeen["acu|"+visitKey]=true; (rows[acuStaff]=rows[acuStaff]||emptyRow(acuStaff)).shinkyuClaimVisits++; }
      }
      parts.forEach(part=>{
        const r=rows[part.staffId]=rows[part.staffId]||emptyRow(part.staffId);
        r.tech+=part.tech; r.goods+=part.goods; r.total+=part.tech+part.goods;
        if(p.is_refund) return; // 返金は金額だけ引き、客数は数えない
        const isMain=part.staffId===main;
        const k=part.staffId+"|"+visitKey;
        const seen=visitSeen[k]=visitSeen[k]||{any:false,tech:false,goods:false};
        if(!seen.any&&isMain){ seen.any=true; r.visits++; if(isNew) r.newVisits++; else r.repeatVisits++; }
        // 客数のうち保険の来院（会計の担当で数える）：柔整＝保険区分に「手技」（区分なしで保険の負担金あり も含む）／鍼灸＝保険区分に「鍼灸」。
        // 「手技療法＋鍼灸併用」は両方に数える（統計の 保険対応・鍼保対応 と同じ数え方）
        if(isMain){
          const t=String(p.insurance_type||""), ins=Number(p.insurance_amount)||0;
          if(!seen.judo&&(/手技/.test(t)||(!t&&ins>0))){ seen.judo=true; r.judoVisits++; }
          if(!seen.shinkyu&&/鍼灸/.test(t)){ seen.shinkyu=true; r.shinkyuVisits++; }
        }
        if(!seen.tech&&(part.tech>0||(isMain&&paymentTotal===0))){ seen.tech=true; r.techVisits++; }
        if(!seen.goods&&part.goods>0){ seen.goods=true; r.goodsVisits++; }
      });
    });
    const cp=claimPer();
    return Object.values(rows).map(r=>({
      ...r,
      claimJu:r.judoClaimVisits*cp.ju, claimAcu:r.shinkyuClaimVisits*cp.acu,
      claim:r.judoClaimVisits*cp.ju+r.shinkyuClaimVisits*cp.acu,
      grand:r.total+r.judoClaimVisits*cp.ju+r.shinkyuClaimVisits*cp.acu,
      avg:r.visits?Math.round(r.total/r.visits):0,
      techAvg:r.techVisits?Math.round(r.tech/r.techVisits):0,
      goodsAvg:r.goodsVisits?Math.round(r.goods/r.goodsVisits):0,
    }));
  }

  // 並び替えの種類（POSの「総合売上順」などと同じ）
  const SORTS=[
    {key:"total",label:"総合 売上順"},{key:"visits",label:"総合 客数順"},{key:"avg",label:"総合 客単価順"},
    {key:"tech",label:"技術 売上順"},{key:"techVisits",label:"技術 客数順"},{key:"techAvg",label:"技術 客単価順"},
    {key:"goods",label:"商品 売上順"},{key:"goodsVisits",label:"商品 客数順"},{key:"goodsAvg",label:"商品 客単価順"},
    {key:"newVisits",label:"新規客数順"},{key:"repeatVisits",label:"再来客数順"},
    {key:"grand",label:"総合計（売上＋請求）順"},{key:"claim",label:"請求順"},
  ];
  // 並び替えて順位を付ける（同じ値は同じ順位）。売上比率＝全体の総合売上に占める割合
  function rank(rows,key){
    const sorted=[...rows].sort((a,b)=>(b[key]-a[key])||(b.total-a.total)||(a.staffId-b.staffId));
    const grand=rows.reduce((s,r)=>s+r.total,0);
    let prev=null,prevRank=0;
    return sorted.map((r,i)=>{
      const rk=prev!==null&&r[key]===prev?prevRank:i+1;
      prev=r[key]; prevRank=rk;
      return {...r,rank:rk,share:grand?Math.round(r.total/grand*1000)/10:0};
    });
  }

  // ===== 個人マンダラ・目標 =====
  // マンダラは 3×3：マス0＝中心（目標・KGI）、マス1〜8＝重点テーマ。画面では中心を真ん中に、1〜8を時計回りに並べる
  const MANDALA_GRID=[1,2,3,8,0,4,7,6,5];
  const LEVELS={KGI:"最終目標（KGI）",KPI:"重要指標（KPI）",KDI:"行動目標（KDI）"};
  // 自動で実績が出る指標（その月の個人サマリーの数字）。manual は毎月手入力
  const METRICS={
    manual:{label:"手入力",unit:""},
    total:{label:"総合売上",unit:"円"},
    tech:{label:"技術売上",unit:"円"},
    goods:{label:"商品売上",unit:"円"},
    visits:{label:"総合客数",unit:"人"},
    avg:{label:"総合客単価",unit:"円"},
    newVisits:{label:"新規客数",unit:"人"},
    repeatVisits:{label:"再来客数",unit:"人"},
    techVisits:{label:"技術客数",unit:"人"},
    techAvg:{label:"技術客単価",unit:"円"},
    goodsVisits:{label:"商品客数",unit:"人"},
    judoVisits:{label:"柔整（保険）客数",unit:"人"},
    shinkyuVisits:{label:"鍼灸（保険）客数",unit:"人"},
    claimJu:{label:"柔整の請求（見込み）",unit:"円"},
    claimAcu:{label:"鍼灸の請求（見込み）",unit:"円"},
    claim:{label:"請求合計（見込み）",unit:"円"},
    grand:{label:"総合計（売上＋請求）",unit:"円"},
    boardSales:{label:"月の目標ボードの売上（窓口）",unit:"円",board:"sales"},
    boardVisits:{label:"月の目標ボードの人数",unit:"人",board:"visits"},
  };
  // 月の目標ボードと同じ実績（ボードの売上＝会計の担当で分けた売上、人数＝会計のあった予約の担当の人数）
  // ボードの指標（boardSales・boardVisits）の目標は、目標を空にすると、その月のボードのスタッフの目標を使う
  function emptyMandala(){ return Array.from({length:9},(_,i)=>({cell:i,title:"",memo:""})); }
  function normalizeCells(cells){
    const base=emptyMandala();
    (Array.isArray(cells)?cells:[]).forEach(c=>{ const i=Number(c&&c.cell); if(i>=0&&i<=8) base[i]={cell:i,title:String(c.title||""),memo:String(c.memo||"")}; });
    return base;
  }
  // 達成率（%）。direction="down" は少ないほど良い（目標以下で100%、超えた分だけ下がる）
  function achievement(target,actual,direction){
    const t=Number(target),a=Number(actual);
    if(!Number.isFinite(t)||!Number.isFinite(a)||actual===null||actual===""||target===null||target==="") return null;
    if(direction==="down"){ if(a<=t) return 100; return t>0?Math.max(0,Math.round((2-a/t)*1000)/10):0; }
    if(t<=0) return a>=t?100:0;
    return Math.round(a/t*1000)/10;
  }
  // 目標1件のその月の実績：自動の指標はサマリーの数字、手入力は保存した値
  function actualOf(goal,month,summaryRow,board){
    const m=METRICS[goal.metric];
    if(m&&m.board) return board&&board.actual?(Number(board.actual[m.board])||0):(summaryRow?Number(summaryRow[m.board==="sales"?"total":"visits"])||0:0);
    if(goal.metric&&goal.metric!=="manual") return summaryRow?Number(summaryRow[goal.metric])||0:0;
    const r=goal.results&&goal.results[month];
    return r&&r.actual!==undefined&&r.actual!==null&&r.actual!==""?Number(r.actual):null;
  }
  // その月の目標：入っていればその数字。空で、ボードの指標なら月の目標ボードの数字（board.goal）
  function targetOf(goal,board){
    if(goal.target!==null&&goal.target!==undefined&&goal.target!=="") return Number(goal.target);
    const m=METRICS[goal.metric];
    if(m&&m.board&&board&&board.goal){ const v=Number(board.goal[m.board]); return v>0?v:null; }
    return null;
  }
  // 目標の名前から指標を選ぶ（「新規客数」→新規客数 など）。当てはまらなければ null（手入力のまま）
  const GUESS=[
    [/ボード.*人数|人数.*ボード/,"boardVisits"],[/ボード/,"boardSales"],
    [/総合計|売上[+＋]請求/,"grand"],[/柔整.*請求|請求.*柔整/,"claimJu"],[/鍼灸.*請求|請求.*鍼灸/,"claimAcu"],[/請求/,"claim"],
    [/鍼灸.*(客数|人数|件数|来院)/,"shinkyuVisits"],[/柔整.*(客数|人数|件数|来院)|保険.*(客数|人数)/,"judoVisits"],
    [/新規|新患/,"newVisits"],[/再来|リピート/,"repeatVisits"],
    [/技術.*単価/,"techAvg"],[/技術.*(客数|人数)/,"techVisits"],[/技術.*売上|技術売上/,"tech"],
    [/商品.*(客数|人数)|物販.*(客数|人数)/,"goodsVisits"],[/商品|物販/,"goods"],
    [/客単価|単価/,"avg"],[/客数|人数|来院数|対応数/,"visits"],[/売上/,"total"],
  ];
  function guessMetric(title){ const t=String(title||""); const hit=GUESS.find(([re])=>re.test(t)); return hit?hit[1]:null; }
  function monthRange(month){
    const [y,m]=month.split("-").map(Number);
    const last=new Date(Date.UTC(y,m,0)).getUTCDate();
    return {from:`${month}-01`,to:`${month}-${String(last).padStart(2,"0")}`};
  }

  const api={GOODS_PREFIX,isGoodsLabel,insuranceShares,splitPayment,firstVisitDates,summarize,SORTS,rank,
    MANDALA_GRID,LEVELS,METRICS,emptyMandala,normalizeCells,achievement,actualOf,targetOf,guessMetric,monthRange};
  root.StaffGoals=api;
})(typeof window!=="undefined"?window:globalThis);

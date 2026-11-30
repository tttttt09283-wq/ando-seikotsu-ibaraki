// 在庫管理表の計算（画面から切り離した関数。テストは test/inventory.test.js）
// ・仕入れ・使用・棚卸の差は inventory_moves、販売（レジで売れた数・売上）は payments.jifee_items から数える
// ・金額は整数円。分母がゼロの比率は null（画面では「—」）。期間の比率は合計から出し直す
(function(root){
  const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};
  const ratio=(a,b)=>b>0?a/b:null;

  // レジ（POS）の自費項目名。未設定なら「物販：商品名」
  function posLabelOf(item){
    const l=String((item&&item.pos_label)||"").trim();
    return l||("物販："+String((item&&item.name)||""));
  }

  // 自費項目1つがどの商品か（いちばん長く一致するラベル）
  function matchItem(label,items){
    const s=String(label||"");
    let best=null,len=0;
    (items||[]).forEach(it=>{
      const l=posLabelOf(it);
      if(l&&(s===l||s.startsWith(l))&&l.length>len){best=it;len=l.length;}
    });
    return best;
  }

  // 売れた数：qty があればそれ、なければ 金額÷売価（2個分の金額なら2個）。最低1
  function soldQty(entry,item){
    const q=parseInt(entry&&entry.qty);
    if(q>0) return q;
    const price=num(item&&item.price), amt=num(entry&&entry.amount);
    if(price>0&&amt>0) return Math.max(1,Math.round(amt/price));
    return 1;
  }

  // 会計から商品ごとの販売数・売上を出す（from〜to は "YYYY-MM-DD"。返金・練習の会計は数えない）
  function salesByItem(payments,items,from,to){
    const out={};
    (payments||[]).forEach(p=>{
      if(!p||p.is_refund||p.is_training) return;
      const d=String(p.payment_date||"");
      if((from&&d<from)||(to&&d>to)) return;
      (Array.isArray(p.jifee_items)?p.jifee_items:[]).forEach(e=>{
        const it=matchItem(e&&e.label,items);
        if(!it) return;
        const o=out[it.id]=out[it.id]||{qty:0,sales:0};
        o.qty+=soldQty(e,it); o.sales+=Math.round(num(e.amount));
      });
    });
    return out;
  }

  // 仕入れ額：入力された金額、なければ 数×原価
  const purchaseAmount=(m,item)=>m.amount!=null&&m.amount!==""?Math.round(num(m.amount)):Math.round(num(m.qty)*num(item&&item.cost));

  // 期間の在庫表。items：商品、moves：入出庫、payments：その院の会計
  function report({items,moves,payments,from,to}){
    const list=(items||[]).filter(Boolean);
    const before=from?salesByItem(payments,list,null,prevDay(from)):{};
    const inPeriod=salesByItem(payments,list,from,to);
    const rows=list.map(it=>{
      const mv=(moves||[]).filter(m=>m&&m.item_id===it.id);
      const pre=mv.filter(m=>from&&m.date<from);
      const cur=mv.filter(m=>(!from||m.date>=from)&&(!to||m.date<=to));
      const opening=pre.reduce((s,m)=>s+num(m.qty),0)-((before[it.id]||{}).qty||0);
      const pur=cur.filter(m=>m.kind==="purchase");
      const purchaseQty=pur.reduce((s,m)=>s+num(m.qty),0);
      const purchaseAmt=pur.reduce((s,m)=>s+purchaseAmount(m,it),0);
      const useQty=-cur.filter(m=>m.kind==="use").reduce((s,m)=>s+num(m.qty),0);
      const adjustQty=cur.filter(m=>m.kind==="adjust").reduce((s,m)=>s+num(m.qty),0);
      const sold=inPeriod[it.id]||{qty:0,sales:0};
      const closing=opening+purchaseQty-sold.qty-useQty+adjustQty;
      const cost=num(it.cost);
      const cogs=Math.round(sold.qty*cost);
      const useCost=Math.round(useQty*cost);
      const stockValue=Math.round(closing*cost);
      const avgStock=(opening+closing)/2;
      const reorderPoint=num(it.reorder_point);
      return {
        item:it,id:it.id,name:it.name,category:it.category||"物販",price:num(it.price),cost,
        opening,purchaseQty,purchaseAmt,soldQty:sold.qty,sales:sold.sales,useQty,useCost,adjustQty,closing,stockValue,
        cogs,grossProfit:sold.sales-cogs,
        costRate:ratio(cogs,sold.sales),            // 原価率（売上原価÷売上）
        grossMargin:ratio(sold.sales-cogs,sold.sales), // 粗利率
        salesPerPurchase:ratio(sold.sales,purchaseAmt), // 仕入れに対する売上（売上÷仕入れ）
        purchasePerSales:ratio(purchaseAmt,sold.sales), // 売上に対する仕入れ（仕入れ÷売上）
        turnover:avgStock>0?sold.qty/avgStock:null,    // 在庫回転（販売数÷平均在庫）
        reorder:reorderPoint>0&&closing<=reorderPoint,
        short:closing<0,
      };
    });
    const sum=k=>rows.reduce((s,r)=>s+r[k],0);
    const t={opening:sum("opening"),purchaseQty:sum("purchaseQty"),purchaseAmt:sum("purchaseAmt"),soldQty:sum("soldQty"),sales:sum("sales"),
      useQty:sum("useQty"),useCost:sum("useCost"),adjustQty:sum("adjustQty"),closing:sum("closing"),stockValue:sum("stockValue"),cogs:sum("cogs")};
    t.grossProfit=t.sales-t.cogs;
    t.costRate=ratio(t.cogs,t.sales);
    t.grossMargin=ratio(t.grossProfit,t.sales);
    t.salesPerPurchase=ratio(t.sales,t.purchaseAmt);
    t.purchasePerSales=ratio(t.purchaseAmt,t.sales);
    t.reorderCount=rows.filter(r=>r.reorder).length;
    return {rows,total:t};
  }

  function prevDay(ymd){
    const [y,m,d]=ymd.split("-").map(Number);
    const dt=new Date(Date.UTC(y,m-1,d-1));
    return dt.toISOString().slice(0,10);
  }
  function monthRange(ym){
    const [y,m]=ym.split("-").map(Number);
    const last=new Date(Date.UTC(y,m,0)).getUTCDate();
    return {from:`${ym}-01`,to:`${ym}-${String(last).padStart(2,"0")}`};
  }

  // 棚卸：実際に数えた数と帳簿の数の差（adjust に入れる数）
  const stocktakeDiff=(counted,bookQty)=>Math.round(num(counted))-Math.round(num(bookQty));

  const api={posLabelOf,matchItem,soldQty,salesByItem,report,monthRange,prevDay,stocktakeDiff};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  root.InventoryLogic=api;
})(typeof window!=="undefined"?window:globalThis);

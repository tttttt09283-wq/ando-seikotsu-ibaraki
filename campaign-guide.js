/* 企画ページ（/christmas・/omikuji）共通：コピーと「やり方ガイド」
   - copyText：LINEのアプリ内ブラウザなど navigator.clipboard が使えない画面でもコピーできるようにする
   - openGuide：下から出る手順の案内（大きな字・絵つき）。コピーできなかったときは長押しで選べる文字を出す */
(function(root){
  "use strict";
  function execCopy(text){
    try{
      const ta=document.createElement("textarea");
      ta.value=text; ta.setAttribute("readonly",""); ta.style.cssText="position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px";
      document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0,text.length);
      const ok=document.execCommand&&document.execCommand("copy"); ta.remove(); return !!ok;
    }catch(e){ return false; }
  }
  // 押した瞬間に同期でコピーを試し、だめなら clipboard API。結果は Promise<boolean>
  function copyText(text){
    if(execCopy(text)) return Promise.resolve(true);
    try{ if(navigator.clipboard&&navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(()=>true,()=>false); }catch(e){}
    return Promise.resolve(false);
  }

  const CSS=`
  .cg-back{position:fixed;inset:0;background:rgba(10,16,32,.55);z-index:50;display:flex;align-items:flex-end;justify-content:center;animation:cgFade .2s ease-out}
  .cg-sheet{background:#fff;color:#2b2320;width:100%;max-width:480px;max-height:92vh;overflow:auto;border-radius:20px 20px 0 0;padding:16px 16px 22px;box-sizing:border-box;text-align:left;animation:cgUp .25s ease-out;font-family:inherit}
  .cg-sheet h3{margin:0 0 4px;font-size:19px;text-align:center}
  .cg-sub{margin:0 0 10px;font-size:12.5px;color:#6e625c;text-align:center}
  .cg-step{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #f0e8dc}
  .cg-n{flex:0 0 28px;height:28px;border-radius:50%;background:#d62f35;color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;font-size:15px}
  .cg-n.ok{background:#06c755}
  .cg-t{flex:1;font-size:15px;line-height:1.55}
  .cg-t small{display:block;font-size:12px;color:#6e625c}
  .cg-pic{margin-top:6px;background:#f3f6fb;border-radius:12px;padding:10px;font-size:12px;color:#334}
  .cg-bar{display:flex;align-items:center;gap:6px;background:#fff;border:1.5px solid #cfd8e6;border-radius:20px;padding:6px 10px;position:relative;margin-top:30px}
  .cg-bar i{flex:1;height:10px;border-radius:5px;background:#e8edf5}
  .cg-pop{position:absolute;left:18px;top:-30px;background:#2b2b2b;color:#fff;border-radius:8px;padding:3px 10px;font-size:12px;font-weight:700}
  .cg-pop::after{content:"";position:absolute;left:16px;bottom:-6px;border:6px solid transparent;border-top-color:#2b2b2b;border-bottom:0}
  .cg-finger{position:absolute;left:40px;top:4px;font-size:20px}
  .cg-copybox{margin-top:6px;background:#fff6dc;border-radius:10px;padding:8px 10px;font-size:13px;white-space:pre-wrap;word-break:break-all;user-select:all;-webkit-user-select:all}
  .cg-btn{display:block;width:100%;box-sizing:border-box;border:none;border-radius:40px;padding:14px;margin-top:10px;font-family:inherit;font-size:17px;font-weight:800;color:#fff;text-align:center;text-decoration:none;cursor:pointer}
  .cg-btn.line{background:#06c755;box-shadow:0 4px 0 #04913e}
  .cg-btn.insta{background:linear-gradient(45deg,#f9a03f,#e1306c 55%,#833ab4);box-shadow:0 4px 0 #8a2a6b}
  .cg-btn.gray{background:#eef1f6;color:#334;box-shadow:none;font-size:15px}
  .cg-note{margin:12px 0 0;padding:10px;border-radius:10px;background:#fff0f0;font-size:13px;line-height:1.5}
  @keyframes cgUp{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
  @keyframes cgFade{from{opacity:0}to{opacity:1}}`;
  let styled=false;
  function esc(s){ return String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])); }
  // 入力欄を長押し→「ペースト」の絵
  function pastePic(label){ return `<div class="cg-pic">${esc(label||"入力欄を指で長押し")}<div class="cg-bar"><span class="cg-pop">ペースト</span><span class="cg-finger">👆</span><i></i></div></div>`; }
  // steps: [{html, ok}] / buttons: [{label, cls, href, onclick, close}] / copyText: コピーできなかったとき長押しで選べる文字
  function openGuide(o){
    if(!styled){ const st=document.createElement("style"); st.textContent=CSS; document.head.appendChild(st); styled=true; }
    closeGuide();
    const back=document.createElement("div"); back.className="cg-back"; back.id="cgBack";
    back.innerHTML=`<div class="cg-sheet" role="dialog" aria-modal="true">
      <h3>${esc(o.title)}</h3>${o.sub?`<p class="cg-sub">${esc(o.sub)}</p>`:""}
      ${(o.steps||[]).map((s,i)=>`<div class="cg-step"><span class="cg-n${s.ok?" ok":""}">${s.ok?"✓":i+1}</span><div class="cg-t">${s.html}</div></div>`).join("")}
      <div id="cgBtns"></div>
      ${o.note?`<p class="cg-note">${o.note}</p>`:""}
      <button class="cg-btn gray" type="button" id="cgClose">閉じる</button></div>`;
    document.body.appendChild(back);
    const box=back.querySelector("#cgBtns");
    (o.buttons||[]).forEach(b=>{
      const el=document.createElement(b.href?"a":"button"); el.className="cg-btn "+(b.cls||""); el.textContent=b.label;
      if(b.href){ el.href=b.href; if(b.download){ el.download=b.download; } else if(b.blank!==false){ el.target="_blank"; el.rel="noopener"; } } else el.type="button";
      el.onclick=e=>{ if(b.onclick) b.onclick(e,el); };
      box.appendChild(el);
    });
    back.querySelector("#cgClose").onclick=closeGuide;
    back.addEventListener("click",e=>{ if(e.target===back) closeGuide(); });
    return back;
  }
  function closeGuide(){ const b=document.getElementById("cgBack"); if(b) b.remove(); }
  // LINEで予約：文章をコピーして、LINEを開いて、貼りつけて送るまでの案内
  function lineGuide(o){ // {msg, lineUrl, copied}
    const steps=[
      o.copied?{ok:true,html:"予約の文章をコピーしました"}:{html:`下の文章を指で長押しして「コピー」してください<div class="cg-copybox">${esc(o.msg)}</div>`},
      {html:o.lineUrl?"下の「LINEを開く」を押して、トーク画面を開く<small>はじめての方は「追加」→「トーク」を押してください</small>":"院の公式LINEのトーク画面を開く"},
      {html:"入力欄を長押しして「ペースト」を押し、送信する"+pastePic()},
    ];
    return openGuide({title:"LINEで予約する",sub:"3つのステップでかんたんです",steps,
      buttons:o.lineUrl?[{label:"LINEを開く",cls:"line",href:o.lineUrl}]:[],
      note:"💡 うまく貼りつけられないときは、<b>この画面のスクリーンショット</b>をLINEで送るだけでも大丈夫です。院から日時のご案内をお返事します。"});
  }
  root.CampaignGuide={copyText,openGuide,closeGuide,pastePic,esc,lineGuide};
})(typeof window!=="undefined"?window:globalThis);

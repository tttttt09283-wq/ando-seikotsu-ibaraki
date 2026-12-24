// ===== 部門別推移（会計事務所の院ごとの月次損益）＋ 進捗売上実績のリアルタイムの売上 =====
// ・会計の数字は EHMS の月次データ（ehms_monthly_records）から。毎月の入力は下の「入力」タブで（千円単位）
// ・会計の数字がまだ無い月は、進捗売上実績（院シート）の売上を「速報」として出す（実績とは混ぜない）
// ・見込み営業利益 ＝ 速報売上 −（会計の数字がある月の 原価＋販管費 の月平均）。会計の数字が届いたら実績に置き換わる
// 計算は hq/ehms-calc.js の bumonPl・bumonJudge
const BUMON_INPUT_ROWS = [
  ["R00", "売上", "actual"], ["R90", "予算", "budget"], ["C01", "仕入（売上原価）", "actual"],
  ["S00", "給与手当", "actual"], ["S25", "役員報酬", "actual"], ["S09", "通勤費", "actual"], ["S08", "法定福利", "actual"],
  ["S10", "福利厚生費", "actual"], ["S19", "採用費", "actual"], ["S26", "外注費", "actual"],
  ["S27", "消耗品費", "actual"], ["S12", "水道光熱", "actual"], ["S11", "地代家賃", "actual"], ["S16", "リース料", "actual"],
  ["S17", "減価償却", "actual"], ["S24", "他経費", "actual"], ["N01", "営業外収入", "actual"], ["N02", "営業外費用", "actual"],
];
// 全院・本部が見られる人（社長・GM・経理など）。BM・院長は自分の院だけ
const bmTop = () => !eh().demo ? ["owner", "gm", "accounting"].includes(eh().role) : true;
// 列の見出し（会計の部門別推移と同じ呼び方：本院・田口山 …）
const bmShort = (n) => (hqClinicKey(n) === "枚方" ? "本院" : hqClinicKey(n));
function bmUi() {
  const u = ehUi();
  if (!u.bumon) u.bumon = { mode: "compare", store: null, from: null, to: null, month: null };
  return u.bumon;
}
const bmK = (v) => (v === null || v === undefined || !isFinite(v) ? "" : Math.round(v / 1000).toLocaleString("ja-JP"));
const bmPct = (v) => (v === null || v === undefined || !isFinite(v) ? "-" : `${(Math.round(v * 1000) / 10).toFixed(1)}%`);
const bmScopeRecs = (scope, months, kind) => { const set = new Set(months); return eh().records.filter((r) => set.has(r.mk) && r.kind === kind && (scope === EH_ALL ? true : scope === EH_HQ ? !r.store_id : r.store_id === scope)); };
const bmPl = (scope, months) => EHMS.bumonPl({ records: bmScopeRecs(scope, months, "actual"), budget: bmScopeRecs(scope, months, "budget"), accounts: eh().accounts });
// 会計の数字（売上）が入っている月か
const bmHasBooks = (scope, mk) => bmPl(scope, [mk]).sales !== null || (scope === EH_HQ && bmScopeRecs(scope, [mk], "actual").length > 0);
// 進捗売上実績（院シート）の売上・予算（円）。年度が台帳と違う、院が見つからないときは null
function bmLive(storeId, mk) {
  const m = S.model;
  if (!m || !m.clinics || EHMS.fiscalYearOf(mk, ehFiscalStart()) !== m.fiscalYear) return null;
  const st = eh().stores.find((s) => s.id === storeId);
  const c = st && m.clinics.find((x) => hqClinicKey(x.name) === hqClinicKey(st.name));
  const row = c && (c.months || []).find((x) => x.month === Number(mk.slice(5)));
  return row && (row.actual !== null || row.budget !== null) ? { sales: row.actual, budget: row.budget } : null;
}
// 見込み営業利益：速報売上 − 会計の数字がある月の（原価＋販管費）の月平均
function bmForecast(storeId, mk, booked) {
  const live = bmLive(storeId, mk);
  if (!live || live.sales === null || !booked.length) return { live, cost: null, operating: null };
  const p = bmPl(storeId, booked);
  const cost = p.sales === null || p.operating === null ? null : (p.sales - p.operating) / booked.length;
  return { live, cost, operating: cost === null ? null : live.sales - cost };
}
function bmJudgeCell(row) {
  const j = EHMS.bumonJudge(row.key, row.rate);
  return j === "ng" ? "ng" : j === "warn" ? "warn" : "";
}
function bmBench(row) {
  const b = row.bench; if (!b) return "";
  const t = [b.ideal !== undefined ? `目安${b.ideal}%` : "", b.min !== undefined ? `${b.min}〜${b.max}%` : "", b.limitHigh !== undefined ? `${b.limitHigh}%以上は限界` : "", b.limitLow !== undefined && row.key === "operating" ? `${b.limitLow}%以下は限界` : ""].filter(Boolean).join("・");
  return t ? `<div class="small muted">${t}</div>` : "";
}

function secEhmsBumon() {
  const head = ehHead("🧾", "部門別推移（会計＋リアルタイム売上）", "会計事務所の「部門別推移」と同じ形で、院ごとの売上・人件費・経費・利益を見ます（単位：千円）。会計の数字がまだ無い月は、進捗売上実績の売上を<b>速報</b>として出し、経費は会計の月平均で<b>見込み</b>の利益を出します。比率は、売上・原価は売上に対して、経費・利益は粗利益に対して（会計と同じ）。");
  const g = ehGuard(); if (g) return head + g;
  const b = bmUi(), months = ehMonths();
  const stores = ehActiveStores().filter((s) => bmTop() || eh().storeIds.includes(s.id));
  const tabs = `<div class="chips">${[["compare", "院の比較"], ["trend", "院ごとの月別推移"], ["live", "今月・速報"], ...(ehCan.write(EH_HQ) ? [["input", "入力（毎月）"]] : [])].map(([k, l]) => `<button class="chip ${b.mode === k ? "sel" : ""}" onclick="bmUi().mode='${k}';render()">${l}</button>`).join("")}</div>`;
  let body = "";
  if (b.mode === "compare") body = bmCompare(stores, months);
  else if (b.mode === "trend") body = bmTrend(stores, months);
  else if (b.mode === "live") body = bmLiveView(stores, months);
  else body = bmInput(stores, months);
  return head + ehBar({ scope: false, month: false }) + `<div class="card"><div class="card-b">${tabs}${body}</div></div>`;
}

// 院の比較：期間（会計の数字がある月）を合計して、本部・各院・全社を並べる
function bmCompare(stores, months) {
  const b = bmUi();
  const booked = months.filter((mk) => stores.some((s) => bmHasBooks(s.id, mk)));
  const from = b.from && months.includes(b.from) ? b.from : booked[0] || months[0];
  const to = b.to && months.includes(b.to) ? b.to : booked[booked.length - 1] || months[0];
  const range = months.filter((mk) => mk >= from && mk <= to);
  const cols = [...(bmTop() ? [[EH_HQ, "本部"]] : []), ...stores.map((s) => [s.id, bmShort(s.name)]), [EH_ALL, "全社"]];
  const pls = cols.map(([id]) => bmPl(id, range));
  const rows = pls[0] ? pls[pls.length - 1].rows : [];
  const sel = (key, val) => `<select onchange="bmUi().${key}=this.value;render()">${months.map((mk) => `<option value="${mk}" ${mk === val ? "selected" : ""}>${monthLabel(mk)}</option>`).join("")}</select>`;
  const unbooked = months.filter((mk) => mk > (booked[booked.length - 1] || "") && mk <= thisMonth);
  return `<div class="ctl" style="margin:8px 0;"><div><label>期間</label>${sel("from", from)} 〜 ${sel("to", to)}</div><div class="small muted" style="align-self:end;">会計の数字が入っている月：${booked.length ? `${monthLabel(booked[0])}〜${monthLabel(booked[booked.length - 1])}` : "なし"}${unbooked.length ? `（${unbooked.map(monthLabel).join("・")} は「今月・速報」タブ）` : ""}</div></div>
  <div class="scroll"><table><tr><th class="l">項目（千円）</th><th class="l">会計の目安（粗利対）</th>${cols.map(([, l]) => `<th>${esc(l)}</th><th>比率</th>`).join("")}</tr>
  ${rows.map((row, i) => `<tr${row.strong ? ' style="font-weight:800;background:#f8fafc;"' : ""}><td class="l">${esc(row.label)}</td><td class="l">${bmBench(row)}</td>${pls.map((p) => { const r = p.rows[i]; return `<td>${bmK(r.value)}</td><td class="${bmJudgeCell(r)}">${bmPct(r.rate)}</td>`; }).join("")}</tr>`).join("")}
  </table></div><div class="small" style="margin-top:6px;">全社は本部と全院の合計。給与合計 ＝ 給与手当＋役員報酬＋通勤費＋法定福利＋福利厚生＋採用費＋外注費（会計の部門別推移と同じ）。赤＝限界を超えている、黄＝目安の外。会社の人件費率の目安（売上に対して・社保込み 40〜45%）は「🏢 会社の数字」で見ます。</div>`;
}

// 院ごとの月別推移：12か月＋合計。会計の数字が無い月は 速報売上（進捗売上実績）だけ
function bmTrend(stores, months) {
  const b = bmUi();
  const opts = [...stores.map((s) => [s.id, s.name]), ...(bmTop() ? [[EH_HQ, "本部"], [EH_ALL, "全社"]] : [])];
  const scope = opts.some(([id]) => id === b.store) ? b.store : opts[0][0];
  const booked = months.filter((mk) => bmHasBooks(scope, mk) || (scope === EH_ALL && stores.some((s) => bmHasBooks(s.id, mk))));
  const pls = months.map((mk) => booked.includes(mk) ? bmPl(scope, [mk]) : null);
  const total = bmPl(scope, booked);
  const liveOf = (mk) => {
    if (scope === EH_HQ) return null;
    const ids = scope === EH_ALL ? stores.map((s) => s.id) : [scope];
    const xs = ids.map((id) => bmLive(id, mk)).filter((x) => x && x.sales !== null);
    return xs.length ? xs.reduce((a, x) => a + x.sales, 0) : null;
  };
  const head = `<tr><th class="l">項目（千円）</th>${months.map((mk) => `<th>${Number(mk.slice(5))}月</th><th>比率</th>`).join("")}<th>合計</th><th>比率</th></tr>`;
  const body = total.rows.map((row, i) => `<tr${row.strong ? ' style="font-weight:800;background:#f8fafc;"' : ""}><td class="l">${esc(row.label)}</td>${months.map((mk, j) => {
    const p = pls[j];
    if (p) { const r = p.rows[i]; return `<td>${bmK(r.value)}</td><td class="${bmJudgeCell(r)}">${bmPct(r.rate)}</td>`; }
    if (row.key === "sales") { const v = liveOf(mk); return v === null ? `<td class="muted">-</td><td></td>` : `<td style="color:#2563eb;" title="進捗売上実績の売上（速報）">${bmK(v)}</td><td class="small" style="color:#2563eb;">速報</td>`; }
    return `<td class="muted">-</td><td></td>`;
  }).join("")}<td><b>${bmK(total.rows[i].value)}</b></td><td class="${bmJudgeCell(total.rows[i])}"><b>${bmPct(total.rows[i].rate)}</b></td></tr>`).join("");
  return `<div class="ctl" style="margin:8px 0;"><div><label>院</label><select onchange="bmUi().store=this.value;render()">${opts.map(([id, l]) => `<option value="${id}" ${id === scope ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div></div>
  <div class="scroll"><table>${head}${body}</table></div>
  <div class="small" style="margin-top:6px;">合計は会計の数字がある月だけ。<span style="color:#2563eb;">青字の「速報」</span>は進捗売上実績の売上（リアルタイム・会計の数字が届いたら置き換わります）。</div>`;
}

// 今月・速報：会計の数字がまだ無い月の、院ごとの 速報売上・予算・達成率・見込み営業利益
function bmLiveView(stores, months) {
  const target = months.filter((mk) => mk <= thisMonth && !stores.some((s) => bmHasBooks(s.id, mk)));
  if (!S.model) return `<div class="muted" style="margin-top:8px;">進捗売上実績を読み込み中です…</div>`;
  if (!target.length) return `<div class="muted" style="margin-top:8px;">この年度は、今月まで会計の数字が全部そろっています。</div>`;
  return target.slice().reverse().map((mk) => {
    const rows = stores.map((s) => {
      const booked = months.filter((m) => m < mk && bmHasBooks(s.id, m)).slice(-3);
      // 今月は途中なので、見込み営業利益は出さない（月の途中の売上と1か月分の経費は比べられない）
      const f = mk === thisMonth ? { ...bmForecast(s.id, mk, booked), operating: null } : bmForecast(s.id, mk, booked);
      return { s, f, booked };
    });
    const totalSales = EHMS.sumOrNull(rows.map((r) => r.f.live && r.f.live.sales)), totalBudget = EHMS.sumOrNull(rows.map((r) => r.f.live && r.f.live.budget));
    const totalOp = EHMS.sumOrNull(rows.map((r) => r.f.operating));
    return `<h3 style="margin:14px 0 6px;">${monthLabel(mk)}${mk === thisMonth ? "（今月・途中）" : "（会計待ち）"}</h3>
    <div class="scroll"><table><tr><th class="l">院</th><th>速報売上</th><th>予算</th><th>達成率</th><th>経費の月平均（会計・直近3か月）</th><th>見込み営業利益</th><th>見込みの利益率（売上比）</th></tr>
    ${rows.map(({ s, f, booked }) => { const sales = f.live && f.live.sales, bud = f.live && f.live.budget; const rate = EHMS.ratio(sales, bud); return `<tr><td class="l"><b>${esc(s.name)}</b></td><td>${bmK(sales)}</td><td>${bmK(bud)}</td><td class="${rate !== null && rate < 1 ? "warn" : rate !== null ? "ok" : ""}">${bmPct(rate)}</td><td title="${booked.map(monthLabel).join("・")}">${bmK(f.cost)}</td><td class="${f.operating !== null && f.operating < 0 ? "ng" : ""}"><b>${bmK(f.operating)}</b></td><td>${bmPct(EHMS.ratio(f.operating, sales))}</td></tr>`; }).join("")}
    <tr style="border-top:2px solid #142D3C;font-weight:800;"><td class="l">全院</td><td>${bmK(totalSales)}</td><td>${bmK(totalBudget)}</td><td>${bmPct(EHMS.ratio(totalSales, totalBudget))}</td><td></td><td>${bmK(totalOp)}</td><td>${bmPct(EHMS.ratio(totalOp, totalSales))}</td></tr></table></div>`;
  }).join("") + `<div class="small" style="margin-top:6px;">速報売上・予算は進捗売上実績（院シート）から、開くたびに最新を読みます（右上の更新で読み直し）。見込み営業利益 ＝ 速報売上 − 直近3か月の会計の（原価＋販管費）の月平均。本部経費は入れていません。会計の数字を入力すると、その月は実績に変わります。</div>`;
}

// 入力：1か月分の部門別推移を千円で入れる（行＝科目、列＝本部・院）
function bmInput(stores, months) {
  const b = bmUi();
  const mk = b.month && months.includes(b.month) ? b.month : (months.find((m) => !stores.some((s) => bmHasBooks(s.id, m))) || months[0]);
  const acc = new Map(eh().accounts.map((a) => [a.code, a]));
  const cols = [[EH_HQ, "本部"], ...stores.map((s) => [s.id, bmShort(s.name)])];
  const val = (scope, a, kind) => { const recs = bmScopeRecs(scope, [mk], kind).filter((r) => r.account_id === a.id); return recs.length ? Math.round(recs.reduce((x, r) => x + Number(r.amount), 0) / 1000) : ""; };
  const missing = BUMON_INPUT_ROWS.filter(([code]) => !acc.get(code));
  return `<div class="ctl" style="margin:8px 0;"><div><label>月</label><select onchange="bmUi().month=this.value;render()">${months.map((m) => `<option value="${m}" ${m === mk ? "selected" : ""}>${monthLabel(m)}${ehClosed(null, m) ? "（締め済）" : ""}</option>`).join("")}</select></div>
  <div class="small muted" style="align-self:end;">会計事務所の部門別推移の、その月の列を<b>千円</b>で入れます。入れたところからすぐ保存されます（空にすると消えます）。</div></div>
  ${missing.length ? `<div class="err">科目が見つかりません：${missing.map((x) => x[0]).join("、")}（sql/2026-12-24_ehms_bumon_accounts.sql を実行してください）</div>` : ""}
  <div class="scroll"><table><tr><th class="l">項目（千円）</th>${cols.map(([, l]) => `<th>${esc(l)}</th>`).join("")}</tr>
  ${BUMON_INPUT_ROWS.filter(([code]) => acc.get(code)).map(([code, label, kind]) => { const a = acc.get(code); return `<tr><td class="l">${esc(label)}</td>${cols.map(([scope]) => {
    const disabled = (a.hq_only && scope !== EH_HQ) || (scope === EH_HQ && (code === "R00" || code === "R90")) || !ehCan.write(scope) || (kind === "actual" && ehClosed(scope === EH_HQ ? null : scope, mk));
    return `<td>${disabled ? `<span class="muted">${val(scope, a, kind) === "" ? "" : val(scope, a, kind).toLocaleString("ja-JP")}</span>` : `<input class="num" style="width:80px;" inputmode="numeric" value="${val(scope, a, kind)}" onchange="bmSaveK('${scope}','${mk}','${a.id}','${kind}',this.value)"/>`}</td>`;
  }).join("")}</tr>`; }).join("")}</table></div>`;
}
function bmSaveK(scope, mk, accountId, kind, raw) {
  const t = String(raw).replace(/[,，\s]/g, "");
  if (t !== "" && !/^-?\d+(\.\d+)?$/.test(t)) { flash("千円単位の数字で入れてください（例 3477）", true); render(); return; }
  ehSaveCell(scope, mk, accountId, kind, t === "" ? "" : String(Math.round(Number(t) * 1000)));
}

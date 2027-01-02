(() => {
"use strict";
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const main = $("#main");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = n => Number(n || 0).toLocaleString("ja-JP");
const ymd = d => d ? d.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, "$1/$2/$3") : "";
const ym = m => m ? m.replace(/^(\d+)-0?(\d+)$/, "$1年$2月") : "―";
const cache = new Map();
const getJSON = u => { if (!cache.has(u)) cache.set(u, fetch(u, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(`${u} (${r.status})`); return r.json(); }).catch(e => { cache.delete(u); throw e; })); return cache.get(u); };
const toast = t => { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 3200); };
const HIDDEN = ["移動・臨時", "給食・社食", "コンビニ・物販"];
const FITTEXT = { A: "お酒が主力になりやすい業態", B: "お酒も扱う業態", C: "お酒の比重が低い業態" };
const HINT = {
  "居酒屋": ["生ビール・サワー・日本酒の回転が速い業態。定番銘柄の価格と配送頻度が決め手になりやすい。", "サーバー設置と空容器の回収条件を先に示す"],
  "焼鳥・串焼き": ["ビールとハイボールの比率が高い業態。", "樽生とウイスキーのセット条件を用意する"],
  "スナック・ラウンジ": ["焼酎・ウイスキーのボトルキープが中心。夜間の急な追加に応えられると強い。", "開店前の夕方に訪問し、当日配送の締切時刻を伝える"],
  "バー・バル": ["洋酒・リキュール・ワインの種類が必要。小ロットで多品目を求められやすい。", "1本単位で頼める品目表を持参する"],
  "焼肉・ホルモン": ["ビール・マッコリ・サワーが中心。", "樽生に加えて韓国酒の取扱いを紹介する"],
  "寿司・海鮮": ["日本酒と白ワインが料理に合う業態。", "地酒の季節商品を試飲つきで提案する"],
  "お好み焼き・鉄板": ["ビールとハイボールが主力。鉄板焼きはワインの余地もある。", "客単価を見て樽生かワインかを選ぶ"],
  "洋食・イタリアン・フレンチ": ["ワインの比率が高い業態。グラスワインの粗利が関心事になりやすい。", "ハウスワインの原価試算を見せる"],
  "和食・割烹": ["日本酒・焼酎の銘柄にこだわる店が多い。", "料理に合わせた銘柄を2、3本に絞って提案する"],
  "中華": ["ビールと紹興酒が定番。", "瓶ビールと紹興酒をまとめた条件を出す"],
  "エスニック・アジア": ["現地ビールの指名買いがある業態。", "輸入ビールの在庫と納期を伝える"],
  "そば・うどん": ["昼が中心。夜営業の有無で酒類の量が変わる。", "夜の「そば前」向けに日本酒の小瓶を提案する"],
  "ホテル・宿泊": ["宴会・客室・売店で必要量が違う。購買担当が別にいることが多い。", "料飲部門か購買の担当者名を先に確認する"],
  "カラオケ・娯楽": ["飲み放題向けの業務用サイズが中心。", "本部仕入れかどうかを先に確認する"],
  "食堂": ["瓶ビール中心で量は少なめ。近隣の配送とまとめやすい。", "今の配送ルートに組み込む形で提案する"],
};

/* ---------- 状態(URLと同期。URLを送れば同じ条件が開く) ---------- */
const DEF = { p: "13", a: ["13103"], per: "latest", from: "", to: "", g: [], fit: [], q: "", town: "", ward: "", kind: "", chain: "", tel: "", ex: "", sort: "date" };
let f = structuredClone(DEF), idx, areaMap, srcMap, view, rows = [], page = 0, sel = new Set(), smap, seq = 0;
const ARR = ["a", "g", "fit"];
function readURL() {
  const [path, qs] = (location.hash.slice(1) || "/").split("?");
  if (qs !== undefined) {
    const u = new URLSearchParams(qs); f = structuredClone(DEF);
    if (u.has("p") && !u.has("a")) f.a = [];
    for (const k in DEF) if (u.has(k)) f[k] = ARR.includes(k) ? u.get(k).split(",").filter(Boolean) : u.get(k);
  }
  return path.replace("/", "") || "home";
}
function qs() {
  const u = new URLSearchParams();
  for (const k in DEF) { const v = ARR.includes(k) ? f[k].join(",") : f[k]; if (k === "p" || k === "a" || v !== (ARR.includes(k) ? DEF[k].join(",") : DEF[k])) u.set(k, v); }
  return u.toString().replace(/%2C/g, ",");
}
const link = v => `#/${v}?${qs()}`;
const syncURL = () => { history.replaceState(null, "", link(view)); navLinks(); };
const navLinks = () => $$("[data-nav]").forEach(a => { const v = a.dataset.nav; if (v === "list" || v === "map") a.href = link(v); v === view || (v === "coca" && Cocalero.pages[view]) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });

/* ---------- データ ---------- */
const areaName = c => areaMap[c]?.n || "";
// 東京都は「都内」、北海道は「道内」、京都府と大阪府は「府内」
const within = p => ({ "01": "道内", 13: "都内", 26: "府内", 27: "府内" }[p] || "県内") + "すべて";
const place = () => f.a.length ? f.a.length > 4 ? `${f.a.slice(0, 3).map(areaName).join("・")}など${f.a.length}地域` : f.a.map(areaName).join("・") : f.p ? idx.areas.find(a => a.c.startsWith(f.p))?.p || "" : "全国";
const perName = () => ({ latest: f.a.length === 1 && areaMap[f.a[0]]?.m ? `${ym(areaMap[f.a[0]].m)}の許可` : "各自治体の最新月", "3m": "直近3か月", "1y": "直近1年", all: "すべての期間", range: `${ym(f.from) === "―" ? "" : ym(f.from)}〜${ym(f.to) === "―" ? "" : ym(f.to)}` }[f.per]);
function toRows(j, area) {
  const F = j.f;
  return j._rows ||= j.r.map(r => {
    const o = {}; for (let i = 0; i < F.length; i++) o[F[i]] = r[i];
    o.area ||= area; o.fit = idx.fit[o.g] || "B";
    o.hay = `${o.n} ${o.c} ${o.a} ${o.y} ${o.g} ${o.rp}`.normalize("NFKC").toLowerCase();
    return o;
  });
}
const monthsAgo = n => { const d = new Date(idx.at.slice(0, 10)), day = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() - n); if (d.getUTCDate() !== day) d.setUTCDate(0); return d.toISOString().slice(0, 10); };
async function loadRows() {
  const wide = !f.a.length;
  if (wide && (f.per === "latest" || f.per === "3m")) return toRows(await getJSON("data/recent.json")).filter(r => !f.p || r.area.startsWith(f.p));
  if (wide && !f.p) throw Object.assign(new Error(), { hint: "全国で過去までさかのぼると件数が多すぎます。都道府県を選ぶか、データ範囲を「各自治体の最新月のみ」か「直近3か月」にしてください。" });
  const codes = wide ? idx.areas.filter(a => a.c.startsWith(f.p)).map(a => a.c) : f.a.filter(c => areaMap[c]);
  return (await Promise.all(codes.map(async c => toRows(await getJSON(`data/area/${c}.json`), c)))).flat();
}
const score = r => ({ A: 30, B: 15, C: 0 }[r.fit]) + (r.k === "新規" ? 12 : 0) + (r.t ? 5 : 0) + (r.sn < 4 ? 4 : 0) + (r.d ? Math.max(0, 12 - (Date.parse(idx.at.slice(0, 10)) - Date.parse(r.d)) / 2592e6) : 0);
async function search() {
  const all = await loadRows();
  const norm = s => s.normalize("NFKC").toLowerCase().trim();
  const words = norm(f.q).split(/\s+/).filter(Boolean), town = norm(f.town).replace(/\s/g, "");
  const cut = f.per === "3m" ? monthsAgo(3) : f.per === "1y" ? monthsAgo(12) : "";
  const out = all.filter(r => {
    if (f.per === "latest" ? r.d.slice(0, 7) !== areaMap[r.area]?.m : cut ? r.d < cut : f.per === "range" && ((f.from && r.d.slice(0, 7) < f.from) || (f.to && r.d.slice(0, 7) > f.to) || !r.d)) return false;
    if (f.g.length ? !f.g.includes(r.g) : !f.ex && HIDDEN.includes(r.g)) return false;
    if (f.fit.length && !f.fit.includes(r.fit)) return false;
    if (f.kind && r.k !== f.kind) return false;
    if (f.tel && !r.t) return false;
    if (f.chain === "1" && r.sn > 1) return false;
    if (f.chain === "2" && r.sn < 2) return false;
    if (f.chain === "10" && r.sn < 10) return false;
    if (f.ward && r.w !== f.ward) return false;
    if (town && !r.a.replace(/\s/g, "").toLowerCase().includes(town)) return false;
    return words.every(w => r.hay.includes(w));
  });
  const by = { date: (a, b) => (b.d > a.d) - (b.d < a.d) || score(b) - score(a), rec: (a, b) => score(b) - score(a) || (b.d > a.d) - (b.d < a.d), chain: (a, b) => b.sn - a.sn || (b.d > a.d) - (b.d < a.d), addr: (a, b) => a.a.localeCompare(b.a, "ja") };
  return out.sort(by[f.sort] || by.date);
}
const seriesOf = async r => r.sk ? (await getJSON(`data/series/${r.sk.slice(0, 2)}.json`))[r.sk] || [] : [];
const gmap = r => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.n + " " + r.a)}`;
const route = r => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(r.a)}`;
const web = (r, add = "") => `https://www.google.com/search?q=${encodeURIComponent(`${r.n} ${areaName(r.area)} ${add}`)}`;

/* ---------- 部品 ---------- */
const fitTag = r => `<span class="fit fit-${r.fit}" title="${FITTEXT[r.fit]}">${r.fit}</span>`;
const kindTag = r => r.k ? `<span class="kind ${r.k === "新規" ? "new" : ""}">${r.k}</span>` : "";
const expired = r => r.e && r.e < idx.at.slice(0, 10);
function genreCell(r) {
  const note = r.gb === 1 ? "公開データに記載の業態" : r.gb === 0 ? "店名などからの推定" : "業態を特定できる情報がありません";
  return `<span class="genre" title="${note}">${esc(r.g)}</span>${r.gb === 0 ? '<span class="guess">推定</span>' : ""}`;
}
function detail(r) {
  const h = HINT[r.g], days = r.d ? Math.round((Date.parse(idx.at.slice(0, 10)) - Date.parse(r.d)) / 864e5) : null, tips = [];
  if (r.k === "新規" && days !== null && days <= 45) tips.push(`許可から${days}日。仕入先が固まりきる前に接点を作れる時期です。`);
  else if (r.k === "新規" && days !== null && days <= 180) tips.push(`許可から約${Math.round(days / 30)}か月。取引条件の見直しを持ちかけやすい時期です。`);
  if (r.sn >= 10) tips.push(`系列${r.sn}店舗。仕入れは本部で決めている可能性が高いため、先に本部へ確認しましょう。`);
  else if (r.sn > 1) tips.push(`同じ営業者が${r.sn}店舗を運営しています。まとめて提案できます。`);
  if (h) tips.push(h[0], h[1] + "。");
  const src = srcMap[r.s];
  const dl = [["所在地", esc(r.a)], ["電話番号", r.t ? `<a href="tel:${r.t}">${esc(r.t)}</a>` : '<span class="none">公開データに記載なし</span>'], ["営業者", r.c ? esc(r.c) : '<span class="none">公開データに記載なし</span>'], ["代表者", esc(r.rp)], ["法人所在地", esc(r.ca)], ["法人番号", r.hn ? `<a href="https://www.houjin-bangou.nta.go.jp/henkorireki-johoto.html?selHouzinNo=${r.hn}" target="_blank" rel="noopener">${r.hn}</a>` : ""], ["業種", esc(r.b)], ["業態の記載", esc(r.y)], ["許可年月日", `${ymd(r.d) || "―"} ${kindTag(r)}`], ["初回許可", r.f && r.f !== r.d ? ymd(r.f) : ""], ["有効期限", r.e ? ymd(r.e) + (expired(r) ? ' <span class="warn">期限を過ぎています。閉店したか、更新済みの可能性があります</span>' : "") : ""], ["地図の位置", r.la ? (r.gl ? "町丁目までのおおよその位置" : "番地の付近") : "位置を特定できません"], ["出典", src ? `<a href="${esc(src.page)}" target="_blank" rel="noopener">${esc(src.name)}</a>` : ""]];
  return `<article class="detail">
    <header><div class="d-tags">${fitTag(r)}${genreCell(r)}</div><h2>${esc(r.n)}</h2></header>
    <div class="acts">${r.t ? `<a class="btn pri" href="tel:${r.t}">電話する</a>` : ""}<a class="btn ${r.t ? "" : "pri"}" href="${route(r)}" target="_blank" rel="noopener">経路を見る</a><a class="btn" href="${gmap(r)}" target="_blank" rel="noopener">Googleマップ</a></div>
    ${tips.length ? `<section class="tips"><h3>アプローチの手がかり</h3><ul>${tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul></section>` : ""}
    <dl>${dl.filter(x => x[1]).map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>
    ${r.sn > 1 ? `<section class="series" data-series><h3>系列店 ${num(r.sn)}店舗</h3><p class="none">読み込み中</p></section>` : ""}
    <section class="lookup"><h3>店の情報を調べる</h3><p><a href="${web(r)}" target="_blank" rel="noopener">Web検索</a><a href="${web(r, "site:tabelog.com")}" target="_blank" rel="noopener">食べログ</a><a href="${web(r, "site:instagram.com")}" target="_blank" rel="noopener">Instagram</a><a href="${web(r, "求人")}" target="_blank" rel="noopener">求人情報</a></p></section>
  </article>`;
}
let opener_ = null; // 詳細を閉じたあとに戻る場所
async function openDetail(r) {
  const s = $("#sheet"); if (!s.contains(document.activeElement)) opener_ = document.activeElement;
  s.innerHTML = `<button class="x" aria-label="閉じる">×</button>${detail(r)}`;
  s.hidden = false; s.dataset.id = r.id; s.scrollTop = 0; document.body.classList.add("has-sheet");
  $(".x", s).onclick = closeSheet; $(".x", s).focus({ preventScroll: true });
  const box = $("[data-series]", s);
  if (box) try {
    const g = (await seriesOf(r)).filter(x => x[5] !== r.id);
    if (s.dataset.id !== r.id) return;
    const li = g.map(x => `<li><b>${esc(x[0])}</b><span>${esc(areaMap[x[1]]?.p || "")}${esc(areaName(x[1]))}　${esc(x[2])}　${ymd(x[3])}</span></li>`);
    box.innerHTML = `<h3>系列店 ${num(r.sn)}店舗</h3><ul>${li.slice(0, 8).join("")}</ul>${li.length > 8 ? `<details><summary>ほか${num(r.sn - 9)}店舗を見る</summary><ul>${li.slice(8).join("")}</ul></details>` : ""}`;
  } catch { box.lastElementChild.textContent = "系列店を読み込めませんでした。"; }
}
function closeSheet() { const s = $("#sheet"), back = s.contains(document.activeElement) && opener_; s.hidden = true; if (back?.isConnected) back.focus({ preventScroll: true }); opener_ = null; s.dataset.id = ""; document.body.classList.remove("has-sheet"); $$("tr.cur,li.cur").forEach(e => e.classList.remove("cur")); }

/* ---------- 条件パネル ---------- */
const prefs = () => [...new Map(idx.areas.map(a => [a.c.slice(0, 2), a.p]))];
const areaLabel = () => f.a.length > 1 ? `${f.a.length}地域を選択中` : f.a.length ? esc(areaName(f.a[0])) : within(f.p);
function areaBits() {
  const chips = f.a.map(c => `<button type="button" class="chip" data-del="${c}" aria-label="${esc(areaName(c))}を外す">${esc(areaName(c))}<i aria-hidden="true">×</i></button>`).join("");
  const wards = f.a.length === 1 && areaMap[f.a[0]]?.u ? areaMap[f.a[0]].wards || [] : [];
  return (chips ? `<div class="chips">${chips}</div>` : "") + (wards.length ? `<label class="fld"><span>行政区</span><select name="ward"><option value="">すべて</option>${wards.map(w => `<option${f.ward === w ? " selected" : ""}>${esc(w)}</option>`).join("")}</select></label>` : "");
}
function filterHTML() {
  const opts = idx.areas.filter(a => a.c.startsWith(f.p || "xx"));
  const gs = Object.keys(idx.fit).filter(g => idx.genres[g]).sort((a, b) => (idx.fit[a] > idx.fit[b]) - (idx.fit[a] < idx.fit[b]) || idx.genres[b] - idx.genres[a]);
  const rad = (k, list, t) => `<div class="seg" role="radiogroup" aria-label="${t}">${list.map(([v, t]) => `<label><input type="radio" name="${k}" value="${v}"${f[k] === v ? " checked" : ""}><span>${t}</span></label>`).join("")}</div>`;
  return `<form id="flt" class="flt" autocomplete="off">
    <fieldset><legend>地域</legend>
      <label class="fld"><span>都道府県</span><select name="p" class="per"><option value="">全国</option>${prefs().map(([c, n]) => `<option value="${c}"${f.p === c ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      ${f.p ? `<div class="fld"><span>市区町村（複数選択できます）</span><details class="ms"><summary><span class="vh">市区町村</span><b class="msv">${areaLabel()}</b></summary><div class="ms-p">
        <input type="search" data-msq placeholder="市区町村名で探す" aria-label="市区町村名で探す">
        <div class="ms-l"><label class="ms-all"><input type="checkbox" name="areaall"${f.a.length ? "" : " checked"}>${within(f.p)}</label>${opts.map(a => `<label data-n="${esc(a.n)}"><input type="checkbox" name="area" value="${a.c}"${f.a.includes(a.c) ? " checked" : ""}><span>${esc(a.n)}</span><i>${num(a.t)}</i></label>`).join("")}</div>
        <button type="button" class="btn pri wide" data-msx>選択を終える</button></div></details></div>` : ""}
      <div class="abits">${areaBits()}</div>
      <label class="fld"><span>町名・番地</span><input name="town" value="${esc(f.town)}" placeholder="例：新橋2丁目" enterkeyhint="search"></label>
    </fieldset>
    <fieldset><legend>データ範囲（許可月）</legend>
      <select name="per" class="per" aria-label="データ範囲（許可月）">${[["latest", "各自治体の最新月のみ"], ["3m", "直近3か月"], ["1y", "直近1年"], ["all", "すべての期間"], ["range", "期間を指定"]].map(([v, t]) => `<option value="${v}"${f.per === v ? " selected" : ""}>${t}</option>`).join("")}</select>
      ${f.per === "range" ? `<div class="range"><input type="month" name="from" aria-label="開始月" value="${f.from}"><span>〜</span><input type="month" name="to" aria-label="終了月" value="${f.to}"></div>` : ""}
      ${rad("kind", [["", "すべて"], ["新規", "新規"], ["更新", "更新"]], "許可の種類")}
    </fieldset>
    <fieldset><legend>店名・営業者で探す</legend><input type="search" name="q" value="${esc(f.q)}" placeholder="例：鳥貴族、株式会社〇〇" aria-label="店名・営業者" enterkeyhint="search"></fieldset>
    <fieldset><legend>お酒との相性</legend><div class="fits">${["A", "B", "C"].map(x => `<label title="${FITTEXT[x]}"><input type="checkbox" name="fit" value="${x}"${f.fit.includes(x) ? " checked" : ""}><span><b class="fit fit-${x}">${x}</b>${{ A: "主力", B: "扱う", C: "少なめ" }[x]}</span></label>`).join("")}</div></fieldset>
    <fieldset><legend>業態</legend><div class="gs">${gs.map(g => `<label><input type="checkbox" name="g" value="${g}"${f.g.includes(g) ? " checked" : ""}><span>${g}</span></label>`).join("")}</div>
      <label class="ck"><input type="checkbox" name="ex"${f.ex ? " checked" : ""}>キッチンカー・給食・コンビニも含める</label></fieldset>
    <fieldset><legend>営業者</legend>${rad("chain", [["", "すべて"], ["1", "単独店"], ["2", "系列あり"], ["10", "10店以上"]], "系列店の数")}
      <label class="ck"><input type="checkbox" name="tel"${f.tel ? " checked" : ""}>電話番号がある店だけ</label></fieldset>
    <button type="button" class="btn wide" data-reset>条件を最初の状態に戻す</button>
  </form>`;
}
function bindFilter(root) {
  const form = $("#flt", root); if (!form) return;
  let t;
  const apply = async (redraw = true) => { page = 0; sel.clear(); syncURL(); if (redraw) { const box = form.parentElement, y = box.scrollTop, inner = form.scrollTop; await wards(); box.innerHTML = box.dataset.head ? box.dataset.head + filterHTML() : filterHTML(); box.scrollTop = y; bindFilter(box); $("#flt", box).scrollTop = inner; } refresh(); };
  const areas = async list => {
    f.a = list; f.ward = ""; $(".msv", form).innerHTML = areaLabel();
    $$("[name=area]", form).forEach(x => x.checked = f.a.includes(x.value)); $("[name=areaall]", form).checked = !f.a.length;
    apply(false); const draw = () => $(".abits", form).innerHTML = areaBits(); draw(); await wards(); draw();
  };
  form.onsubmit = e => { e.preventDefault(); apply(false); document.activeElement.blur(); };
  form.oninput = e => { if (e.target.matches("[data-msq]")) { const w = e.target.value.normalize("NFKC").trim(); $$(".ms-l label", form).forEach(l => l.hidden = !!w && !(l.dataset.n || "").includes(w)); return; } if (e.target.matches("[name=q],[name=town]")) { clearTimeout(t); t = setTimeout(() => { f[e.target.name] = e.target.value; apply(false); }, 260); } };
  form.onchange = e => {
    const { name, value, checked } = e.target;
    if (!name || name === "q" || name === "town") return;
    if (name === "area") return areas(checked ? [...f.a, value] : f.a.filter(x => x !== value));
    if (name === "areaall") return areas([]);
    if (name === "p") { f.p = value; f.a = []; f.ward = ""; if (!value && !["latest", "3m"].includes(f.per)) f.per = "3m"; }
    else if (name === "g" || name === "fit") f[name] = $$(`[name=${name}]:checked`, form).map(x => x.value);
    else if (name === "ex" || name === "tel") f[name] = checked ? "1" : "";
    else f[name] = value;
    apply(["p", "per"].includes(name));
  };
  form.onclick = e => {
    const d = e.target.closest("[data-del]");
    if (d) areas(f.a.filter(x => x !== d.dataset.del));
    if (e.target.closest("[data-msx]")) { const m = $(".ms", form); m.open = false; $("summary", m).focus(); }
    if (e.target.closest("[data-reset]")) { f = structuredClone(DEF); apply(); }
  };
}
async function wards() { const a = f.a.length === 1 && areaMap[f.a[0]]; if (a && a.u && !a.wards) try { a.wards = [...new Set(toRows(await getJSON(`data/area/${a.c}.json`), a.c).map(r => r.w).filter(Boolean))].sort((x, y) => x.localeCompare(y, "ja")); } catch { a.wards = []; } }
async function filterDialog() {
  const d = $("#dlg"); await wards();
  d.className = "fdlg"; d.setAttribute("aria-label", "条件を変える"); d.innerHTML = `<div class="dbody">${filterHTML()}</div><div class="dfoot"><button class="btn pri wide" data-close>${num(rows.length)}件を見る</button></div>`;
  bindFilter($(".dbody", d)); d.showModal(); $("[data-close]", d).onclick = () => d.close();
}
const summary = () => [place(), perName(), f.fit.length && `相性${f.fit.join("・")}`, f.g.length && (f.g.length > 2 ? `業態${f.g.length}種` : f.g.join("・")), f.kind, f.town, f.q && `「${f.q}」`].filter(Boolean).join("、");

/* ---------- 書き出し ---------- */
const COLS = [["お酒との相性", r => r.fit, 11], ["屋号", r => r.n, 32], ["業態", r => r.g, 20], ["業態の根拠", r => r.gb === 1 ? "公開データ" : r.gb === 0 ? "推定" : "不明", 11], ["業態(公開データの記載)", r => r.y, 20], ["許可業種", r => r.b, 18], ["都道府県", r => areaMap[r.area]?.p, 10], ["市区町村", r => areaName(r.area) + (r.w || ""), 16], ["所在地", r => r.a, 46], ["電話番号", r => r.t, 15], ["営業者", r => r.c, 30], ["代表者", r => r.rp, 14], ["法人番号", r => r.hn, 16], ["法人所在地", r => r.ca, 40], ["許可年月日", r => r.d, 12], ["新規・更新", r => r.k, 10], ["初回許可年月日", r => r.f, 14], ["有効期限", r => r.e, 12], ["系列店舗数", r => r.sn || "", 10], ["系列店(最大10店)", r => r._ser || "", 50], ["Googleマップ", gmap, 30], ["緯度", r => r.la, 10], ["経度", r => r.ln, 10], ["出典", r => srcMap[r.s]?.name || r.s, 28]].map(([h, v, w]) => ({ h, v, w }));
async function download(kind) {
  const target = sel.size ? rows.filter(r => sel.has(r.id)) : rows;
  if (!target.length) return toast("ダウンロードする店舗がありません。条件を広げてください。");
  toast(`${num(target.length)}件のファイルを作成しています`);
  const need = [...new Set(target.filter(r => r.sk).map(r => r.sk.slice(0, 2)))];
  try { await Promise.all(need.map(k => getJSON(`data/series/${k}.json`))); for (const r of target) if (r.sk) r._ser = (await seriesOf(r)).filter(x => x[5] !== r.id).slice(0, 10).map(x => `${x[0]}(${areaName(x[1])})`).join("、"); } catch { toast("系列店名を取得できなかったため、店舗数だけを出力します。"); }
  const name = `ToyoLog_${place().slice(0, 30)}_${idx.at.slice(0, 10)}`;
  Export[kind](COLS, target, name); toast(`${num(target.length)}件をダウンロードしました`); Account.count("downloads");
}
function share() {
  const d = $("#dlg"), url = location.href.split("#")[0] + link("map");
  let img = ""; try { const q = qrcode(0, "M"); q.addData(url); q.make(); img = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch { /* URLが長すぎるときはコピーだけ */ }
  d.className = "sdlg"; d.setAttribute("aria-label", "スマートフォンで地図を開く"); d.innerHTML = `<h2>スマートフォンで地図を開く</h2><p>同じ条件（${esc(summary())}）で地図が開きます。</p><div class="qr">${img}</div><button class="btn pri wide" data-copy>リンクをコピー</button><button class="btn wide" data-close>閉じる</button>`;
  d.showModal(); $("[data-close]", d).onclick = () => d.close();
  $("[data-copy]", d).onclick = async () => { try { await navigator.clipboard.writeText(url); toast("リンクをコピーしました"); } catch { prompt("このリンクをコピーしてください", url); } };
}

/* ---------- リスト ---------- */
const PER = 100;
async function listView() {
  await wards();
  main.className = "v-list";
  main.innerHTML = `<aside class="rail" aria-label="絞り込み">${filterHTML()}</aside><section class="res"><div class="bar"><div class="bar-t"><h1 id="cnt" aria-live="polite">読み込み中</h1><p id="sum"></p></div>
    <div class="bar-a"><button class="btn only-sp" data-filter>条件を変える</button><label class="sort"><span class="vh">並び順</span><select id="sort">${[["date", "許可日が新しい順"], ["rec", "おすすめ順"], ["chain", "系列店が多い順"], ["addr", "住所順"]].map(([v, t]) => `<option value="${v}"${f.sort === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>
    <a class="btn only-pc" id="toMap">地図で見る</a><button class="btn only-pc" data-share>スマホに送る</button><button class="btn" data-dl="csv">CSV</button><button class="btn pri" data-dl="xlsx">Excelをダウンロード</button></div></div><div id="tbl" class="tbl" tabindex="0" aria-label="店舗一覧"></div></section>`;
  bindFilter($(".rail"));
  $("#sort").onchange = e => { f.sort = e.target.value; page = 0; syncURL(); refresh(); };
  $("[data-filter]").onclick = filterDialog; $("[data-share]").onclick = share;
  $$("[data-dl]").forEach(b => b.onclick = async () => { b.disabled = true; try { await download(b.dataset.dl); } finally { b.disabled = false; } });
  $("#tbl").onclick = e => {
    if (e.target.matches("[data-all]")) { const vis = rows.slice(page * PER, page * PER + PER); vis.forEach(r => e.target.checked ? sel.add(r.id) : sel.delete(r.id)); return drawTable(); }
    const pg = e.target.closest("[data-pg]"); if (pg) { page += +pg.dataset.pg; drawTable(); $("#tbl").scrollTop = 0; return; }
    const tr = e.target.closest("[data-id]"); if (!tr) return;
    if (e.target.closest(".pick")) { if (e.target.matches("input")) { e.target.checked ? sel.add(tr.dataset.id) : sel.delete(tr.dataset.id); counts(); } return; }
    if (e.target.closest("a")) return;
    $$(".cur", $("#tbl")).forEach(x => x.classList.remove("cur")); tr.classList.add("cur"); openDetail(rows.find(r => r.id === tr.dataset.id));
  };
  $("#tbl").onkeydown = e => { if (e.key === "Enter" && e.target.matches(".nm")) { e.preventDefault(); e.target.click(); } };
  await refresh();
}
function counts() {
  $("#cnt").innerHTML = `<b>${num(rows.length)}</b>件`; $("#sum").textContent = summary() + (sel.size ? `（${num(sel.size)}件を選択中）` : "");
  $("#toMap") && ($("#toMap").href = link("map"));
  $$("[data-dl]").forEach(b => { b.innerHTML = b.dataset.dl === "csv" ? "CSV" : sel.size ? `選択した${num(sel.size)}件をExcelでダウンロード` : 'Excel<span class="only-pc">をダウンロード</span>'; b.setAttribute("aria-label", `${b.dataset.dl === "csv" ? "CSV" : "Excel"}をダウンロード`); });
}
function drawTable() {
  counts();
  const t = $("#tbl"), vis = rows.slice(page * PER, page * PER + PER), pages = Math.ceil(rows.length / PER);
  if (!vis.length) { t.innerHTML = `<div class="empty"><h2>条件に合う店舗がありません</h2><p>「データ範囲（許可月）」を広げるか、業態などの条件を外してください。</p></div>`; return; }
  const multi = f.a.length !== 1;
  t.innerHTML = `<table><colgroup><col style="width:46px"><col style="width:44px"><col style="width:18%"><col style="width:13%"><col><col style="width:16%"><col style="width:46px"><col style="width:106px"><col style="width:92px"></colgroup><thead><tr><th class="pick"><label><input type="checkbox" data-all aria-label="このページをすべて選択"${vis.every(r => sel.has(r.id)) ? " checked" : ""}></label></th><th>相性</th><th>屋号</th><th>業態</th><th>所在地</th><th>営業者</th><th class="r">系列</th><th>電話番号</th><th>許可日</th></tr></thead><tbody>${vis.map(r => `<tr data-id="${r.id}"${$("#sheet").dataset.id === r.id ? ' class="cur"' : ""}><td class="pick"><label><input type="checkbox" aria-label="${esc(r.n)}を選択"${sel.has(r.id) ? " checked" : ""}></label></td><td class="c-fit">${fitTag(r)}</td><td class="c-n"><button class="nm">${esc(r.n)}</button></td><td class="c-g">${genreCell(r)}</td><td class="c-a">${esc(multi ? r.a : r.a.replace(areaMap[r.area].p + areaName(r.area), ""))}</td><td class="c-c">${r.c ? esc(r.c) + (r.rp ? `<small>${esc(r.rp)}</small>` : "") : '<span class="none">記載なし</span>'}</td><td class="r c-s">${r.sn > 1 ? r.sn : ""}</td><td class="c-t">${r.t ? `<a href="tel:${r.t}">${r.t}</a>` : '<span class="none">―</span>'}</td><td class="c-d">${ymd(r.d) || "―"}${kindTag(r)}${expired(r) ? '<span class="warn">期限切れ</span>' : ""}</td></tr>`).join("")}</tbody></table>
    <div class="pgr"><button class="btn" data-pg="-1"${page ? "" : " disabled"}>前の100件</button><span>${num(page * PER + 1)}〜${num(Math.min(rows.length, page * PER + PER))}件目</span><button class="btn" data-pg="1"${page + 1 < pages ? "" : " disabled"}>次の100件</button></div>`;
}

/* ---------- 地図 ---------- */
const PINS = 6000;
async function mapView() {
  main.className = "v-map";
  main.innerHTML = `<div id="map" role="application" aria-label="店舗の地図"></div>
    <div class="mtop"><button class="mcond" data-filter><b id="cnt">…</b><span id="sum"></span></button></div>
    <div class="legend"><span><i style="background:${ShopMap.COLOR.A}"></i>主力</span><span><i style="background:${ShopMap.COLOR.B}"></i>扱う</span><span><i style="background:${ShopMap.COLOR.C}"></i>少なめ</span><span class="thin"><i></i>薄い色はおおよその位置</span></div>
    <button class="here" data-here aria-label="現在地へ移動"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M21 3 3 10.5l7.5 3L13.500 21z"/></svg></button>
    <section class="near" id="near"><button class="grab" aria-expanded="false" id="grab"><span id="nearT">この範囲の店</span></button><ul id="nearL"></ul></section>`;
  smap?.destroy(); smap = null;
  const my = ++seq, m = await ShopMap.create($("#map"), r => openDetail(r));
  if (my !== seq || view !== "map") return m.destroy();
  smap = m;
  $("[data-filter]").onclick = filterDialog;
  $("#grab").onclick = () => { const o = $("#near").classList.toggle("open"); $("#grab").setAttribute("aria-expanded", o); near(); };
  $("#nearL").onclick = e => { const li = e.target.closest("[data-id]"); if (!li) return; const r = rows.find(x => x.id === li.dataset.id); $("#near").classList.remove("open"); smap.show(r); openDetail(r); };
  $("[data-here]").onclick = () => { if (!navigator.geolocation) return toast("この端末では現在地を使えません"); toast("現在地を確認しています"); navigator.geolocation.getCurrentPosition(p => smap.locate({ lat: p.coords.latitude, lng: p.coords.longitude }), () => toast("現在地を取得できません。端末の位置情報の設定を確認してください。"), { enableHighAccuracy: true, timeout: 10000 }); };
  smap.onMove(() => near());
  await refresh();
}
function near() {
  if (view !== "map" || !smap) return;
  const inb = smap.bounds(), c = smap.center(), k = Math.cos(c.lat * Math.PI / 180);
  const v = rows.filter(r => r.la && inb(r)); $("#nearT").textContent = `この範囲の店 ${num(v.length)}件`;
  if (!$("#near").classList.contains("open") && !matchMedia("(min-width:900px)").matches) return;
  const dist = r => Math.hypot(r.la - c.lat, (r.ln - c.lng) * k);
  $("#nearL").innerHTML = v.sort((a, b) => dist(a) - dist(b)).slice(0, 60).map(r => `<li data-id="${r.id}"><button>${fitTag(r)}<span><b>${esc(r.n)}</b><small><span>${esc(r.g)}</span><span>${ymd(r.d)}${r.k === "新規" ? " 新規" : ""}</span></small></span></button></li>`).join("") || '<li class="none">この範囲に店がありません。地図を動かすか、条件を変えてください。</li>';
}

async function refresh() {
  const my = ++seq;
  try {
    const r = await search(); if (my !== seq) return; rows = r;
    if (view === "list") drawTable();
    if (view === "map" && smap) {
      const pins = rows.filter(r => r.la); $("#cnt").textContent = `${num(rows.length)}件`; $("#sum").textContent = summary();
      if (pins.length > PINS) toast(`地図には先頭の${num(PINS)}件を表示します。条件で絞り込んでください。`);
      smap.set(pins.slice(0, PINS), true); near();
    }
  } catch (e) {
    if (my !== seq) return; rows = [];
    const msg = e.hint || "データを読み込めませんでした。通信状態を確認して、もう一度開いてください。"; if (!e.hint) console.error(e);
    if (view === "list") { counts(); $("#tbl").innerHTML = `<div class="empty"><h2>表示できません</h2><p>${esc(msg)}</p></div>`; } else { $("#cnt").textContent = "0件"; smap?.set([], false); toast(msg); }
  }
  const b = $("#dlg.fdlg [data-close]"); if (b) b.textContent = `${num(rows.length)}件を見る`;
}

/* ---------- ダッシュボード ---------- */
const GRID = { "01": [12, 0], "02": [12, 2], "03": [12, 3], "05": [11, 3], "04": [12, 4], "06": [11, 4], "07": [12, 5], "15": [11, 5], "08": [13, 6], "09": [12, 6], 10: [11, 6], 20: [10, 6], 16: [10, 5], 17: [9, 5], 18: [8, 6], 21: [9, 6], 12: [13, 7], 11: [12, 7], 13: [12, 8], 14: [11, 8], 19: [11, 7], 22: [10, 7], 23: [9, 7], 25: [8, 7], 26: [7, 6], 24: [8, 8], 29: [7, 8], 27: [6, 7], 30: [6, 8], 28: [6, 6], 31: [5, 6], 33: [5, 7], 32: [4, 6], 34: [4, 7], 35: [3, 7], 37: [5, 9], 36: [5, 10], 38: [4, 9], 39: [4, 10], 40: [1, 7], 41: [0, 7], 42: [0, 8], 44: [2, 8], 43: [1, 8], 45: [2, 9], 46: [1, 9], 47: [0, 11] };
async function homeView() {
  main.className = "v-home";
  const by = {}; idx.areas.forEach(a => { const p = by[a.c.slice(0, 2)] ||= { n: a.p, t: 0, a: 0, r: 0 }; p.t += a.t; p.a++; });
  const direct = idx.sources.filter(s => s.id !== "i2fas"), nat = idx.sources.find(s => s.id === "i2fas");
  const cover = s => { const g = idx.areas.filter(a => s.area.length === 5 ? a.c === s.area : a.c.startsWith(s.area) && a.s.includes(s.id)); const t = g.reduce((x, a) => x + a.t, 0) || 1; return { tel: g.reduce((x, a) => x + a.tel, 0) / t, corp: g.reduce((x, a) => x + a.corp, 0) / t }; };
  const meter = v => `<span class="meter" title="${Math.round(v * 100)}%"><i style="width:${v * 100}%"></i></span><span class="mv">${Math.round(v * 100)}%</span>`;
  const go = s => `#/list?p=${s.area.slice(0, 2)}${s.area.length === 5 ? `&a=${s.area}` : ""}`;
  main.innerHTML = `<section class="hero"><div class="lead"><h1><span id="lm">直近3か月</span>に許可が出た<br class="only-sp">飲食店、<br><b id="nw">…</b>軒。</h1>
      <p>自治体が公開する食品営業許可のデータを毎週集め、酒販店の新規開拓に使えるリストに整えています。</p>
      <form id="go"><label class="fld"><span>都道府県</span><select name="p"><option value="">全国</option>${prefs().map(([c, n]) => `<option value="${c}"${c === DEF.p ? " selected" : ""}>${n}</option>`).join("")}</select></label><label class="fld"><span>市区町村</span><select name="a"></select></label><button class="btn pri">リストを開く</button></form>
      <dl class="facts"><div><dt>収録店舗</dt><dd>${num(idx.total)}</dd></div><div><dt>市区町村</dt><dd>${num(idx.areas.length)}</dd></div><div><dt>電話番号あり</dt><dd>${num(idx.tel)}</dd></div><div><dt>営業者名あり</dt><dd>${num(idx.corp)}</dd></div></dl></div>
    <figure class="jp"><div class="tiles" id="tiles"><img class="bomb" src="cocabomb.webp" alt="" width="1100" height="718">${Object.entries(GRID).map(([c, [x, y]]) => `<a href="#/list?p=${c}&per=3m" data-c="${c}" style="grid-column:${x + 1};grid-row:${y + 1}"><i></i><span${/^(01|14|30|46)$/.test(c) ? ' class="l3"' : ""}>${esc((by[c]?.n || "").replace(/[都府県]$/, "") || "―")}</span></a>`).join("")}</div><figcaption id="tcap">色の高さは、直近3か月の許可件数を表します。都道府県を選ぶとリストが開きます。</figcaption></figure></section>
    <section class="blk"><div class="bh"><h2>データを直接集めている自治体</h2><p>${direct.length}の公開データを、自治体から直接集めています。「更新の目安」は、公開元のこれまでの更新実績から判断したものです。</p></div>
      <div class="scr"><table class="src"><thead><tr><th>自治体</th><th>更新の目安</th><th>最新の許可日</th><th class="r">収録店舗</th><th>電話番号</th><th>営業者名</th><th>取得状況</th><th>公開元</th></tr></thead><tbody>${direct.map(s => { const c = cover(s); return `<tr><td><a href="${go(s)}">${esc(s.name.replace("(", "（").replace(")", "）"))}</a></td><td>${esc(s.cycle)}</td><td class="n">${ymd(s.latest) || "―"}</td><td class="r n">${num(s.count)}</td><td class="mt">${meter(c.tel)}</td><td class="mt">${meter(c.corp)}</td><td>${s.ok ? (s.error ? '<span class="st some">一部取得</span>' : '<span class="st ok">取得済み</span>') : `<span class="st ng" title="${esc(s.error)}">前回のデータ</span>`}</td><td><a href="${esc(s.page)}" target="_blank" rel="noopener">開く</a> <small>${esc(s.license)}</small></td></tr>`; }).join("")}</tbody></table></div></section>
    <section class="blk nat"><div class="bh"><h2>全国の補完データ</h2><p>厚生労働省の食品衛生申請等システムから、${num(idx.areas.length)}市区町村分を取り込んでいます（${ym(nat?.asof)}末時点）。対象は、電子申請をした店のうち、掲載に同意した店だけです。上の自治体の店についても、業態・電話番号・法人番号をこのデータで補っています。</p></div>
      <div class="prefs">${prefs().map(([c, n]) => { const g = idx.areas.filter(a => a.c.startsWith(c)); return `<details><summary>${n}<span>${g.length}市区町村　${num(by[c].t)}件</span></summary><ul>${g.map(a => `<li><a href="#/list?p=${c}&a=${a.c}">${esc(a.n)}</a><span>${num(a.t)}件　${ym(a.m)}</span></li>`).join("")}</ul></details>`; }).join("")}</div></section>
    <section class="blk two"><div><h2>更新の記録</h2><ul class="log">${idx.log.slice(0, 8).map(l => `<li><time>${ymd(l.at.slice(0, 10))}</time><span>${num(l.added)}件を追加${l.removed ? `、${num(l.removed)}件が掲載終了` : ""}${l.failed.length ? `<small>取得できなかった公開元：${esc(l.failed.join("、"))}</small>` : ""}</span></li>`).join("")}</ul></div>
      <div><h2>データの読み方</h2><ul class="notes"><li>許可が出た店の一覧です。開店前の店や、廃業の届出がまだの店も含まれます。</li><li>「推定」と付いた業態は、公開データに記載がないため、店名と許可の種類から判断したものです。</li><li>系列店は、同じ法人名・法人番号の店舗をまとめています。</li><li>自治体が公開していない項目は空欄です。個人営業者の住所は表示しません。</li><li>特定商取引法や個人情報保護法に沿ってご利用ください。</li></ul></div></section>
    <footer class="foot"><p>出典：各自治体および厚生労働省が公開する食品営業許可のデータを加工して作成（出典とライセンスは上の表に記載）。住所の座標は Geolonia 住所データ（CC BY 4.0）と国土地理院の住所検索を利用しています。各自治体が内容を保証するものではありません。</p></footer>`;
  const form = $("#go"), fill = () => { const p = form.p.value; form.a.innerHTML = `<option value="">${p ? within(p) : "すべて"}</option>` + idx.areas.filter(a => p && a.c.startsWith(p)).map(a => `<option value="${a.c}"${a.c === DEF.a[0] ? " selected" : ""}>${esc(a.n)}</option>`).join(""); };
  form.p.onchange = fill; fill();
  form.onsubmit = e => { e.preventDefault(); location.hash = `#/list?p=${form.p.value}${form.a.value ? `&a=${form.a.value}` : ""}`; };
  const cnt = {}; idx.areas.forEach(a => { const c = a.c.slice(0, 2); cnt[c] = (cnt[c] || 0) + a.r3; });
  const mx = Math.max(...Object.values(cnt)), cap = $("#tcap"), base = cap.textContent;
  $("#nw").textContent = num(Object.values(cnt).reduce((x, y) => x + y, 0));
  requestAnimationFrame(() => requestAnimationFrame(() => $$("#tiles a").forEach(a => {
    const c = a.dataset.c, v = cnt[c] || 0, h = Math.sqrt(v / mx), t = `${by[c]?.n || ""}　直近3か月の許可 ${num(v)}件　収録 ${num(by[c]?.t)}件`;
    a.style.setProperty("--h", `${v ? 8 + 92 * h : 0}%`); a.classList.toggle("full", h > .56); a.setAttribute("aria-label", t);
    a.onmouseenter = a.onfocus = () => cap.textContent = t; a.onmouseleave = a.onblur = () => cap.textContent = base;
  })));
}

/* ---------- 起動 ---------- */
let ready = false;
// 担当エリアを、リストと地図の最初の条件にする
function useAreas() {
  const p = Account.profile; if (!p) return;
  DEF.p = p.pref || "13"; DEF.a = p.pref ? [...p.areas] : ["13103"]; f = structuredClone(DEF);
}
async function routeTo() {
  if (!ready) return;
  const v = readURL(); view = ["list", "map"].includes(v) || Cocalero.pages[v] || (Account.on && Account.pages[v]) ? v : "home"; const coca = Cocalero.pages[view], acc = Account.pages[view]; Cocalero.leave();
  if ($("#dlg").open) $("#dlg").close();
  closeSheet(); sel.clear(); page = 0; seq++; if (view !== "map") { smap?.destroy(); smap = null; }
  document.body.dataset.view = view; if (view === "list" || view === "map") syncURL(); else navLinks();
  document.title = coca || acc ? `${(coca || acc)[0]} | ToyoLog` : { home: "ToyoLog 飲食店の新規開拓リスト", list: "リスト | ToyoLog", map: "地図 | ToyoLog" }[view];
  if (view === "home" || coca || acc) scrollTo(0, 0);
  if (coca) return coca[1]();
  if (acc) return acc[1](toast, () => { useAreas(); navLinks(); });
  await ({ home: homeView, list: listView, map: mapView }[view])();
}
Cocalero.toast = toast;
addEventListener("hashchange", routeTo);
addEventListener("pointerdown", e => $$(".ms[open]").forEach(d => { if (!d.contains(e.target)) d.open = false; }));
addEventListener("keydown", e => { const d = e.key === "Escape" && $(".ms[open]"); if (d) { d.open = false; $("summary", d).focus(); e.preventDefault(); e.stopImmediatePropagation(); } }, true);
addEventListener("keydown", e => { if (e.key === "Escape" && !$("#dlg").open) closeSheet(); });
addEventListener("gmapfail", () => { if (view === "map") { toast("Googleマップのキーを確認してください。国土地理院の地図で表示します。"); mapView(); } });
$("#dlg").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
(async () => {
  try { idx = await getJSON("data/index.json"); } catch { main.innerHTML = '<div class="empty"><h2>データを読み込めませんでした</h2><p>通信状態を確認して、再読み込みしてください。</p></div>'; return; }
  areaMap = Object.fromEntries(idx.areas.map(a => [a.c, a])); srcMap = Object.fromEntries(idx.sources.map(s => [s.id, s]));
  $("#topAt").textContent = `${ymd(idx.at.slice(0, 10))} 更新`;
  await Account.start(idx); useAreas(); ready = true;
  await routeTo();
})();
})();

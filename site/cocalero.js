// コカレロの提案書・メニュー・備品協賛依頼のページ。素材は cocalero/ にある。
(() => {
"use strict";
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const main = $("#main"), B = "cocalero/";
const PDF = { href: B + "202612_Cocalero_ON.pdf", name: "202612_Cocalero_ON_提案書.pdf" };
const logo = c => `<img class="clogo" src="${B}logo-${c}.webp" alt="COCALERO" width="480" height="98">`;
const DL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14"/></svg>';

// 宛先は収集クローラー対策で暗号化してあり、ボタンを押したときだけ復元する。画面やHTMLに文字として出さないこと。
const SEAL = ["5f3P7YBc1hGVGtE+bTHEMQ==", "Dorxl/89LGy/4Ytm", "IQ8yAkPbA6dTAOFNY0GSqLZaE96Jr0V4UikL//BfEz1wfeVNIHNTyt653RXAEg=="];
const unseal = async () => {
  const [k, iv, d] = SEAL.map(s => Uint8Array.from(atob(s), c => c.charCodeAt(0)));
  const key = await crypto.subtle.importKey("raw", k, "AES-GCM", false, ["decrypt"]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, d));
};
const mail = (subject, lines) => `?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\r\n"))}`;
const MAILS = {};
main.addEventListener("click", async e => {
  const b = e.target.closest("[data-mail],[data-addr]"); if (!b || !e.isTrusted) return;
  try {
    const to = await unseal();
    if (b.dataset.mail) location.href = "mail" + "to:" + to + MAILS[b.dataset.mail];
    else { await navigator.clipboard.writeText(to); Cocalero.toast("メールアドレスをコピーしました"); }
  } catch { Cocalero.toast("宛先を開けませんでした。ブラウザを最新版にして試してください。"); }
});
MAILS.menu = mail("コカレロ メニュー印刷の依頼", ["メニューの印刷をお願いします。", "", "■ 印刷内容", "メニュー番号：No.", "メニュー価格：", "印刷サイズ：A4 / A3", "ラミネート：あり / なし", "ラミネートのふち：あり / なし（ラミネート時）", "部数：", "", "■ 納品先", "店名：", "郵便番号：〒", "住所：", "電話番号：", "納品希望時間：午前中 / 14-16時 / 16-18時 / 18-20時 / 19-21時"]);
MAILS.tool = mail("コカレロ 備品協賛の依頼", ["備品の協賛について相談したいです。", "", "品番：SP-", "数量：", "店名：", "住所："]);

const contacts = kind => `<section class="ct" aria-label="お問い合わせ先">
  <div><h2>お問い合わせ先1</h2><div class="cc"><span class="cl"><img src="${B}intrepid.webp" alt="" width="400" height="373"></span><div><p class="co">イントレピッド・スピリッツ・<wbr>ジャパン株式会社</p><p>事業開発　豊沢 泰輝</p><div class="cb"><button class="btn go" data-mail="${kind}">メールを送る</button><button class="btn" data-addr>アドレスをコピー</button></div></div></div></div>
  <div><h2>お問い合わせ先2</h2><div class="cc"><span class="cl"><img class="k" src="${B}kokubu.webp" alt="国分" width="382" height="80"></span><div><p class="co">国分グループ</p><p>全国の国分 営業担当者まで</p><a class="btn go" href="https://www.kokubu.co.jp/liquors/catalogue/digital/" target="_blank" rel="noopener">国分WEBカタログ</a></div></div></div>
</section>`;

/* ---------- 提案書 ---------- */
const TOC = ["表紙", "コカレロブランドについて", "市場トレンド", "クラシコ", "ヴィーダ", "ピカンテ", "デ・アルトゥーラ", "飲み方のご提案 コカハイ", "サポートツール", "メニュー・店内POPのご依頼手順", "商品一覧", "20ml 商品詳細"];
let watch;
function proposal() {
  main.className = "v-proposal coc";
  main.innerHTML = `<div class="ch stick">${logo("black")}<h1>提案書</h1>
      <label class="jump"><span class="vh">目次</span><select id="jump">${TOC.map((t, i) => `<option value="${i}">${i ? i + ". " : ""}${t}</option>`).join("")}</select></label>
      <a class="btn go" href="${PDF.href}" download="${PDF.name}">${DL}<span>PDFを<wbr>ダウンロード</span></a></div>
    <div class="pv"><nav class="toc" aria-label="提案書の目次"><h2>目次</h2><ol>${TOC.map((t, i) => `<li><button data-p="${i}"><i>${i || ""}</i><span>${t.replace("POPの", "POPの<br>")}</span></button></li>`).join("")}</ol></nav>
      <div class="pgs">${TOC.map((t, i) => { const n = String(i).padStart(2, "0"); return `<a id="p${i}" data-i="${i}" href="${B}proposal/${n}.webp" target="_blank" rel="noopener" aria-label="${t}を拡大"><img src="${B}proposal/${n}.webp" alt="提案書 ${i ? i + "ページ " : ""}${t}" width="1920" height="1080"${i > 1 ? ' loading="lazy"' : ""}></a>`; }).join("")}</div></div>`;
  const jump = $("#jump"), go = i => $("#p" + i).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
  const mark = i => { jump.value = i; $$(".toc button").forEach((b, k) => k === i ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")); };
  $(".toc").onclick = e => { const b = e.target.closest("[data-p]"); if (b) go(+b.dataset.p); };
  jump.onchange = () => go(+jump.value);
  const pages = $$(".pgs a");
  watch = () => { const line = innerHeight * .4; let c = 0; pages.forEach((p, i) => { if (p.getBoundingClientRect().top < line) c = i; }); if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) c = pages.length - 1; mark(c); };
  addEventListener("scroll", watch, { passive: true }); mark(0);
}

/* ---------- メニュー ---------- */
const MENUS = [["クラシコ", "ボム・ショット・ソーダ", "A4", "コカレロ汎用メニューA4_2612-01"], ["ヴィーダ", "ボム・ショット・ソーダ", "A4", "コカレロ汎用メニューA4_2612-02"], ["ピカンテ", "ボム・ショット・ソーダ", "A4", "コカレロ汎用メニューA4_2612-03"], ["コカボム", "3フレーバー", "A4", "コカレロ汎用メニューA4_2612-04"], ["ショット", "3フレーバー", "A4", "コカレロ汎用メニューA4_2612-05"], ["ソーダ（ハイボール）", "3フレーバー", "A4", "コカレロ汎用メニューA4_2612-06"], ["全9種", "均一価格タイプ", "A4", "コカレロ汎用メニューA4_2612-07"], ["全9種", "個別価格タイプ", "A4", "コカレロ汎用メニューA4_2612-08"], ["コカハイ！", "クラシコ ハイボール", "A5", "コカレロハイボール　メニュー表"], ["ピカンテショット", "", "A4", "261201_cocalero_picante_A4_350dpi"]];
const two = i => String(i + 1).padStart(2, "0");
const TONE = { "クラシコ": "clasico", "ヴィーダ": "vida", "ピカンテ": "picante", "デ・アルトゥーラ": "altura" };
const lam = (k, t, d) => `<li><span class="lam ${k}"><img src="${B}menu/09.webp" alt="" width="560" height="792" loading="lazy"></span><b>${t}</b><small>${d}</small></li>`;
async function menu() {
  main.className = "v-menu coc";
  main.innerHTML = `<div class="ch">${logo("black")}<h1>メニューPDFダウンロード</h1></div>
    <ul class="mg">${MENUS.map(([t, s, z, f], i) => `<li><a href="${B}menu/menu-${two(i)}.pdf" download="${f}.pdf"><span class="th"><img src="${B}menu/${two(i)}.webp" alt="" width="560" height="792"><i>${i + 1}</i></span><b>${t}</b><small>${s}</small><span class="get">${DL}${z}のPDF</span></a></li>`).join("")}</ul>
    <section class="how"><div class="hh"><h2>印刷から依頼する方法</h2><p>印刷してお店へお届けすることもできます。</p></div>
      <div class="flow">
        <div class="st1"><h3><i>1</i>一覧からメニュー番号を選ぶ</h3><ol class="nums">${MENUS.map(([t], i) => `<li><img src="${B}menu/${two(i)}.webp" alt="" width="560" height="792" loading="lazy"><i>${i + 1}</i><span class="vh">${t}</span></li>`).join("")}</ol></div>
        <div class="st2"><h3><i>2</i>下記を担当者へお伝えください</h3><div class="need">
          <div><h4>印刷内容</h4><dl><div><dt>メニュー番号</dt><dd>例）No.9</dd></div><div><dt>メニュー価格</dt><dd>例）ALL ¥800-</dd></div><div><dt>印刷サイズ</dt><dd>例）A4 ／ A3</dd></div><div><dt>ラミネート</dt><dd>あり ／ なし</dd></div><div><dt>ラミネートのふち</dt><dd>あり ／ なし（ラミネート時）</dd></div><div><dt>部数</dt><dd>例）5部</dd></div></dl></div>
          <div><h4>納品先</h4><dl><div><dt>店名</dt><dd>例）コカレロバー 渋谷店</dd></div><div><dt>郵便番号</dt><dd>例）〒000-0000</dd></div><div><dt>住所</dt><dd>例）東京都○○区○○1-2-3</dd></div><div><dt>電話番号</dt><dd>例）00-0000-0000</dd></div><div><dt>納品希望時間<small>ヤマト便</small></dt><dd class="slots"><span>午前中</span><span>14-16時</span><span>16-18時</span><span>18-20時</span><span>19-21時</span></dd></div></dl></div></div></div>
      </div>
      <div class="lams"><h3>ラミネート仕様の見かた</h3><ul>${lam("no", "なし", "用紙のみ")}${lam("rim", "あり・ふちあり", "周囲に透明の余白")}${lam("cut", "あり・ふちなし", "用紙の端でカット")}</ul></div>
      <div class="send"><p><b>オリジナルのメニューやポスターも承ります。</b>詳しくは担当までお問い合わせください。</p><button class="btn go" data-mail="menu">依頼メールを作成</button></div></section>
    <section class="pl"><div class="ch">${logo("black")}<h2>商品一覧</h2><label class="find"><span class="vh">商品を絞り込む</span><input id="pq" type="search" placeholder="品名・容量・コードで絞り込む"></label></div><div id="pt"></div><p class="pn"><b>未登録の商品は商品部までお問い合わせください。</b><br>小売単価は2026年末時点です。コードを押すとコピーできます。</p></section>
    ${contacts("menu")}`;
  let items;
  try { const r = await fetch(B + "products.json", { cache: "no-cache" }); if (!r.ok) throw 0; items = await r.json(); } catch { const e = $("#pt"); if (e) e.innerHTML = '<p class="none">商品一覧を読み込めませんでした。ページを再読み込みしてください。</p>'; return; }
  const box = $("#pt"), q = $("#pq"); if (!box) return;
  const code = (v, l) => `<td class="cd" data-l="${l}">${v ? `<button data-copy="${v}" title="コピー">${v}</button>` : '<span class="none">未登録</span>'}</td>`;
  const draw = () => {
    const w = q.value.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
    const v = items.filter(x => w.every(k => [x.brand, x.name, x.size, x.jan, x.kokubu, x.kakuyasu].join(" ").toLowerCase().includes(k)));
    const groups = []; v.forEach(x => { const k = x.brand === "コカレロ" ? `コカレロ ${x.name}` : x.brand; let g = groups.find(g => g.k === k); if (!g) groups.push(g = { k, tone: TONE[x.name] || "etc", r: [] }); g.r.push(x); });
    box.innerHTML = groups.length ? `<table class="pt"><thead><tr><th>品名</th><th class="r">容量</th><th class="r">小売単価</th><th class="r">入数</th><th>JANコード</th><th>国分コード</th><th>カクヤスコード</th></tr></thead>${groups.map(g => `<tbody class="t-${g.tone}"><tr class="gh"><th colspan="7" scope="rowgroup">${esc(g.k)}</th></tr>${g.r.map(x => `<tr><th scope="row">${esc(x.name)}</th><td class="sz">${esc(x.size.replace("ml", ""))}<small>ml</small></td><td class="yen">¥${x.price.toLocaleString("ja-JP")}</td><td class="pk">${x.pack}<small>本</small></td>${code(x.jan, "JAN")}${code(x.kokubu, "国分")}${code(x.kakuyasu, "カクヤス")}</tr>`).join("")}</tbody>`).join("")}</table>` : '<p class="none nohit">一致する商品がありません。品名やコードの一部だけで探してみてください。</p>';
  };
  q.oninput = draw; draw();
  box.onclick = async e => { const b = e.target.closest("[data-copy]"); if (!b) return; try { await navigator.clipboard.writeText(b.dataset.copy); Cocalero.toast(`${b.dataset.copy} をコピーしました`); } catch { Cocalero.toast("コピーできませんでした。番号を長押しして選択してください。"); } };
}

/* ---------- 備品協賛依頼 ---------- */
const TOOLS = [["店内演出・告知ツール", ["ボトルクーラー\n（グラストレイ付き）", "コカレロボムタワー LED", "ネオンサイン", "Tシャツ", "メニュー表", "ポスター"]], ["グラスウェア", ["ショットグラス", "コカレロボムグラス", "ハイボールグラス", "フルートグラス", "スピリッツグラス", "ピカンテ\nメタルショットグラス", "クラシコ\nボタニカルタンブラー", "ヴィーダ\nボタニカルタンブラー"]]];
function support() {
  main.className = "v-support coc"; let n = 0;
  main.innerHTML = `<div class="ch">${logo("white")}<h1>パートナー店様向けサポートツール</h1></div><p class="band">ご販売実績に応じてサポートさせて頂きます</p>
    ${TOOLS.map(([h, l], k) => `<section class="tg g${k}"><h2>${h}</h2><ul>${l.map(t => { const c = String(++n).padStart(2, "0"); return `<li><img src="${B}support/${c}.webp" alt="" width="520" height="${k ? 572 : 428}"${k ? ' loading="lazy"' : ""}><span>品番：SP-${c}</span><b>${t.replace("\n", "<br>")}</b></li>`; }).join("")}</ul></section>`).join("")}
    ${contacts("tool")}`;
}

window.Cocalero = {
  toast() {},
  pages: { proposal: ["提案書", proposal], menu: ["メニュー", menu], support: ["備品協賛依頼", support] },
  leave() { if (watch) removeEventListener("scroll", watch); watch = null; },
};
})();

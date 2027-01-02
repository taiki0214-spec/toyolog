// 日本語を文節の切れ目で改行する。Chrome と Edge は CSS(word-break:auto-phrase)で足り、Safari などは BudouX で改行位置を入れる。
(() => {
"use strict";
if (CSS.supports("word-break", "auto-phrase") && !/[?&]wrap=js/.test(location.search)) return;
const SEL = "h1,h2,h3,p,figcaption,.notes li,.tips li,.ck2 span,.ck2 small";
const split = e => {
  if (e._wrap === e.textContent || e.textContent.length < 9) return;
  e._wrap = e.textContent; e.classList.add("bx");
  const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), list = []; while (w.nextNode()) list.push(w.currentNode);
  for (const t of list) {
    if (!/[぀-ヿ一-鿿]/.test(t.data) || t.parentElement.closest("button,a,select,input")) continue;
    const c = budoux.parse(t.data); if (c.length < 2) continue;
    t.replaceWith(...c.flatMap((x, i) => i ? [document.createElement("wbr"), x] : [x]));
  }
};
const s = document.createElement("script"); s.src = "vendor/budoux.js";
s.onload = () => { const run = () => document.querySelectorAll(SEL).forEach(split); run(); new MutationObserver(run).observe(document.body, { childList: true, subtree: true }); };
document.head.append(s);
})();

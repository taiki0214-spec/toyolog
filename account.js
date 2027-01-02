// 新規登録・ログイン・設定・利用者一覧。会員情報は Firebase (Authentication と Firestore) に置く。
(() => {
"use strict";
const ADMIN = "a99adaebec5617f343f035b7ea1205c4e5d14c5bb4d304598c4703978c5106c6"; // 管理者メールアドレスの照合値。firestore.rules と同じ値にする。
// 登録できる会社のドメイン（完全一致）。firestore.rules の一覧と同じ内容にする（tests/test_account.py で確認）。
const ALLOWED = ["kakuyasu.co.jp", "intrepid-spirits.com", "kpost.kokubu.co.jp"];
const CFG = window.TOYOLOG_ACCOUNT || {}, on = !!CFG.firebase;
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = n => Number(n || 0).toLocaleString("ja-JP");
const main = $("#main"), KEY = "toyolog-profile", SEEN = "toyolog-visit", KNOWN = "toyolog-known";
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境でもログインは続ける */ } }, del(k) { try { localStorage.removeItem(k); } catch { /* 同上 */ } } };
let auth, db, idx, areaMap, profile = null, admin = false, enter;

const ERR = {
  "auth/email-already-in-use": "このメールアドレスは登録済みです。「ログイン」から入ってください。",
  "auth/invalid-credential": "メールアドレスかパスワードが違います。", "auth/wrong-password": "パスワードが違います。", "auth/user-not-found": "メールアドレスかパスワードが違います。",
  "auth/invalid-email": "メールアドレスの形式を確認してください。", "auth/missing-email": "メールアドレスを入力してください。",
  "auth/weak-password": "パスワードは英字と数字を混ぜた8文字以上にしてください。", "auth/password-does-not-meet-requirements": "パスワードは英字と数字を混ぜた8文字以上にしてください。",
  "auth/invalid-action-code": "このリンクは使用済みか、期限が切れています。もう一度メールを送ってください。", "auth/expired-action-code": "このリンクは期限が切れています。もう一度メールを送ってください。",
  "auth/too-many-requests": "短い間に操作が続いたため、一時的に止まっています。数分たってからもう一度お試しください。",
  "auth/network-request-failed": "通信できませんでした。電波の状態を確認して、もう一度お試しください。",
};
// 認証番号メールの送信プログラム（mail/Code.gs）からの返事
const MAIL_ERR = {
  code: "認証番号が違います。メールに届いた6桁の数字を確認してください。", expired: "この認証番号は使えなくなりました。「認証番号をもう一度送る」を押して、新しい番号を受け取ってください。",
  wait: "続けて送ることはできません。1分ほどたってからもう一度お試しください。", many: "送信の回数が上限に達しました。6時間ほどたってからもう一度お試しください。",
  quota: "本日送れるメールの上限に達しました。明日もう一度お試しください。", busy: "混み合っています。少し待ってからもう一度お試しください。",
  domain: "このメールアドレスには送れません。利用を許可された会社のメールアドレスを入力してください。", pass: "パスワードは英字と数字を混ぜた8文字以上にしてください。", login: "ログインの確認ができませんでした。ページを読み込み直してください。",
};
const errText = e => e.say || ERR[e.code] || `うまくいきませんでした。時間をおいてもう一度お試しください。（${e.code || e.message}）`;
const fail = say => { throw Object.assign(new Error(say), { say }); };
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const isAdminMail = async m => await sha("toyolog:" + m.toLowerCase()) === ADMIN;
const me = () => FB.doc(db, "users", auth.currentUser.uid);
const goodPass = p => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
const limit = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(Object.assign(new Error("timeout"), { code: "auth/network-request-failed" })), ms))]);

// 認証番号を送る・照合する。本文を text/plain で送ると、事前確認の通信なしで Apps Script に届く
async function mailer(q) {
  if (q.kind === "verify") q.idToken = await auth.currentUser.getIdToken();
  let r;
  try { r = await limit(fetch(CFG.mailer, { method: "POST", body: JSON.stringify(q) }).then(x => x.json()), 30000); }
  catch { throw Object.assign(new Error("mailer"), { code: "auth/network-request-failed" }); }
  if (r.error) fail(MAIL_ERR[r.error] || "うまくいきませんでした。時間をおいてもう一度お試しください。");
  return r;
}

/* ---------- 共通の部品 ---------- */
// フォーム送信中はボタンを止め、失敗はフォーム内に表示する
function onSubmit(form, run) {
  form.addEventListener("input", () => $(".msg", form).textContent = "");
  form.onsubmit = async e => {
    e.preventDefault();
    const b = $("[type=submit]", form), m = $(".msg", form), t = b.textContent;
    m.textContent = ""; b.disabled = true; b.textContent = "処理しています…";
    try { await run(new FormData(form)); } catch (x) { m.textContent = errText(x); } finally { b.disabled = false; b.textContent = t; }
  };
}
const MSG = '<p class="msg" role="alert"></p>';
const prefs = () => [...new Map(idx.areas.map(a => [a.c.slice(0, 2), a.p]))];
const within = p => ({ "01": "道内", 13: "都内", 26: "府内", 27: "府内" }[p] || "県内") + "すべて";
const areaText = (p, list) => list?.length ? list.map(c => areaMap[c]?.n || c).join("、") : p ? `${prefs().find(x => x[0] === p)?.[1] || ""}全域` : "未設定";
// 担当エリアの入力欄。get() が選択中の { pref, areas } を返す
function areaPicker(box, pref, areas) {
  let p = pref || "", a = [...(areas || [])];
  const label = () => a.length > 1 ? `${a.length}地域を選択中` : a.length ? esc(areaMap[a[0]]?.n) : within(p);
  const chips = () => { $(".chips", box).innerHTML = a.map(c => `<button type="button" class="chip" data-del="${c}" aria-label="${esc(areaMap[c]?.n)}を外す">${esc(areaMap[c]?.n)}<i aria-hidden="true">×</i></button>`).join(""); $(".msv", box).innerHTML = label(); $$("[name=area]", box).forEach(x => x.checked = a.includes(x.value)); $("[name=areaall]", box).checked = !a.length; };
  const draw = () => {
    box.innerHTML = `<label class="fld"><span>都道府県</span><select name="pref"><option value="">あとで設定する</option>${prefs().map(([c, n]) => `<option value="${c}"${c === p ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>${p ? `<div class="fld"><span>市区町村（複数選択できます）</span><details class="ms"><summary><span class="vh">市区町村</span><b class="msv"></b></summary><div class="ms-p">
      <input type="search" data-msq placeholder="市区町村名で探す" aria-label="市区町村名で探す"><div class="ms-l"><label class="ms-all"><input type="checkbox" name="areaall">${within(p)}</label>${idx.areas.filter(x => x.c.startsWith(p)).map(x => `<label data-n="${esc(x.n)}"><input type="checkbox" name="area" value="${x.c}"><span>${esc(x.n)}</span></label>`).join("")}</div>
      <button type="button" class="btn pri wide" data-msx>選択を終える</button></div></details></div><div class="chips"></div>` : ""}`;
    if (p) chips();
    box.dispatchEvent(new CustomEvent("area", { detail: !!p }));
  };
  box.onchange = e => { const t = e.target; if (t.name === "pref") { p = t.value; a = []; draw(); $("[name=pref]", box).focus(); } else if (t.name === "area") { a = t.checked ? [...a, t.value] : a.filter(x => x !== t.value); chips(); } else if (t.name === "areaall") { a = []; chips(); } };
  box.oninput = e => { if (e.target.matches("[data-msq]")) { const w = e.target.value.normalize("NFKC").trim(); $$(".ms-l label", box).forEach(l => l.hidden = !!w && !(l.dataset.n || "").includes(w)); } };
  box.onkeydown = e => { if (e.key === "Enter" && e.target.matches("[data-msq]")) e.preventDefault(); };
  box.onclick = e => { const d = e.target.closest("[data-del]"); if (d) { a = a.filter(x => x !== d.dataset.del); chips(); } if (e.target.closest("[data-msx]")) { const m = $(".ms", box); m.open = false; $("summary", m).focus(); } };
  draw();
  return () => ({ pref: p, areas: a.slice(0, 200) });
}
const checks = (v, signup) => `<label class="ck2"><input type="checkbox" name="notify"${v.notify ? " checked" : ""}><span>設定した担当エリアのデータが更新されたらメールを受け取る<small>現在、配信の準備中です。配信が始まったら、チェックを入れた方にお送りします。</small></span></label>
  <label class="ck2"><input type="checkbox" name="sponsor"${v.sponsor ? " checked" : ""}><span>このサービスのスポンサー「コカレロ」から新商品などの最新情報を受け取る${signup ? "<em>必須</em>" : ""}</span></label>`;
const PURPOSE = () => `<p class="fine">${CFG.operator ? `運営者：${esc(CFG.operator)}。` : ""}メールアドレスと、担当エリア・利用回数・ダウンロード回数は、ログイン、利用状況の把握、選んだお知らせの配信に使います。お知らせの停止と退会は、登録後に「設定」からいつでもできます。</p>`;

/* ---------- 入口の画面 ---------- */
function gateView(title, lead, body) {
  document.body.dataset.view = "gate"; document.title = `${title} | ToyoLog`;
  main.innerHTML = `<section class="gate"><div class="gbox"><h1>${title}</h1>${lead ? `<p class="glead">${lead}</p>` : ""}${body}</div></section>`;
  scrollTo(0, 0);
}
function signupView(mail = "") {
  gateView("新規登録", "会社のメールアドレスで登録すると、次回からは自動でログインします。", `<form novalidate>
    <label class="fld"><span>会社のメールアドレス</span><input type="email" name="email" autocomplete="username" inputmode="email" value="${esc(mail)}" placeholder="name@company.co.jp"></label>
    <label class="fld"><span>パスワード（英字と数字を混ぜて8文字以上）</span><input type="password" name="pass" autocomplete="new-password"></label>
    <label class="ck2"><input type="checkbox" data-eye><span>パスワードを表示する</span></label>${MSG}
    <button class="btn pri wide" type="submit">${CFG.mailer ? "認証番号を送る" : "確認メールを送る"}</button></form>${PURPOSE()}<p class="gsw">登録がお済みの方は<button type="button" class="lk" data-login>ログイン</button></p>`);
  eye(); $("[data-login]").onclick = () => loginView($("[name=email]").value);
  onSubmit($("form", main), async d => {
    const mail = d.get("email").trim().toLowerCase(), pass = d.get("pass");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) fail("メールアドレスの形式を確認してください。");
    if (!ALLOWED.includes(mail.split("@")[1]) && !await isAdminMail(mail)) fail("このメールアドレスでは登録できません。利用を許可された会社のメールアドレスを入力してください。");
    if (!goodPass(pass)) fail("パスワードは英字と数字を混ぜた8文字以上にしてください。");
    await FB.createUserWithEmailAndPassword(auth, mail, pass);
    let sent = true, why = ""; try { await sendMail(); } catch (x) { sent = false; why = x.say || ""; }
    verifyView(sent, why);
  });
}
function loginView(mail = "", lead = "") {
  gateView("ログイン", lead, `<form novalidate>
    <label class="fld"><span>メールアドレス</span><input type="email" name="email" autocomplete="username" inputmode="email" value="${esc(mail)}"></label>
    <label class="fld"><span>パスワード</span><input type="password" name="pass" autocomplete="current-password"></label>
    <label class="ck2"><input type="checkbox" data-eye><span>パスワードを表示する</span></label>${MSG}
    <button class="btn pri wide" type="submit">ログイン</button></form><p class="gsw"><button type="button" class="lk" data-reset>パスワードを忘れた方</button></p><p class="gsw">はじめての方は<button type="button" class="lk" data-signup>新規登録</button></p>`);
  eye(); $("[data-signup]").onclick = () => signupView($("[name=email]").value); $("[data-reset]").onclick = () => resetView($("[name=email]").value);
  onSubmit($("form", main), async d => { const m = d.get("email").trim(); if (!m || !d.get("pass")) fail("メールアドレスとパスワードを入力してください。"); await FB.signInWithEmailAndPassword(auth, m, d.get("pass")); await step(); });
}
function resetView(mail = "", lead = `登録したメールアドレスに、${CFG.mailer ? "認証番号" : "再設定用のリンク"}を送ります。`) {
  gateView("パスワードの再設定", lead, `<form novalidate><label class="fld"><span>メールアドレス</span><input type="email" name="email" autocomplete="username" inputmode="email" value="${esc(mail)}"></label>${MSG}<button class="btn pri wide" type="submit">${CFG.mailer ? "認証番号を送る" : "再設定のメールを送る"}</button></form><p class="gsw"><button type="button" class="lk" data-login>ログインに戻る</button></p>`);
  $("[data-login]").onclick = () => loginView($("[name=email]")?.value || mail);
  onSubmit($("form", main), async d => {
    const m = d.get("email").trim(); await resetMail(m); if (CFG.mailer) return resetCodeView(m);
    gateView("メールを送りました", `<b>${esc(m)}</b> が登録されていれば、再設定のメールが届きます。新しいパスワードを決めたら、ログインしてください。`, `<button type="button" class="btn pri wide" data-login>ログインへ</button>`);
    $("[data-login]").onclick = () => loginView(m);
  });
}
const eye = () => $("[data-eye]").onchange = e => $("[name=pass]").type = e.target.checked ? "text" : "password";
// メールのリンクから戻ってきたことを from で受け取り、別のブラウザで開いたときもログインへ案内する
const back = from => ({ url: `${location.origin}${location.pathname}?from=${from}` });
const FROM = { verify: "メールアドレスを確認しました。ログインすると、担当エリアの登録に進みます。", reset: "新しいパスワードでログインしてください。" };
const sendMail = () => CFG.mailer ? mailer({ do: "send", kind: "verify" }) : FB.sendEmailVerification(auth.currentUser, back("verify"));
const resetMail = m => CFG.mailer ? mailer({ do: "send", kind: "reset", email: m }) : FB.sendPasswordResetEmail(auth, m, back("reset"));
const CODE = `<label class="fld"><span>認証番号（6桁）</span><input type="text" name="code" class="code" autocomplete="one-time-code" inputmode="numeric" maxlength="12"></label>`;
const SPAM = '<p class="spam"><b>届かないときは、迷惑メールのフォルダを確認してください。</b>届くまで1分ほどかかることがあります。</p>';
const readCode = d => { const c = d.get("code").normalize("NFKC").replace(/\D/g, ""); if (c.length !== 6) fail("メールに届いた6桁の認証番号を入力してください。"); return c; };
function resend(run) {
  const msg = $(".msg", main);
  $("[data-again]").onclick = async e => { const b = e.target; b.disabled = true; msg.textContent = ""; try { await run(); msg.textContent = "新しい番号を送りました。前の番号は使えません。"; } catch (x) { msg.textContent = errText(x); } finally { setTimeout(() => b.disabled = false, 30000); } };
}
function codeView(sent, why) {
  gateView("認証番号を入力してください", `<b>${esc(auth.currentUser.email)}</b> に届いた6桁の番号を入力してください。番号は10分間有効です。`, `<form novalidate>${CODE}${MSG}<button class="btn pri wide" type="submit">登録を続ける</button></form>
    ${SPAM}<p class="gsw"><button type="button" class="lk" data-again>認証番号をもう一度送る</button></p><p class="gsw"><button type="button" class="lk" data-out>別のメールアドレスでやり直す</button></p>`);
  if (sent === false) $(".msg", main).textContent = why || "認証番号を送れませんでした。「認証番号をもう一度送る」を押してください。"; else $("[name=code]").focus();
  onSubmit($("form", main), async d => { await mailer({ do: "check", kind: "verify", code: readCode(d) }); await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); await step(); });
  resend(sendMail); $("[data-out]").onclick = async () => { await FB.signOut(auth); signupView(); };
}
// 設定画面から開いたときは、終わったあと設定に戻る
function resetCodeView(mail) {
  const inside = !!profile;
  gateView("新しいパスワードを決めてください", `<b>${esc(mail)}</b> ${inside ? "に届いた" : "が登録されていれば、6桁の番号が届きます。その"}番号と、新しいパスワードを入力してください。番号は10分間有効です。`, `<form novalidate><input type="email" name="email" autocomplete="username" value="${esc(mail)}" hidden>${CODE}
    <label class="fld"><span>新しいパスワード（英字と数字を混ぜて8文字以上）</span><input type="password" name="pass" autocomplete="new-password"></label>
    <label class="ck2"><input type="checkbox" data-eye><span>パスワードを表示する</span></label>${MSG}<button class="btn pri wide" type="submit">パスワードを変更</button></form>
    ${SPAM}<p class="gsw"><button type="button" class="lk" data-again>認証番号をもう一度送る</button></p><p class="gsw"><button type="button" class="lk" data-login>${inside ? "設定" : "ログイン"}に戻る</button></p>`);
  eye(); $("[name=code]").focus(); resend(() => resetMail(mail)); $("[data-login]").onclick = () => inside ? location.reload() : loginView(mail);
  onSubmit($("form", main), async d => {
    const code = readCode(d), pass = d.get("pass"); if (!goodPass(pass)) fail(MAIL_ERR.pass);
    await mailer({ do: "check", kind: "reset", email: mail, code, pass });
    await FB.signInWithEmailAndPassword(auth, mail, pass); if (inside) location.reload(); else await step();
  });
}
function verifyView(sent, why) {
  if (CFG.mailer) return codeView(sent, why);
  gateView("メールを確認してください", `<b>${esc(auth.currentUser.email)}</b> に確認メールを送りました。メール内のリンクを開くと、登録を続けられます。`, `<form>${MSG}<button class="btn pri wide" type="submit">リンクを開きました</button></form>
    <p class="spam"><b>届かないときは、迷惑メールのフォルダを確認してください。</b>自動送信のため、迷惑メールに入ることがあります。</p><p class="gsw"><button type="button" class="lk" data-again>確認メールをもう一度送る</button></p><p class="gsw"><button type="button" class="lk" data-out>別のメールアドレスでやり直す</button></p>`);
  const form = $("form", main), msg = $(".msg", form), live = () => form.isConnected;
  if (sent === false) msg.textContent = "確認メールを送れませんでした。「確認メールをもう一度送る」を押してください。";
  let busy = false;
  const check = async () => { if (busy || !live()) return false; busy = true; try { await auth.currentUser.reload(); if (auth.currentUser.emailVerified) { await auth.currentUser.getIdToken(true); if (live()) await step(); return true; } return false; } finally { busy = false; } };
  const tick = setInterval(() => { if (!live()) { clearInterval(tick); document.removeEventListener("visibilitychange", wake); } else if (!document.hidden) check().catch(() => {}); }, 6000);
  const wake = () => { if (!document.hidden) check().catch(() => {}); };
  document.addEventListener("visibilitychange", wake);
  onSubmit(form, async () => { if (!await check() && live()) fail("まだ確認できていません。メールのリンクを開いてから、もう一度押してください。"); });
  $("[data-again]").onclick = async e => { e.target.disabled = true; try { await sendMail(); msg.textContent = "もう一度送りました。"; } catch (x) { msg.textContent = errText(x); } finally { setTimeout(() => e.target.disabled = false, 30000); } };
  $("[data-out]").onclick = async () => { await FB.signOut(auth); signupView(); };
}
function setupView() {
  gateView("担当エリアを選んでください", "選んだエリアが、リストと地図を開いたときの最初の条件になります。あとから「設定」で変えられます。", `<form novalidate><div class="abox"></div><div class="cks">${checks({}, true)}</div>${MSG}<button class="btn pri wide" type="submit">登録を完了する</button></form>${PURPOSE()}`);
  const form = $("form", main), get = bindArea(form, "", []);
  onSubmit(form, async d => {
    if (!d.get("sponsor")) fail("登録を完了するには、「コカレロ」の最新情報の受け取りにチェックを入れてください。");
    const p = { email: auth.currentUser.email.toLowerCase(), ...get(), notify: !!d.get("notify"), sponsor: true, visits: 1, downloads: 0, blocked: false };
    await limit(FB.setDoc(me(), { ...p, createdAt: FB.serverTimestamp(), lastAt: FB.serverTimestamp() }), 20000);
    store.set(SEEN, Date.now()); done(p);
  });
}
// エリアが未設定の間は、更新メールの欄を選べないようにする
function bindArea(form, pref, areas) {
  const box = $(".abox", form), n = $("[name=notify]", form);
  box.addEventListener("area", e => { n.disabled = !e.detail; if (!e.detail) n.checked = false; });
  return areaPicker(box, pref, areas);
}
const stopView = (t, l) => { gateView(t, l, `<button type="button" class="btn wide" data-out>ログアウト</button>`); $("[data-out]").onclick = logout; };

const stopLoad = () => { gateView("読み込めませんでした", "通信状態を確認して、もう一度読み込んでください。", `<button type="button" class="btn pri wide" data-re>もう一度読み込む</button>`); $("[data-re]").onclick = () => location.reload(); };

/* ---------- メールのリンクの受け口 ---------- */
// Firebase のテンプレートの「アクション URL」をこのサイトにすると、?mode=…&oobCode=… の形で開かれる
async function fromMail(q) {
  const mode = q.get("mode"), code = q.get("oobCode");
  if (!["verifyEmail", "resetPassword"].includes(mode)) { location.replace(`https://${CFG.firebase.authDomain}/__/auth/action?${q}`); return; }
  history.replaceState(null, "", location.pathname + location.hash);
  if (mode === "resetPassword") {
    try { newPassView(await limit(FB.verifyPasswordResetCode(auth, code), 15000), code); }
    catch (e) { resetView("", e.code === "auth/network-request-failed" ? errText(e) : "このリンクは使用済みか、期限が切れています。もう一度メールを送ってください。"); }
    return;
  }
  let lead = FROM.verify;
  try { await limit(FB.applyActionCode(auth, code), 15000); }
  catch (e) { lead = e.code === "auth/network-request-failed" ? errText(e) : "このリンクは使用済みか、期限が切れています。ログインすると続きから進めます。"; }
  if (!auth.currentUser) return loginView("", lead);
  await auth.currentUser.reload().catch(() => {}); // 会社のメール検査がリンクを先に開いた場合も、確認済みなら先へ進む
  return step();
}
function newPassView(mail, code) {
  gateView("新しいパスワードを決めてください", `<b>${esc(mail)}</b> のパスワードを変更します。`, `<form novalidate><input type="email" name="email" autocomplete="username" value="${esc(mail)}" hidden>
    <label class="fld"><span>新しいパスワード（英字と数字を混ぜて8文字以上）</span><input type="password" name="pass" autocomplete="new-password"></label>
    <label class="ck2"><input type="checkbox" data-eye><span>パスワードを表示する</span></label>${MSG}<button class="btn pri wide" type="submit">パスワードを変更</button></form>`);
  eye();
  onSubmit($("form", main), async d => {
    const pass = d.get("pass"); if (!goodPass(pass)) fail("パスワードは英字と数字を混ぜた8文字以上にしてください。");
    await FB.confirmPasswordReset(auth, code, pass); await FB.signInWithEmailAndPassword(auth, mail, pass); await step();
  });
}

/* ---------- 進行 ---------- */
// ログイン状態に合わせて次の画面を出し、条件がそろえばサイト本体へ進む
async function step() {
  const u = auth.currentUser;
  const from = new URLSearchParams(location.search).get("from");
  if (from) history.replaceState(null, "", location.pathname + location.hash);
  if (!u) return FROM[from] ? loginView("", FROM[from]) : store.get(KNOWN) ? loginView() : signupView();
  if (!u.emailVerified) return verifyView();
  let p;
  // 別のタブで確認を済ませた直後は、手元の認証情報が「未確認」のままなので取り直す
  try { if (!(await u.getIdTokenResult()).claims.email_verified) await u.getIdToken(true); } catch { /* 通信の失敗は次の読み込みで扱う */ }
  try { const s = await limit(FB.getDoc(me()), 8000); p = s.exists() ? s.data() : null; }
  catch (e) {
    const c = store.get(KEY); // 通信が不安定でも、前回の設定で使えるようにする
    if (c?.uid === u.uid) p = c.p;
    else { gateView("読み込めませんでした", esc(errText(e)), `<button type="button" class="btn pri wide" data-re>もう一度読み込む</button>`); $("[data-re]").onclick = () => location.reload(); return; }
  }
  if (!p) return setupView();
  if (p.blocked) { store.del(KEY); return stopView("利用を停止しています", "このアカウントは管理者が利用を停止しています。お心当たりがない場合は、ToyoLogの担当者へご連絡ください。"); }
  done(p);
}
function remember(p) {
  profile = { email: p.email, pref: p.pref || "", areas: (p.areas || []).filter(c => areaMap[c]), notify: !!p.notify, sponsor: !!p.sponsor };
  store.set(KEY, { uid: auth.currentUser.uid, p: profile }); store.set(KNOWN, 1);
}
async function done(p) {
  remember(p); admin = await isAdminMail(auth.currentUser.email);
  if (Date.now() - (store.get(SEEN) || 0) > 30 * 60e3) count("visits"); // 30分以上あいたら1回と数える
  store.set(SEEN, Date.now()); $("#topSet").hidden = false; enter();
}
const count = k => { if (on && auth.currentUser) FB.updateDoc(me(), { [k]: FB.increment(1), lastAt: FB.serverTimestamp() }).catch(() => {}); };
async function logout() { await FB.signOut(auth); store.del(KEY); store.del(SEEN); location.hash = "#/"; location.reload(); }
const load = src => new Promise((ok, ng) => { const e = document.createElement("script"); e.src = src; e.onload = ok; e.onerror = ng; document.head.append(e); });
async function start(index) {
  if (!on) return;
  try { await load("vendor/firebase.js"); } catch { stopLoad(); return new Promise(() => {}); }
  idx = index; areaMap = Object.fromEntries(idx.areas.map(a => [a.c, a]));
  const app = FB.initializeApp(CFG.firebase);
  auth = FB.initializeAuth(app, { persistence: [FB.indexedDBLocalPersistence, FB.browserLocalPersistence] }); auth.languageCode = "ja"; db = FB.getFirestore(app);
  if (CFG.emulator) { FB.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true }); FB.connectFirestoreEmulator(db, "127.0.0.1", 8080); }
  return new Promise(r => { enter = r; const q = new URLSearchParams(location.search); auth.authStateReady().then(() => q.get("mode") && q.get("oobCode") ? fromMail(q) : step()); });
}

/* ---------- 設定 ---------- */
function settingsView(toast, saved) {
  main.className = "";
  main.innerHTML = `<section class="acct"><h1>設定</h1><form novalidate>
      <h2>担当エリア</h2><p>リストと地図を開いたときの最初の条件になります。未設定の場合は、東京都港区を表示します。</p><div class="abox"></div>
      <h2>お知らせメール</h2><div class="cks">${checks(profile)}</div>${MSG}<button class="btn pri" type="submit">変更を保存</button></form>
    ${admin ? `<section><h2>管理者</h2><p>登録した人と利用回数を確認できます。</p><a class="btn" href="#/users">利用者の一覧を開く</a></section>` : ""}
    <section><h2>アカウント</h2><p>${esc(profile.email)}</p><div class="acts2"><button type="button" class="btn" data-pass>パスワードを変更</button><button type="button" class="btn" data-out>ログアウト</button><button type="button" class="lk" data-quit>退会する</button></div>
      <form class="quit" novalidate hidden><p>登録情報をすべて削除します。削除すると元に戻せません。確認のため、パスワードを入力してください。</p><input type="hidden" autocomplete="username" value="${esc(profile.email)}"><label class="fld"><span>パスワード</span><input type="password" name="pass" autocomplete="current-password"></label>${MSG}<button class="btn" type="submit">登録情報を削除して退会</button></form></section></section>`;
  const form = $("form", main), get = bindArea(form, profile.pref, profile.areas), quit = $(".quit", main);
  onSubmit(form, async d => { const v = { ...get(), notify: !!d.get("notify"), sponsor: !!d.get("sponsor") }; await limit(FB.updateDoc(me(), v), 20000); remember({ ...profile, ...v }); saved(); toast("設定を保存しました"); });
  $("[data-out]").onclick = logout;
  $("[data-pass]").onclick = async e => { e.target.disabled = true; try { await resetMail(profile.email); if (CFG.mailer) return resetCodeView(profile.email); toast("パスワード変更用のリンクをメールで送りました"); } catch (x) { toast(errText(x)); e.target.disabled = false; } };
  $("[data-quit]").onclick = () => { quit.hidden = !quit.hidden; if (!quit.hidden) $("[name=pass]", quit).focus(); };
  onSubmit(quit, async d => { if (!d.get("pass")) fail("パスワードを入力してください。"); await FB.reauthenticateWithCredential(auth.currentUser, FB.EmailAuthProvider.credential(auth.currentUser.email, d.get("pass"))); await FB.deleteDoc(me()); await FB.deleteUser(auth.currentUser); store.del(KNOWN); await logout(); });
}

/* ---------- 利用者一覧（管理者だけ） ---------- */
const day = t => { const d = t?.toDate?.(); return d ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` : ""; };
async function usersView(toast) {
  main.className = "";
  if (!admin) { location.replace("#/settings"); return; }
  main.innerHTML = '<section class="acct wide"><h1>利用者の一覧</h1><p>読み込んでいます…</p></section>';
  const box = $(".acct", main); let list;
  try { list = (await limit(FB.getDocs(FB.collection(db, "users")), 20000)).docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { if (box.isConnected) box.innerHTML = `<h1>利用者の一覧</h1><p>${esc(errText(e))}</p>`; return; }
  if (!box.isConnected) return;
  list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  const draw = () => {
    box.innerHTML = `<div class="uh"><h1>利用者の一覧</h1><p>${num(list.length)}人</p><button type="button" class="btn pri" data-xl>Excelで書き出す</button></div>
      <div class="scr" tabindex="0" role="region" aria-label="利用者の一覧"><table class="src"><thead><tr><th>メールアドレス</th><th class="r">利用回数</th><th class="r">データの<br>ダウンロード回数</th><th>担当エリア</th><th>登録日</th><th>最終利用日</th><th>状態</th></tr></thead><tbody>${list.map(u => `<tr><td>${esc(u.email)}</td><td class="r n">${num(u.visits)}</td><td class="r n">${num(u.downloads)}</td><td class="ua">${esc(areaText(u.pref, u.areas))}</td><td class="n">${day(u.createdAt)}</td><td class="n">${day(u.lastAt)}</td><td>${u.id === auth.currentUser.uid ? "管理者" : `${u.blocked ? "停止中 " : ""}<button type="button" class="lk" data-id="${esc(u.id)}">${u.blocked ? "停止を解除" : "利用を停止"}</button>`}</td></tr>`).join("")}</tbody></table></div>
      <p class="fine">利用回数は、30分以上あけて開くたびに1回と数えます。ダウンロード回数は、リストをExcelやCSVで書き出した回数です。</p>`;
    $("[data-xl]", box).onclick = () => { const n = new Date(); Export.xlsx([{ h: "メールアドレス", w: 34, v: u => u.email }, { h: "利用回数", w: 10, v: u => u.visits || 0 }, { h: "データダウンロード回数", w: 22, v: u => u.downloads || 0 }, { h: "担当エリア", w: 40, v: u => areaText(u.pref, u.areas) }, { h: "更新通知メール", w: 16, v: u => u.notify ? "希望する" : "" }, { h: "コカレロの最新情報", w: 20, v: u => u.sponsor ? "受け取る" : "停止" }, { h: "登録日", w: 12, v: u => day(u.createdAt) }, { h: "最終利用日", w: 12, v: u => day(u.lastAt) }, { h: "状態", w: 10, v: u => u.blocked ? "停止中" : "" }], list, `ToyoLog_利用者一覧_${n.getFullYear()}${String(n.getMonth() + 1).padStart(2, "0")}${String(n.getDate()).padStart(2, "0")}`, "利用者一覧"); };
    $$("[data-id]", box).forEach(b => b.onclick = async () => { const u = list.find(x => x.id === b.dataset.id); if (!u.blocked && !confirm(`${u.email} の利用を停止しますか？`)) return; b.disabled = true; try { await FB.updateDoc(FB.doc(db, "users", u.id), { blocked: !u.blocked }); u.blocked = !u.blocked; draw(); toast(u.blocked ? "利用を停止しました" : "停止を解除しました"); } catch (x) { b.disabled = false; toast(errText(x)); } });
  };
  draw();
}
window.Account = { on, start, count, pages: { settings: ["設定", settingsView], users: ["利用者の一覧", usersView] }, get profile() { return profile; } };
})();

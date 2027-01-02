// ToyoLog の認証番号メール。toyolog.info@gmail.com の Google Apps Script に貼り付けて使う（手順は README）。
// 番号を送り、正しい番号が入力されたら Firebase Authentication の「確認済み」やパスワードを更新する。
const PROJECT = "toyolog-ad3f8";
const KEY = "AIzaSyDl6GmdlOR09b3CvTuCvpzgGQmy91PzU3w"; // site/account-config.js と同じ公開用の識別子
const API = "https://identitytoolkit.googleapis.com/v1/";
// 送信を許可する宛先。site/account.js の ALLOWED・ADMIN と同じ内容にする（tests/test_account.py で確認）。
const ALLOWED = ["kakuyasu.co.jp", "intrepid-spirits.com", "kpost.kokubu.co.jp"];
const ADMIN = "a99adaebec5617f343f035b7ea1205c4e5d14c5bb4d304598c4703978c5106c6";
const LIFE = 10 * 60e3, WAIT = 60e3, TRIES = 5, SENDS = 5, KEEP = 6 * 3600; // 番号の有効時間、再送の間隔、入力の上限、6時間あたりの送信の上限、記録を残す秒数

// 最初に1回、エディタから実行する。権限の許可と、Firebase に届くかどうかの確認を兼ねる。
function setup() {
  admin("accounts:lookup", { email: ["setup-check@intrepid-spirits.com"] });
  try { admin("accounts:update", { localId: "setup-check", emailVerified: true }); } // 実在しない番号なので、更新の権限があるかだけが分かる
  catch (x) { if (!/USER_NOT_FOUND/.test(x.message)) throw x; }
  console.log("準備ができました。今日送れるメールは、あと " + MailApp.getRemainingDailyQuota() + " 通です。");
}

function doPost(e) {
  let r;
  try { r = handle(JSON.parse(e.postData.contents)); }
  catch (x) { if (!x.code) console.error(x.stack || x); r = { error: x.code || "server" }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

function handle(q) {
  if (!["verify", "reset"].includes(q.kind) || !["send", "check"].includes(q.do)) stop("bad");
  const user = q.kind === "verify" ? signedIn(q.idToken) : null;
  const mail = (user ? user.email : String(q.email || "")).trim().toLowerCase();
  if (!allowed(mail)) stop("domain");
  if (user && user.emailVerified) return { ok: true, done: true };
  const key = q.kind + ":" + hash(mail);

  if (q.do === "send") {
    const code = issue(key);
    // 登録がないアドレスでも同じ返事をして、登録の有無を外から調べられないようにする
    if (user || find(mail)) deliver(mail, q.kind, code);
    return { ok: true };
  }
  if (q.kind === "reset" && !goodPass(q.pass)) stop("pass");
  spend(key, String(q.code || ""));
  const target = user || find(mail);
  if (!target) stop("code");
  const change = { localId: target.localId, emailVerified: true }; // 番号を受け取れた人なので、再設定でも確認済みにする
  if (q.kind === "reset") change.password = q.pass;
  admin("accounts:update", change);
  return { ok: true };
}

/* ---------- 認証番号 ---------- */
function locked(run) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) stop("busy");
  try { return run(CacheService.getScriptCache()); } finally { lock.releaseLock(); }
}
function issue(key) {
  if (MailApp.getRemainingDailyQuota() < 1) stop("quota");
  return locked(cache => {
    const now = Date.now(), sent = (JSON.parse(cache.get(key) || "{}").sent || []).filter(t => now - t < KEEP * 1000);
    if (sent.length && now - sent[sent.length - 1] < WAIT) stop("wait");
    if (sent.length >= SENDS) stop("many");
    const code = String(parseInt(Utilities.getUuid().slice(0, 8), 16) % 1000000).padStart(6, "0");
    cache.put(key, JSON.stringify({ code, at: now, tries: 0, sent: sent.concat(now) }), KEEP);
    return code;
  });
}
function spend(key, code) {
  const result = locked(cache => {
    const r = JSON.parse(cache.get(key) || "{}");
    if (!r.code || Date.now() - r.at > LIFE || r.tries >= TRIES) return "expired";
    const hit = r.code === code;
    if (hit) delete r.code; else r.tries++; // 正しい番号も1回しか使えない
    cache.put(key, JSON.stringify(r), KEEP);
    return hit ? "" : r.tries >= TRIES ? "expired" : "code";
  });
  if (result) stop(result);
}
function deliver(mail, kind, code) {
  const use = kind === "reset" ? "この番号を、ToyoLogのパスワード再設定の画面に入力してください。" : "この番号を、ToyoLogの登録画面に入力してください。";
  MailApp.sendEmail(mail, "【ToyoLog】認証番号のお知らせ",
    "ToyoLogをご利用いただきありがとうございます。\n\n認証番号：" + code + "\n\n" + use + "番号は10分間有効です。\nお心当たりがない場合は、このメールを破棄してください。\n\nToyoLog 運営\nイントレピッド・スピリッツ・ジャパン株式会社\n",
    { name: "ToyoLog" });
}

/* ---------- Firebase ---------- */
function signedIn(idToken) {
  const r = call(API + "accounts:lookup?key=" + KEY, { idToken: String(idToken || "") }, {});
  if (r.code !== 200 || !r.body.users) stop("login");
  return r.body.users[0];
}
const find = mail => { const u = (admin("accounts:lookup", { email: [mail] }).users || [])[0]; return u && !u.disabled ? u : null; };
function admin(method, body) {
  const r = call(API + "projects/" + PROJECT + "/" + method, body, { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "x-goog-user-project": PROJECT });
  if (r.code !== 200) throw new Error("Firebase の操作に失敗しました（" + r.code + "）: " + JSON.stringify(r.body.error || r.body).slice(0, 500));
  return r.body;
}
function call(url, body, headers) {
  const r = UrlFetchApp.fetch(url, { method: "post", contentType: "application/json", payload: JSON.stringify(body), headers, muteHttpExceptions: true });
  let out = {}; try { out = JSON.parse(r.getContentText()); } catch (x) { /* JSON 以外の返事は状態コードだけで判断する */ }
  return { code: r.getResponseCode(), body: out };
}

/* ---------- 確認 ---------- */
const stop = code => { throw Object.assign(new Error(code), { code }); };
const hash = s => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => (b & 255).toString(16).padStart(2, "0")).join("");
const allowed = m => /^[^\s@,;<>"]+@[^\s@,;<>"]+$/.test(m) && (ALLOWED.includes(m.split("@")[1]) || hash("toyolog:" + m) === ADMIN);
const goodPass = p => typeof p === "string" && p.length >= 8 && p.length <= 200 && /[A-Za-z]/.test(p) && /\d/.test(p);

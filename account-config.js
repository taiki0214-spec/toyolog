// 会員機能の設定。firebase に値を入れるとログインが有効になり、null の間はログインなしで公開される。
// firebase の値はブラウザに渡す公開用の識別子で、秘密の鍵ではない。データは firebase/firestore.rules で守る。
window.TOYOLOG_ACCOUNT = {
  firebase: {
    apiKey: "AIzaSyDl6GmdlOR09b3CvTuCvpzgGQmy91PzU3w",
    authDomain: "toyolog-ad3f8.firebaseapp.com",
    projectId: "toyolog-ad3f8",
    appId: "1:537109541844:web:43e42b170d07b841ab1c41",
  },
  // 認証番号メールの送信プログラム（mail/Code.gs）の URL。null の間は Firebase の確認メール（リンク）を使う。
  mailer: "https://script.google.com/macros/s/AKfycbznsDSG4r81vLWJK6udRWMrJoxoKIe4wnhh3fMiX-VRKmro2q1cU7ZxKZI2XK35Y5AtKQ/exec",
  operator: "イントレピッド・スピリッツ・ジャパン株式会社",
};

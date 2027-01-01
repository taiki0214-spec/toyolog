// 会員機能の設定。firebase に値を入れるとログインが有効になり、null の間はログインなしで公開される。
// firebase の値はブラウザに渡す公開用の識別子で、秘密の鍵ではない。データは firebase/firestore.rules で守る。
window.TOYOLOG_ACCOUNT = {
  firebase: null,
  operator: "",
};

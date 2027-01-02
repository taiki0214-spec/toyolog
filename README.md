# ToyoLog

酒販店の営業スタッフ向けに、自治体の食品営業許可オープンデータから飲食店のアタックリストを作るサイトです。

- サイト: https://toyolog.github.io/
- 更新: 毎週火曜の早朝に自動で収集し、差分があれば管理者へ GitHub の Issue で通知します（登録メールにも届きます）。

## 管理者の操作

| したいこと | 方法 |
|---|---|
| 今すぐデータを更新する | Actions →「データ更新と公開」→ Run workflow |
| 全国の補完データ（厚生労働省）を更新する | Actions →「データ更新と公開」→ Run workflow で「厚生労働省の全国データも取り直す」にチェック。月1回、上旬が目安 |
| Google マップで表示する | Settings → Secrets and variables → Actions → Variables に `GOOGLE_MAPS_API_KEY` を追加し、上の手順で公開し直す |
| 自治体を追加する | `collector/sources.json` に1行足す（下の表を参照） |
| 提案書を差し替える | `site/cocalero/202612_Cocalero_ON.pdf` とページ画像 `site/cocalero/proposal/` を入れ替え、目次は `site/cocalero.js` の `TOC` を直す |
| メニューPDF・商品一覧を直す | `site/cocalero/menu/`、`site/cocalero/products.json` を編集する |
| 更新の記録を見る | `UPDATES.md` またはサイトのダッシュボード |

Google マップのキーは [Google Cloud](https://console.cloud.google.com/google/maps-apis) で発行します。「Maps JavaScript API」だけを許可し、「ウェブサイトの制限」に `https://toyolog.github.io/*` を設定してください。キーがない間は国土地理院の地図で表示します。

## しくみ

```
collector/sources.json   データソースの一覧
collector/readers.py     取得と、自治体ごとに違う列名の読み替え（CSV / Excel / PDF）
collector/normalize.py   日付・電話・住所の表記統一、業態の推定
collector/collect.py     名寄せ、情報の補完、系列店の抽出、差分検出、JSON出力
collector/publish.py     gh-pages ブランチへの公開
site/cocalero.js         提案書・メニュー・備品協賛依頼のページ（素材は site/cocalero/）
site/                    画面（ビルド不要の HTML / CSS / JavaScript）
```

### sources.json の項目

| 項目 | 内容 |
|---|---|
| `area` | 市区町村コード5桁。都道府県のデータは2桁 |
| `type` | `ckan`（BODIKなどのカタログ）、`page`（ページ内のリンクを探す）、`url`（固定URL）、`shinjuku`（新宿区PDF）、`i2fas`（厚労省） |
| `match` / `exclude` | ファイル名で対象を選ぶ正規表現 |
| `closed` | 廃業一覧のファイル名。一致した店をリストから外す |
| `mode` | `full` は毎回全件が公開されるデータ。`append` は月別などのデータで、過去に取り込んだ分を残す |

### 情報の補い方

- **業態**: 公開データの業態欄を優先し、なければ店名、同じブランドの他店、同じ営業者の他店の順に推定します。推定には画面とファイルに「推定」と表示します。
- **電話・法人番号・座標**: 自治体のデータが空欄なら、厚労省データの同じ店から補います。
- **系列店**: 法人名と法人番号が同じ店舗をまとめます。
- **市外局番**: 省略されている場合、同じ市区町村で7割以上を占める局番を補います。

### 動作確認

```bash
pip install -r requirements.txt
python -m pytest -q tests
python collector/collect.py --out dist/data --only minato,nagoya --geocode 0
```

新宿区の PDF には `pdftotext`（poppler-utils）が必要です。

### 公開元への配慮

- アクセス間隔と取得先は各サイトの robots.txt に合わせています（`readers.py` の `DELAY`）。
- 厚生労働省のサイトは該当ページの自動巡回を断っているため、毎週の自動更新では取得しません。管理者が手動で実行したときだけ取り直します。
- 自治体を追加するときは、先に robots.txt と利用規約を確認してください。

## データの出典

各自治体と厚生労働省「食品衛生申請等システム」の公開データを加工して作成しています。出典ページとライセンスはサイトのダッシュボードに一覧があります。住所の座標は [Geolonia 住所データ](https://github.com/geolonia/japanese-addresses)（CC BY 4.0）と国土地理院の住所検索を利用しています。

## 会員機能（新規登録・設定・利用者一覧）

- 会員情報は Firebase（Authentication と Firestore）に保存します。`site/account-config.js` の `firebase` に値を入れると有効になり、`null` に戻すとログインなしの公開に戻ります。
- 権限は `firebase/firestore.rules` で決めています。変更したら Firebase コンソールの Firestore Database のルールに貼り付けて公開してください。
- 登録できる会社のドメインの一覧と管理者の照合値は、`site/account.js`・ルール・`mail/Code.gs` の3か所にあります。一部だけ変えると `tests/test_account.py` が失敗します。
- 管理者の照合値は `printf 'toyolog:%s' '小文字のメールアドレス' | sha256sum` で作ります。
- データのファイル自体は公開されています。ログインは画面の入口で止めるもので、情報を秘匿する仕組みではありません。
- 確認メールと再設定メールのリンクは、Firebase のテンプレートの「アクション URL」を `https://toyolog.github.io/` にするとサイトで直接受けます（`site/account.js` の `fromMail`）。
- 登録とパスワード再設定の認証番号は、`toyolog.info@gmail.com` の Google Apps Script から送ります（`mail/Code.gs`）。このアカウントには Firebase プロジェクトの編集者以上の権限が必要です。`mail/` の2ファイルを貼り付けて `setup` を実行し、ウェブアプリ（実行ユーザー: 自分、アクセス: 全員）としてデプロイした URL を `site/account-config.js` の `mailer` に入れます。`null` に戻すと Firebase の確認メール（リンク）に戻ります。送信は1日100通までです。
- コードを直したら、Apps Script の「デプロイを管理」で新しいバージョンにしてください。URL は変わりません。
- `site/vendor/firebase.js` は Firebase JS SDK 13.5.1 から使う関数だけをまとめたものです。

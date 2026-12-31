"""表記ゆれの吸収・日付変換・住所の市区町村判定・業態推定。"""
import datetime as dt
import gzip
import json
import os
import re
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))


def nfkc(s):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", str(s if s is not None else ""))).strip()


def clean(s):
    """表示用の文字列。伏せ字(※や*のみ)や「-」は空にする。"""
    s = nfkc(s)
    return "" if re.fullmatch(r"[※*＊\-－ー―・.\s0]*", s) else s


ERA = {"令和": 2018, "R": 2018, "平成": 1988, "H": 1988, "昭和": 1925, "S": 1925}


def parse_date(v):
    """令和8年2月25日 / R8/11/4 / R 8.11. 2 / 2023/6/27 / datetime → YYYY-MM-DD"""
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%Y-%m-%d") if v.year > 1925 else ""
    s = re.sub(r"\s+\d{1,2}:\d{2}.*$", "", nfkc(v)).replace(" ", "").replace("元年", "1年")
    m = re.match(r"(令和|平成|昭和|[RHS])\.?(\d{1,2})[年./-](\d{1,2})[月./-](\d{1,2})", s)
    if m:
        y, mo, d = ERA[m[1]] + int(m[2]), int(m[3]), int(m[4])
    else:
        m = re.match(r"(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})", s) or re.match(r"(\d{4})(\d{2})(\d{2})$", s)
        if not m:
            return ""
        y, mo, d = map(int, m.groups())
    try:
        return dt.date(y, mo, d).isoformat()
    except ValueError:
        return ""


def parse_tel(v):
    s = re.sub(r"[()]", "-", nfkc(v)).strip("- ")
    s = re.sub(r"[^\d-]", "", s)
    s = re.sub(r"-+", "-", s).strip("-")
    if re.fullmatch(r"0[5789]0\d{8}", s):
        s = f"{s[:3]}-{s[3:7]}-{s[7:]}"
    elif re.fullmatch(r"0[36]\d{8}", s):
        s = f"{s[:2]}-{s[2:6]}-{s[6:]}"
    return s if 6 <= len(s.replace("-", "")) <= 11 and s.replace("-", "").strip("0") else ""


KAN = {c: i for i, c in enumerate("〇一二三四五六七八九")}


def kan2num(s):
    if "十" in s:
        a, b = s.split("十", 1)
        return str((KAN.get(a, 1) if a else 1) * 10 + (KAN.get(b, 0) if b else 0))
    return "".join(str(KAN[c]) for c in s)


def addr_key(s):
    """住所照合用: 丁目番地をハイフン区切りの数字へ寄せる。"""
    s = nfkc(s).replace(" ", "")
    s = re.sub(r"([〇一二三四五六七八九十]+)(?=丁目|丁|番|号|条|線)", lambda m: kan2num(m[1]), s)
    s = s.replace("ケ", "ヶ").replace("大字", "").replace("字", "")
    s = re.sub(r"[‐－―−ー–](?=\d)", "-", s)
    s = re.sub(r"(\d)(丁目|丁|番地の|番地|番町|番|号|の)(?=\d)", r"\1-", s)
    return re.sub(r"(\d)(丁目|丁|番地|番|号)", r"\1", s)


def name_key(s):
    s = nfkc(s).lower()
    return re.sub(r"[\s・･.,、。'’`\"\-‐－―−~〜!！?？()（）\[\]「」『』&＆/]", "", s)


def corp_name(s):
    s = clean(s)
    s = re.sub(r"\(株\)|㈱", "株式会社", s)
    s = re.sub(r"\(有\)|㈲", "有限会社", s)
    s = re.sub(r"\(同\)", "合同会社", s)
    return re.sub(r"\s*((?:株式|有限|合同|合資|合名)会社)\s*", r"\1", s)


def is_corp(s):
    return bool(re.search(r"会社|法人|組合|協会|財団|連合会|公社|商工会|\bInc|Ltd|Co\.|LLC", s, re.I))


class Geo:
    """住所 → 市区町村コードと町丁目の代表座標。位置参照: Geolonia 住所データ(CC BY 4.0)"""

    def __init__(self):
        raw = json.load(gzip.open(os.path.join(HERE, "towns.json.gz"), "rt", encoding="utf-8"))
        self.name, self.town, self.by_pref, self.parent = {}, {}, {}, {}
        self.pref = {}
        for c, (p, n, t) in raw.items():
            self.pref[c[:2]] = p
            self.name[c] = n
            self.town[c] = {addr_key(k): v for k, v in t.items()}
            m = re.match(r"(.+?市)(.+区)$", n)
            if m:  # 政令市の行政区は市にまとめる
                self.parent[c] = m[1]
        self.city_code = {}
        for c, city in self.parent.items():
            k = (c[:2], city)
            # 札幌市中央区 01101 → 札幌市 01100。同一県に複数政令市があるため10刻みで丸める
            self.city_code[k] = min(self.city_code.get(k, "99999"), c)
        self.city_code = {k: v[:4] + "0" for k, v in self.city_code.items()}
        for (p, city), c in self.city_code.items():
            self.name[c] = city
        self.areas = {}
        for c, n in self.name.items():
            if c in self.parent:
                self.areas.setdefault(c[:2], []).append((n.replace("ケ", "ヶ"), c))
                self.areas[c[:2]].append((self.parent[c], self.city_code[(c[:2], self.parent[c])]))
            else:
                n2 = n.replace("ケ", "ヶ")
                self.areas.setdefault(c[:2], []).append((n2, c))
                if "郡" in n2:
                    self.areas[c[:2]].append((n2.split("郡", 1)[1], c))
        for p in self.areas:
            self.areas[p] = sorted(set(self.areas[p]), key=lambda x: -len(x[0]))
        self.pref_code = {v: k for k, v in self.pref.items()}

    def locate(self, addr, default=""):
        """(市区町村コード, 行政区つきコード, 残りの住所) を返す。"""
        k = nfkc(addr).replace(" ", "").replace("ケ", "ヶ")
        p = default[:2]
        m = re.match(r"(東京都|北海道|(?:京都|大阪)府|.{2,3}県)", k)
        if m and m[1] in self.pref_code:
            p, k = self.pref_code[m[1]], k[len(m[1]):]
        if not p:
            return "", "", k
        for n, c in self.areas.get(p, []):
            if k.startswith(n):
                area = self.city_code[(p, self.parent[c])] if c in self.parent else c
                return area, c, k[len(n):]
        if len(default) == 5:  # 「東灘区…」「中区…」のように市名が省略された住所
            base = self.name.get(default, "")
            for n, c in self.areas.get(p, []):
                if c in self.parent and self.parent[c] == base and k.startswith(n[len(base):]):
                    return default, c, k[len(n) - len(base):]
            return default, default, k
        return "", "", k

    def latlng(self, sub, rest):
        t = self.town.get(sub)
        if not t:
            return None
        k = addr_key(rest)
        for n in range(min(len(k), 18), 0, -1):
            if k[n - 1].isdigit() and k[n:n + 1].isdigit():
                continue
            if k[:n] in t:
                return t[k[:n]]
        m = re.match(r"\D+", k)  # 「浅草」のように丁目が無い住所は一丁目で代用
        return t.get(m[0].rstrip("-") + "1") if m else None

    def center(self, area):
        t = self.town.get(area) or {}
        for c, city in self.parent.items():
            if self.city_code[(c[:2], city)] == area:
                t = {**t, **{c + k: v for k, v in self.town[c].items()}}
        if not t:
            return None
        la = sorted(v[0] for v in t.values())
        ln = sorted(v[1] for v in t.values())
        return [la[len(la) // 2], ln[len(ln) // 2]]


# (業態名, 酒販との相性 A/B/C, 業態欄のパターン, 屋号のパターン)  上から順に判定する
GENRES = [
    ("移動・臨時", "C", r"自動車|移動|露店|仮設|臨時|キッチンカー|屋台|催事|車", r"クリスマスマーケット|催事場|キッチンカー|市内一円|県内一円|一円$"),
    ("給食・社食", "C", r"給食|社員食堂|社食|学校|病院|福祉|保育|老人|寮", r"給食|社員食堂|学校|保育園|幼稚園|こども園|病院|老人ホーム|小学校|中学校|特別養護|デイサービス|介護|食堂.*工場|学園|大学"),
    ("コンビニ・物販", "C", r"コンビニ|スーパー|百貨店|惣菜|そうざい|物販|ドラッグ|小売|自動販売機", r"セブン.?イレブン|ローソン|ファミリーマート|ミニストップ|デイリーヤマザキ|セイコーマート|スーパー(?!ドライ)|イオン|マックスバリュ|業務スーパー|まいばすけっと|ライフ.*店$|ドラッグ|薬局|ウエルシア|コスモス薬品|西友|生協"),
    ("弁当・テイクアウト", "C", r"弁当|仕出|テイクアウト|持ち帰り|持帰|デリバリー|宅配", r"弁当|べんとう|ほっともっと|オリジン|ピザーラ|ドミノ.?ピザ|ピザハット|銀のさら|仕出|キッチンオリジン|デリバリー|唐揚げ専門"),
    ("ファストフード・チェーン食堂", "C", r"ファースト?フード|ファストフード|牛丼|ハンバーガー", r"マクドナルド|モスバーガー|ケンタッキー|バーガーキング|ロッテリア|ゼッテリア|サブウェイ|すき家|吉野家|松屋|なか卯|ミスタードーナツ|フレッシュネスバーガー|丸亀製麺|はなまるうどん|ガスト|サイゼリヤ|ジョイフル|デニーズ|ココス|バーミヤン|ジョナサン|ロイヤルホスト|餃子の王将|CoCo壱番屋|大戸屋|やよい軒|リンガーハット|てんや|バーガー"),
    ("居酒屋", "A", r"居酒屋|酒場|立ち?飲|炉端|酒処", r"居酒屋|酒場|酒蔵|立ち?呑|立ち?飲|大衆|炉ばた|炉端|ろばた|酒処|酒肴|呑|のみ処|飲み処|小料理|おでん|鳥貴族|磯丸|魚民|白木屋|笑笑|ワタミ|和民|塚田農場|はなの舞|さかなや道場|一杯|酔|肴|晩酌|地酒|日本酒|SAKE"),
    ("焼鳥・串焼き", "A", r"焼き?鳥|やきとり|串", r"焼き?鳥|やきとり|ヤキトリ|炭火?焼|串|焼きとん|やきとん|もつ焼|もつやき|鳥料理|yakitori"),
    ("スナック・ラウンジ", "A", r"スナック|ラウンジ|クラブ|キャバ|接待|ナイト|社交", r"スナック|ラウンジ|キャバ|クラブ|CLUB|\bLOUNGE\b|ガールズ|コンカフェ|ホスト|snack|ニュー.*倶楽部|倶楽部"),
    ("バー・バル", "A", r"バー(?!ガー|ベキュー)|バル|酒類|ビアホール|ビヤホール|ダイニングバー|パブ|\bBAR\b", r"(?<![ァ-ヶー])バー(?![ァ-ヶー])|(?:ダイニング|ワイン|ショット|カクテル|ミュージック|ダーツ|スポーツ|シーシャ|カフェ)バー|\bBARS?\b|\bBAR|バル(?![ァ-ヶー])|ワイン|WINE|ビストロバル|ビアホール|ビヤホール|\bBEER|ビール|パブ|\bPUB\b|SHOT|酒BAR|ウイスキー|カクテル|ダーツ"),
    ("焼肉・ホルモン", "A", r"焼き?肉|ホルモン|ジンギスカン|韓国", r"焼き?肉|ホルモン|ジンギスカン|牛角|韓国|サムギョプサル|チヂミ|カルビ|炙り?肉|肉バル|和牛|焼肉|しゃぶ|すき焼"),
    ("寿司・海鮮", "A", r"寿司|鮨|すし|海鮮|魚", r"寿司|鮨|すし|寿し|海鮮|魚(?!沼)|うなぎ|鰻|ふぐ|かに|牡蠣|オイスター|まぐろ|鮪|天ぷら|天婦羅|てんぷら"),
    ("中華", "B", r"中華|中国|餃子|台湾", r"中華|中国|飯店|餃子|ギョーザ|四川|台湾|広東|上海|北京|点心|小籠包|酒家|麻辣|菜館|楼$"),
    ("ラーメン", "C", r"ラーメン|らーめん|中華そば|つけ麺", r"町田商店|来来亭|天下一品|一蘭|一風堂|日高屋|幸楽苑|博多ラーメン|豚骨|とんこつ|ラーメン|らーめん|らぁ?めん|拉麺|中華そば|つけ麺|麺屋|麺処|家系|まぜそば|油そば|担々麺|らぁ麺|ramen"),
    ("そば・うどん", "B", r"そば|うどん|めん類|麺", r"そば|蕎麦|うどん|饂飩|きしめん|製麺"),
    ("お好み焼き・鉄板", "A", r"お好み|鉄板|たこ焼|もんじゃ", r"お好み|鉄板|たこ焼|もんじゃ|ステーキ"),
    ("エスニック・アジア", "B", r"タイ料理|インド|ベトナム|エスニック|アジア|ネパール|カレー|アジアン", r"タイ料理|インド|ベトナム|ネパール|カレー|咖喱|\bCURRY|アジア|フォー|ハラル|ケバブ|スパイス|メキシ|タコス"),
    ("洋食・イタリアン・フレンチ", "A", r"洋食|イタリア|フレンチ|フランス|西洋|レストラン|スペイン|ビストロ|トラットリア|ステーキ|ダイニング", r"イタリア|ビストロ|トラットリア|リストランテ|オステリア|フレンチ|ブラッスリー|レストラン|restaurant|ristorante|trattoria|bistro|osteria|ダイニング|DINING|グリル|洋食|ピッツ|ピザ|PIZZA|cucina|パスタ|スペイン|キッチン|KITCHEN|GRILL"),
    ("和食・割烹", "A", r"和食|割烹|料亭|懐石|日本料理|小料理|料理店|定食", r"割烹|懐石|会席|料亭|日本料理|和食|旬|料理|鍋|とんかつ|かつ|豆腐|御料理|ごはん|めし|飯|定食"),
    ("カラオケ・娯楽", "B", r"カラオケ|娯楽|遊技|ゲーム|漫画|ゴルフ|ボウリング|映画", r"カラオケ|ビッグエコー|まねきねこ|ジャンカラ|快活|ゴルフ|ボウリング|シネマ|パチンコ|ネットカフェ|スパ|温泉"),
    ("ホテル・宿泊", "B", r"ホテル|旅館|宿泊|民宿|ペンション", r"ホテル|HOTEL|旅館|民宿|ペンション|\bINN\b|迎賓館|結婚式|ウェディング|宴会"),
    ("カフェ・喫茶", "C", r"カフェ|喫茶|コーヒー|珈琲|軽食|甘味|ベーカリー|パン|ケーキ|菓子", r"カフェ|キャフェ|CAFE|café|コーヒー|珈琲|COFFEE|喫茶|茶房|茶屋|茶寮|スターバックス|ドトール|コメダ|タリーズ|ベーカリー|パン工房|クレープ|スイーツ|アイス|ジェラート|タピオカ|パティスリー|甘味|TEA"),
    ("食堂", "B", r"食堂|ファミリーレストラン", r"食堂|ファミリーレストラン"),
]
FIT = {g[0]: g[1] for g in GENRES}
FIT["その他飲食店"] = "B"
_G = [(g, re.compile(a, re.I), re.compile(b, re.I)) for g, _, a, b in GENRES]
# GENRES で決まらない屋号だけに使う、ゆるめの手がかり。上から順に見る
_WEAK = [(g, re.compile(p, re.I)) for g, p in [
    ("給食・社食", r"社会福祉法人|事業所$|社員"),
    ("コンビニ・物販", r"精肉|肉店$|惣菜|酒販|酒造|コープ|売店|ストアー?$|直売所|酒店|マルナカ|ミート$|パントリー|生活協同|鮮魚|青果"),
    ("ファストフード・チェーン食堂", r"burger|びっくりドンキー|夢庵|chicken|チキン"),
    ("スナック・ラウンジ", r"ナイト|\bnight\b|member"),
    ("居酒屋", r"酒|つまみ|アテ"),
    ("バー・バル", r"(?<![リロオイ])バー$|whisky|\bgin\b|brew"),
    ("洋食・イタリアン・フレンチ", r"pizz|pasta|\bdiner|肉料理|チーズ(?!菓子|ケーキ)"),
    ("カフェ・喫茶", r"パーラー|チーズケーキ|sweets|bakery|\bcaf|茶|パン$|あんみつ|\btea\b"),
    ("カラオケ・娯楽", r"麻雀|雀荘|\bゲーム"),
    ("焼肉・ホルモン", r"肉|bbq|バーベキュー|牛"),
    ("ラーメン", r"麺"),
    ("焼鳥・串焼き", r"鳥|鶏|(?<!ほ)とり(?!っぷ)"),
    ("和食・割烹", r"食事処|味処|お?食処|膳|庵|和彩|和楽|和風|和の|和処|かっぽう"),
    ("食堂", r"ドライブイン|台所|ごちそう"),
]]
# 「一般食堂・レストラン等」のような包括区分は業態を特定できないので屋号からの推定に回す
VAGUE = re.compile(r"^(飲食店.*|一般.*|食堂|レストラン|その他.*|飲食業|料理店|軽飲食.*|客席.*|.*一般食堂.*|.*一般飲食.*|.*客席を設け.*|.*レストラン等.*|.*その他.*|旅館の経営を兼ねる.*)$")


EVENT = re.compile(r"クリスマスマーケット|christmas market|催事|フェスティバル|フェス\b|祭り?$|まつり|イベント|マルシェ|期間限定|臨時売店|仮設", re.I)


def brand_key(name):
    """「北前そば高田屋 新橋店」→「北前そば高田屋」。チェーンの業態をまとめて推定するためのキー"""
    n = nfkc(name)
    n = re.sub(r"\s*\S*店$", "", n) if re.search(r"\s\S*店$", n) else n
    k = name_key(re.split(r"\s", n)[0]) if len(re.split(r"\s", n)[0]) >= 3 else name_key(n)
    return k if len(k) >= 3 else ""


def genre(name, gyotai, biz, addr=""):
    """(業態, 根拠)。根拠 1=自治体データの業態欄 0=屋号などからの推定 -1=判定できず"""
    g = nfkc(gyotai)
    inner = re.search(r"\((.+)\)", nfkc(biz))
    hint = g or (inner[1] if inner else "")
    n = nfkc(name)
    if re.search(r"一円|移動|自動車", nfkc(addr)) or re.search(r"移動|自動車|臨時|仮設|露店|キッチンカー", hint):
        return "移動・臨時", 1
    if EVENT.search(n):
        return "移動・臨時", 0
    vague = not hint or VAGUE.match(hint)
    if not vague:
        for lab, a, _ in _G:
            if a.search(hint):
                return lab, 1
    for lab, _, b in _G:
        if b.search(n):
            return lab, 0
    for lab, p in _WEAK:
        if p.search(n):
            return lab, 0
    if hint:
        for lab, a, _ in _G:
            if a.search(hint) and lab in ("食堂", "カフェ・喫茶", "ホテル・宿泊"):
                return lab, 1
    return "その他飲食店", -1


RESTAURANT = re.compile(r"^飲食|飲食店|喫茶店|^喫茶|食堂|レストラン")
NOT_REST = re.compile(r"自動販売機|製造|販売業|処理業|集団給食")


def is_restaurant(biz, name):
    b = nfkc(biz)
    if b:
        return bool(RESTAURANT.search(b)) and not re.search(r"自動販売機|集団給食", b)
    lab, how = genre(name, "", "")  # 業種欄が無いデータは屋号から推定
    return how == 0 and lab not in ("コンビニ・物販", "給食・社食")

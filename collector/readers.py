"""公開元ごとの取得処理と、バラバラな列名を共通項目へ読み替える処理。"""
import csv
import html
import io
import re
import subprocess
import tempfile
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

import openpyxl
import requests

from normalize import clean, nfkc, parse_date

S = requests.Session()
S.headers["User-Agent"] = "Mozilla/5.0 (compatible; ToyoLogBot/1.0)"


# 公開元の robots.txt にある間隔(秒)。書かれていないサイトも1秒空ける
DELAY = {"data.bodik.jp": 2, "opendata.city.minato.tokyo.jp": 10, "ckan.pf-sapporo.jp": 10, "catalog.opendata.pref.kanagawa.jp": 10}
_next, _lock = {}, threading.Lock()


def wait_turn(url):
    """同じサイトへのアクセス間隔を守る。"""
    host = urllib.parse.urlsplit(url).netloc
    with _lock:
        at = max(time.time(), _next.get(host, 0))
        _next[host] = at + DELAY.get(host, 1)
    time.sleep(max(0, at - time.time()))


def get(url, tries=3):
    for i in range(tries):
        wait_turn(url)
        try:
            r = S.get(url, timeout=(15, 90))
            if r.status_code < 500 and r.status_code != 429:
                r.raise_for_status()
                return r.content
            err = RuntimeError(f"HTTP {r.status_code} {url}")
        except requests.HTTPError:
            raise
        except requests.RequestException as e:
            err = e
        time.sleep(3 * (i + 1))
    raise err


# 共通項目 ← 列名(記号・空白を除いたもの)。上にあるパターンを優先
COLS = {
    "name": [r"^(営業)?施設名称$", r"^営業所の?名称(\(屋号・商号\)1?)?$", r"^営業施設名称、屋号又は商号$", r"^施設の?名称$", r"^(営業所|施設|営業施設)?屋号(名称)?$", r"^営業所名$", r"^店舗名"],
    "name2": [r"^営業所名称\(屋号・商号\)2$"],
    "addr": [r"^所在地連結表記$", r"^(営業)?施設の?(所在地|住所)$", r"^営業所の?(所在地|住所)1?$", r"^所在地$"],
    "a1": [r"^施設所在地都道府県$"], "a2": [r"^施設所在地市区町村$"], "a3": [r"^施設所在地町字$"], "a4": [r"^施設所在地番地以下$"],
    "bldg": [r"^(営業)?施設方書$", r"^営業所の?(所在地)?方書$", r"^営業所所在地(2|ビル名)$", r"^施設建物名$", r"^施設所在地ビル名$"],
    "tel": [r"^(営業)?施設の?(電話番号|電話|連絡先)$", r"^営業所の?(電話番号|電話|TEL1?)(\(所在地\))?$", r"^所在地電話番号$"],
    "corp": [r"^法人名$", r"^申請者法人名称$", r"^営業者(氏)?名(\(法人のみ\))?$", r"^申請者(の)?(氏)?名(\(法人のみ\))?$"],
    "person": [r"^申請者\(個人\)$", r"^申請者氏名$"],
    "rep": [r"^申請者代表者(氏)?名$", r"^代表者(氏)?名(\(法人のみ\))?$"],
    "corp_addr": [r"^営業者(の)?住所1?(\(法人のみ\))?$", r"^申請者(の)?住所1?(\(法人のみ\))?$", r"^法人住所$"],
    "hojin": [r"^法人番号$"],
    "biz": [r"^営業の種類$", r"^業種(名|情報公開名称)?$", r"^許可業種", r"^営業種目$", r"^種目$"],
    "gyotai": [r"^業態$", r"^詳細業種$", r"^種目$"],
    "lic": [r"^(営業)?許可の?番号$", r"^営業許可の番号$", r"^指令番号\(許可番号\)$"],
    "first": [r"^初回?許可(年月)?日$", r"^初許可日$", r"^初年度許可・交付日$", r"^初施行日$"],
    "date": [r"^(営業)?許可(年月)?日$", r"^許可決定日$", r"^許可・交付日$", r"^決裁日$"],
    "start": [r"^許可(期間)?開始(年月)?日?$", r"^有効期間開始日$", r"^期限開始日$", r"^許可の有効期限・開始日$", r"^有効期間始期$"],
    "exp": [r"^許可(期間)?(満了|終了)(年月)?日?$", r"^有効期間終了日$", r"^期限満了日$", r"^許可の有効期限・満了日$", r"^許可終了日$", r"^終了年月日$", r"^有効期間終期$", r"^有効期限$"],
    "kind": [r"^申請区分$", r"^処理区分$"],
    "closed": [r"^廃業(年月)?日$", r"^廃止(年月)?日$"],
    "lat": [r"^緯度$"], "lng": [r"^経度$"], "note": [r"^備考$"],
}
COLS = {k: [re.compile(p) for p in v] for k, v in COLS.items()}


def head_key(h):
    h = re.sub(r"[\s_\"]", "", nfkc(h))
    return re.sub(r"^(施設|営業所|申請者)_", r"\1", h)


def map_header(row):
    keys = [head_key(c) for c in row]
    m = {}
    for f, pats in COLS.items():
        for p in pats:
            i = next((i for i, k in enumerate(keys) if k and p.match(k)), None)
            if i is not None:
                m[f] = i
                break
    return m


def rows_to_records(rows):
    """先頭15行から見出し行を探し、以降を辞書にする。"""
    rows = iter(rows)
    m = {}
    for _, r in zip(range(15), rows):
        m = map_header(r)
        if "name" in m and ("addr" in m or "a4" in m):
            break
    else:
        return []
    if "name" not in m:
        return []
    if m.get("gyotai") == m.get("biz"):
        m.pop("gyotai", None)
    out = []
    for r in rows:
        d = {f: r[i] for f, i in m.items() if i < len(r) and r[i] not in (None, "")}
        d["name"] = clean(" ".join(str(d.get(k, "")) for k in ("name", "name2")))
        if not d["name"]:
            continue
        a = clean(d.get("addr", "")) or "".join(clean(d.get(k, "")) for k in ("a1", "a2", "a3", "a4"))
        b = clean(d.get("bldg", ""))
        d["addr"] = a + (" " + b if b and b.replace(" ", "") not in a.replace(" ", "") else "")
        for k in ("first", "date", "start", "exp", "closed"):
            d[k] = parse_date(d.get(k, ""))
        if not clean(d.get("corp", "")):
            d["corp"] = d.get("person", "")
            if not clean(d["corp"]) and re.search(r"会社|法人", str(d.get("note", ""))) and len(str(d["note"])) < 40:
                d["corp"] = d["note"]
        out.append(d)
    return out


def decode(b):
    if b[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return b.decode("utf-16")
    for e in ("utf-8-sig", "cp932"):
        try:
            return b.decode(e)
        except UnicodeDecodeError:
            pass
    return b.decode("cp932", "replace")


def parse_table(b):
    if b[:2] == b"PK":
        wb = openpyxl.load_workbook(io.BytesIO(b), read_only=True, data_only=True)
        out = []
        for ws in wb.worksheets:
            ws.reset_dimensions()
            out += rows_to_records(ws.iter_rows(values_only=True))
        return out
    t = decode(b)
    if t.lstrip()[:1] == "<":
        raise ValueError("表ではなくHTMLが返されました")
    head = "\n".join(t.splitlines()[:5])
    sep = "\t" if head.count("\t") > head.count(",") else ","
    return rows_to_records(csv.reader(io.StringIO(t, newline=""), delimiter=sep))


def links_ckan(src):
    host = src.get("host", "data.bodik.jp")
    import json
    p = json.loads(get(f"https://{host}/api/3/action/package_show?id={src['dataset']}"))["result"]
    out = []
    for r in p["resources"]:
        if (r.get("format") or "").lower() in ("csv", "xlsx") or r["url"].lower().endswith((".csv", ".xlsx")):
            out.append((f"{nfkc(r['name'])} {r['url'].rsplit('.', 1)[-1].lower()}", r["url"], (r.get("last_modified") or r.get("created") or "")[:10]))
    return out


def links_page(src, ext=r"\.(csv|xlsx)$"):
    wait_turn(src["page"])
    r = S.get(src["page"], timeout=60)
    r.raise_for_status()
    t = r.content.decode(r.apparent_encoding or "utf-8", "replace")
    out, seen = [], set()
    for h, x in re.findall(r'<a[^>]*?href="([^"]+)"[^>]*>(.*?)</a>', t, re.S):
        u = urllib.parse.urljoin(r.url, html.unescape(h))
        if re.search(ext, u.split("?")[0], re.I) and u not in seen:
            seen.add(u)
            out.append((nfkc(re.sub("<[^>]+>", "", x)), u, ""))
    return out


def pick(links, inc=None, exc=None):
    return [l for l in links if (not inc or re.search(nfkc(inc) if "\\" not in inc else inc, l[0])) and not (exc and re.search(exc, l[0]))]


def read_shinjuku(pdf):
    """新宿区PDF: 1施設4行。単語の座標で列を切り分ける。"""
    with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
        f.write(pdf)
        f.flush()
        x = subprocess.run(["pdftotext", "-bbox", f.name, "-"], capture_output=True, timeout=300).stdout.decode("utf-8", "replace")
    out = []
    for page in x.split("<page ")[1:]:
        ws = [(float(b), float(a), html.unescape(w)) for a, b, w in re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>(.*?)</word>', page)]
        heads = sorted(y for y, x0, w in ws if x0 < 60 and re.fullmatch(r"\d{10}", w))
        for i, y in enumerate(heads):
            end = heads[i + 1] - 3 if i + 1 < len(heads) else y + 42
            cell = {}
            for wy, wx, w in sorted(ws, key=lambda t: (round(t[0]), t[1])):
                if y - 3 <= wy < end:
                    line = min(3, round((wy - y) / 11))
                    col = 0 if wx < 95 else 1 if wx < 230 else 2 if wx < 325 else 3 if wx < 480 else 4
                    if line == 2 and wx < 480:  # 所在地は列をまたいで続く
                        col = 1
                    if line == 0 and 95 <= wx:  # 長い屋号に続く肩書は除く
                        if wx >= 230:
                            continue
                    if line == 3 and 95 <= wx < 150:
                        col = 0
                    cell[(line, col)] = (cell.get((line, col), "") + " " + w).strip()
            m = re.match(r"(\S+?)\s*[～~〜]\s*(\S+)", cell.get((3, 3), ""))
            out.append({"name": clean(cell.get((0, 1), "")), "corp": cell.get((1, 1), ""), "rep": cell.get((1, 2), ""), "corp_addr": cell.get((1, 3), ""),
                        "addr": clean(cell.get((2, 1), "")), "tel": cell.get((2, 4), ""), "lic": cell.get((3, 0), ""), "kind": cell.get((3, 1), ""),
                        "biz": cell.get((3, 2), ""), "date": parse_date(m[1]) if m else "", "exp": parse_date(m[2]) if m else ""})
    return [r for r in out if r["name"]]


def fetch(src, known=()):
    """→ (records, closed_records, 取得ファイル一覧, 時点ラベル)。knownは取込済みPDFのURL(再取得を省く)。"""
    if src["type"] == "url":
        links = [(src["name"], src["url"], "")]
    elif src["type"] == "ckan":
        links = links_ckan(src)
    elif src["type"] == "shinjuku":
        links = pick(links_page(src, r"\.pdf$"), r"食品衛生許可施設一覧")
        links = [l for l in links if l[1] not in known]
    else:
        links = links_page(src)
    use = links if src["type"] == "shinjuku" else pick(links, src.get("match"), src.get("exclude"))
    closed_l = pick(links, src["closed"]) if src.get("closed") else []
    if not use and src["type"] != "shinjuku":
        raise ValueError("対象ファイルが見つかりません(ページ構成が変わった可能性)")
    if src["type"] == "ckan" and src["mode"] == "append":  # 月別ファイルは、更新日が変わったものだけ取り直す
        use = [l for l in use if not l[2] or f"{l[1]}|{l[2]}" not in known]
        if not use and not closed_l:
            return [], [], [], []
    parse = read_shinjuku if src["type"] == "shinjuku" else parse_table
    recs, closed, errs, missing, got = [], [], [], 0, []

    def one(l):
        try:
            return parse(get(l[1]))
        except Exception as e:  # noqa: BLE001 1ファイルの不調で自治体全体を落とさない
            return e
    with ThreadPoolExecutor(3) as ex:
        for l, r in zip(use, ex.map(one, use)):
            if isinstance(r, requests.HTTPError) and len(use) > 1 and "404" in str(r):
                got.append(l)
                missing += 1  # 公開元が古いファイルだけ消した状態。残りのファイルで続ける
            elif isinstance(r, Exception):
                errs.append(f"{l[0][:40]}: {r}")
            else:
                got.append(l)
                recs += r
        for l, r in zip(closed_l, ex.map(one, closed_l)):
            closed += [] if isinstance(r, Exception) else r
    if use and len(errs) + missing == len(use):
        raise ValueError(errs[0] if errs else "公開ファイルがすべて404になっています")
    return recs, closed, [l[1] if src["type"] == "shinjuku" else f"{l[1]}|{l[2]}" for l in got], errs


def fetch_i2fas(src):
    t = get(src["page"]).decode("utf-8", "replace")
    codes = re.findall(r'name="_i_n(\d{5})_str" value="([^"]*)"', t)
    asof = re.search(r"(\d{4})年(\d{1,2})月末現在", t)
    if len(codes) < 100 or not asof:
        raise ValueError("自治体一覧を読み取れません")

    def one(c):
        b = get(f"https://i2fas.mhlw.go.jp/faspub/page/opendatadownload.jsp?param={c[0]}_food_business_all.csv")
        return parse_table(b)
    out, errs = [], []
    with ThreadPoolExecutor(3) as ex:
        futs = [(c, ex.submit(one, c)) for c in codes]
        for c, f in futs:
            try:
                out.append((c[0], f.result()))
            except Exception as e:  # noqa: BLE001
                errs.append(f"{c[1]}: {e}")
    return out, f"{asof[1]}-{int(asof[2]):02d}", errs

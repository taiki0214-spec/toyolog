"""ToyoLog 収集バッチ: 取得 → 正規化 → 名寄せ・補完 → 系列店抽出 → 差分検出 → サイト用JSON出力

python collect.py --out ../dist/data --prev <前回のdata> [--only minato,nagoya] [--geocode 1500]
"""
import argparse
import calendar
import collections
import datetime as dt
import glob
import hashlib
import json
import os
import re
import time
import warnings
from concurrent.futures import ThreadPoolExecutor

import readers
from normalize import (FIT, Geo, addr_key, brand_key, clean, corp_name, genre, is_corp,
                       is_restaurant, name_key, nfkc, parse_tel)

warnings.filterwarnings("ignore", module="openpyxl")
HERE = os.path.dirname(os.path.abspath(__file__))
JST = dt.timezone(dt.timedelta(hours=9))
NOW = dt.datetime.now(JST)
SKIP = "手動取得のみ"
HIDDEN = ("移動・臨時", "給食・社食", "コンビニ・物販")
TODAY = NOW.date().isoformat()

# サイトへ渡す1行の並び。site/app.js の F と対応
FIELDS = ["id", "n", "g", "gb", "y", "b", "a", "w", "t", "c", "hn", "ca", "rp", "d", "f", "e", "k", "la", "ln", "gl", "s", "sk", "sn"]


def to_record(r, src, geo):
    """公開元の1行 → 共通レコード。営業先にならない行は None"""
    name = clean(r["name"])
    if not name or "※" in name or not is_restaurant(r.get("biz", ""), name):
        return None
    area, sub, rest = geo.locate(r["addr"], src["area"])
    if not area:
        return None
    corp = corp_name(r.get("corp", ""))
    corp = "" if "※" in corp or "***" in corp else corp
    date = next((r.get(k) for k in ("date", "start", "first") if r.get(k)), "")
    first = r.get("first", "")
    if date > TODAY:  # 許可日が未来の行(入力誤り・開始日のみ)は初回許可日に寄せる
        date = first if first and first <= TODAY else ""
    if first and date and first > date:
        first = date
    k = nfkc(r.get("kind", "")) or src.get("kind", "")
    kind = "新規" if "新規" in k else "更新" if re.search("更新|継続", k) else ""
    if first and date:
        kind = "新規" if first == date and kind != "更新" else "更新" if first[:7] < date[:7] else kind
    if kind == "新規" and not first:
        first = date
    try:
        la, ln = round(float(r.get("lat", "")), 6), round(float(r.get("lng", "")), 6)
        if not (20 < la < 46 and 122 < ln < 154):
            la = ln = None
    except (TypeError, ValueError):
        la = ln = None
    biz = re.sub(r"^[①-⑳㉑-㉟]\s*", "", str(r.get("biz", ""))).strip()
    biz = re.sub(r"^\d+\s+", "", nfkc(biz)) or "飲食店(推定)"
    ak = re.match(r"\D*[\d-]*", addr_key(rest))[0].strip("-")
    hn = re.sub(r"\D", "", nfkc(r.get("hojin", "")))
    return {"area": area, "sub": sub, "rest": rest, "ak": ak, "nk": name_key(name),
            "n": name, "y": clean(r.get("gyotai", "")), "b": biz, "a": nfkc(r["addr"]), "t": parse_tel(r.get("tel", "")),
            "c": corp, "hn": hn if len(hn) == 13 else "", "ca": clean(r.get("corp_addr", "")) if is_corp(corp) else "",
            "rp": clean(r.get("rep", "")).replace("※", "") if is_corp(corp) else "", "d": date, "f": first, "e": r.get("exp", ""), "k": kind,
            "la": la, "ln": ln, "gl": 0 if la else None, "s": src["id"]}


def same_shop(a, b):
    if a["nk"] == b["nk"]:
        return True
    s, l = sorted((a["nk"], b["nk"]), key=len)
    return len(s) >= 3 and s in l


def merge(a, b):
    """b を a に取り込む。空欄は補い、日付は最新の許可・最古の初回を残す。"""
    for k in ("y", "t", "c", "hn", "ca", "rp"):
        if not a[k]:
            a[k] = b[k]
    if len(b["t"].replace("-", "")) > len(a["t"].replace("-", "")):
        a["t"] = b["t"]
    if b["la"] and (not a["la"] or (a["gl"] or 0) > (b["gl"] or 0)):
        a["la"], a["ln"], a["gl"] = b["la"], b["ln"], b["gl"]
    if b["d"] > a["d"]:
        a["d"], a["e"], a["k"] = b["d"], b["e"] or a["e"], b["k"] or a["k"]
    fs = [x for x in (a["f"], b["f"]) if x]
    a["f"] = min(fs) if fs else ""
    if a["f"] and a["d"] and a["f"][:7] < a["d"][:7]:
        a["k"] = "更新"


def dedupe(recs):
    """同一所在地で屋号が一致・包含する許可を1店舗にまとめる。"""
    groups = collections.defaultdict(list)
    for r in recs:
        g = groups[(r["area"], r["ak"])]
        for o in g:
            if same_shop(o, r):
                merge(o, r)
                break
        else:
            g.append(r)
    return [r for g in groups.values() for r in g]


def spread_genres(recs):
    """業態が不明な店を、同じブランド名・同じ営業者の判定済みの店から推定する。"""
    skip = ("その他飲食店", "移動・臨時", "給食・社食")
    brand, corp = collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter)
    for r in recs:
        if r["g"] in skip:
            continue
        r["bk"] = brand_key(r["n"])
        if r["bk"] and r["gb"] == 1:
            brand[r["bk"]][r["g"]] += 1
        if is_corp(r["c"]):
            corp[r["c"]][r["g"]] += 1
    # カラオケやホテルの会社は飲食の別業態も持つので、営業者からの推定には使わない
    for c in corp.values():
        if c.most_common(1)[0][0] in ("カラオケ・娯楽", "ホテル・宿泊", "コンビニ・物販"):
            c.clear()
    for r in recs:
        if r["g"] != "その他飲食店":
            continue
        for c, least, share in ((brand.get(brand_key(r["n"])), 2, .6), (corp.get(r["c"]), 4, .8)):
            if c:
                g, k = c.most_common(1)[0]
                if k >= least and k / sum(c.values()) >= share:
                    r["g"], r["gb"] = g, 0
                    break


def strip_area(addr, rest):
    """市区町村名を除いた住所を、元の空白(建物名の区切り)を残したまま取り出す。"""
    n = len(rest)
    i = len(addr)
    while n and i:
        i -= 1
        n -= addr[i] != " "
    return addr[i:].strip()


def latest_month(g):
    """自治体の最新月。数件だけ先行して載った月は、通常の月の1/4に届くまで採用しない。"""
    months = collections.Counter(r["d"][:7] for r in g if r["d"] and r["g"] not in ("移動・臨時", "給食・社食", "コンビニ・物販"))
    if not months:
        return "", 0
    recent = [months[m] for m in sorted(months, reverse=True)[:12]]
    base = sorted(recent)[len(recent) // 2] * .25
    m = next(m for m in sorted(months, reverse=True) if months[m] >= base)
    return m, months[m]


def fill_area_codes(recs):
    """「441-1345」のような市外局番なしの番号を、同じ市区町村の多数派で補う。"""
    codes = collections.defaultdict(collections.Counter)
    for r in recs:
        m = re.match(r"(0\d{1,4})-(\d{1,4})-\d{4}$", r["t"])
        if m and not re.match(r"0[5789]0$|0120|0800", m[1]):
            codes[r["area"]][m[1]] += 1
    for r in recs:
        t = r["t"]
        if not t or t[0] == "0":
            continue
        n = len(t.replace("-", ""))
        if n == 8 and r["area"][:2] == "13":
            r["t"] = "03-" + t
            continue
        c = codes[r["area"]]
        if c:
            code, k = c.most_common(1)[0]
            if len(code) + n == 10 and k / sum(c.values()) > .7:
                r["t"] = f"{code}-{t}"


def link_series(recs):
    """営業者(法人)が同じ店舗を系列としてまとめる。同名異法人は法人番号・県で分ける。"""
    key = lambda c: re.sub(r"\s", "", c).lower()  # noqa: E731
    nums = collections.defaultdict(set)
    for r in recs:
        if r["hn"] and is_corp(r["c"]):
            nums[key(r["c"])].add(r["hn"])
    groups = collections.defaultdict(list)
    for r in recs:
        r["sk"], r["sn"] = "", 0
        if not is_corp(r["c"]) or r["g"] in ("移動・臨時",):
            continue
        k = key(r["c"])
        if len(nums[k]) > 1:
            k += "|" + (r["hn"] or r["area"][:2])
        groups[k].append(r)
    out = {}
    for k, g in groups.items():
        if len(g) > 1:
            h = hashlib.md5(k.encode()).hexdigest()[:10]
            for r in g:
                r["sk"], r["sn"] = h, len(g)
            out[h] = g
    return out


def gsi_geocode(recs, cache, limit):
    """新着店舗だけ国土地理院の住所検索で番地レベルの座標にする。"""
    import requests
    s = requests.Session()
    since = (NOW.date() - dt.timedelta(days=100)).isoformat()
    todo = sorted((r for r in recs if r["gl"] != 0 and r["d"] >= since and r["g"] != "移動・臨時"), key=lambda r: r["d"], reverse=True)
    n = fails = 0
    t0 = time.time()
    for r in todo:
        q = r["q"]
        if q not in cache:
            if n >= limit or fails > 10 or time.time() - t0 > 900:
                continue
            n += 1
            try:
                j = s.get("https://msearch.gsi.go.jp/address-search/AddressSearch", params={"q": q}, timeout=15).json()
                p = j[0] if j else None
                ok = p and re.search(r"[0-9０-９]", p["properties"]["title"])
                cache[q] = [round(p["geometry"]["coordinates"][1], 6), round(p["geometry"]["coordinates"][0], 6)] if ok else 0
            except Exception:  # noqa: BLE001
                fails += 1
                continue
            time.sleep(.12)
        v = cache.get(q)
        if v and (not r["la"] or abs(v[0] - r["la"]) + abs(v[1] - r["ln"]) < .08):
            r["la"], r["ln"], r["gl"] = v[0], v[1], 0
    print(f"番地ジオコーディング {n}件", flush=True)


def load_prev(path):
    recs = {}
    for f in glob.glob(os.path.join(path or "-", "area", "*.json")):
        j = json.load(open(f, encoding="utf-8"))
        for row in j["r"]:
            r = dict(zip(j["f"], row))
            r["area"] = os.path.basename(f)[:5]
            recs[r["id"]] = r
    return recs


def revive(r, geo):
    """前回出力した行を共通レコードへ戻す。"""
    r = dict(r)
    _, r["sub"], r["rest"] = geo.locate(r["a"], r["area"])
    r["ak"] = re.match(r"\D*[\d-]*", addr_key(r["rest"]))[0].strip("-")
    r["nk"] = name_key(r["n"])
    return r


def months_ago(d, n):
    """n か月前の同じ日。存在しない日は月末にそろえる(画面側の monthsAgo と同じ規則)。"""
    y, m = divmod(d.year * 12 + d.month - 1 - n, 12)
    return dt.date(y, m + 1, min(d.day, calendar.monthrange(y, m + 1)[1]))


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--prev", default="")
    ap.add_argument("--only", default="")
    ap.add_argument("--geocode", type=int, default=1500)
    ap.add_argument("--manual", action="store_true", help="自動巡回を断っている公開元(厚労省)も取り直す。管理者が手動で実行するときだけ使う")
    ap.add_argument("--summary", default="")
    a = ap.parse_args()
    geo = Geo()
    sources = json.load(open(os.path.join(HERE, "sources.json"), encoding="utf-8"))
    only = set(filter(None, a.only.split(",")))
    prev = load_prev(a.prev)
    prev_idx = {}
    if a.prev and os.path.exists(os.path.join(a.prev, "index.json")):
        prev_idx = json.load(open(os.path.join(a.prev, "index.json"), encoding="utf-8"))
    prev_src = {s["id"]: s for s in prev_idx.get("sources", [])}
    cache = {}
    if a.prev and os.path.exists(os.path.join(a.prev, "geocache.json")):
        cache = json.load(open(os.path.join(a.prev, "geocache.json"), encoding="utf-8"))
    prev_by_src = collections.defaultdict(list)
    for r in prev.values():
        prev_by_src[r["s"]].append(r)

    # 1. 取得
    status, by_src, closed_keys, skipped = {}, {}, set(), set()

    def run(src):
        t = time.time()
        if only and src["id"] not in only:
            return src, None, [], [], [], "今回は対象外"
        try:
            if src.get("manual") and not a.manual and prev_by_src[src["id"]]:
                return src, None, [], [], [], SKIP
            if src["type"] == "i2fas":
                parts, asof, errs = readers.fetch_i2fas(src)
                out = []
                for code, rows in parts:
                    for r in rows:
                        out.append(to_record(r, {**src, "area": code[:2]}, geo))
                return src, [r for r in out if r], [], [asof], errs, ""
            known = prev_src.get(src["id"], {}).get("files", []) if prev_by_src[src["id"]] else []
            rows, closed, files, errs = readers.fetch(src, known)
            recs = [r for r in (to_record(x, src, geo) for x in rows) if r]
            if not recs and not known:
                raise ValueError("飲食店の行を読み取れません(列構成が変わった可能性)")
            cl = [r for r in (to_record(x, src, geo) for x in closed) if r]
            if src["mode"] == "append" and src["type"] in ("shinjuku", "ckan"):
                files = known + files
            return src, recs, cl, files, errs, ""
        except Exception as e:  # noqa: BLE001
            return src, None, [], [], [], str(e)[:200]
        finally:
            print(f"{src['id']} {time.time() - t:.0f}s", flush=True)

    with ThreadPoolExecutor(6) as ex:
        for src, recs, closed, files, errs, fail in ex.map(run, sources):
            keep = [revive(r, geo) for r in prev_by_src[src["id"]]] if recs is None or src["mode"] == "append" or errs else []
            by_src[src["id"]] = (recs or []) + keep
            for r in closed:
                closed_keys.add((r["area"], r["ak"], r["nk"], r["d"]))
            status[src["id"]] = {"ok": recs is not None, "error": fail or "; ".join(errs)[:300], "files": files if src["mode"] == "append" and src["type"] in ("shinjuku", "ckan") else [], "asof": files[0] if src["type"] == "i2fas" and files else ""}
            if fail == SKIP:
                status[src["id"]] = {k: prev_src[src["id"]][k] for k in ("ok", "error", "files", "asof")}
                skipped.add(src["id"])
            elif fail:
                status[src["id"]]["files"] = prev_src.get(src["id"], {}).get("files", [])

    raw_max = {k: [{"d": r["d"]} for r in v] for k, v in by_src.items()}
    # 2. 名寄せ(自治体の直接公開分を先に並べ、厚労省データで空欄を補う)
    recs = dedupe([r for s in sources for r in by_src[s["id"]]])
    gone = {(k[0], k[1], k[2]): k[3] for k in closed_keys}
    recs = [r for r in recs if not ((r["area"], r["ak"], r["nk"]) in gone and r["d"] <= (gone[(r["area"], r["ak"], r["nk"])] or "9"))]
    fill_area_codes(recs)
    centers = {}
    for r in recs:
        r["g"], r["gb"] = genre(r["n"], r["y"], r["b"], r["a"])
        if r["d"] and r["e"] and 0 <= (dt.date.fromisoformat(r["e"]) - dt.date.fromisoformat(r["d"])).days < 100:
            r["g"], r["gb"] = "移動・臨時", 0  # 期間限定の許可
        r["w"] = geo.name[r["sub"]][len(geo.name[r["area"]]):] if r["sub"] != r["area"] else ""
        full = geo.pref[r["area"][:2]] + geo.name[r["sub"]] + strip_area(r["a"], r["rest"])
        r["q"] = geo.pref[r["area"][:2]] + geo.name[r["sub"]] + (re.match(r"\D*[\d-]*", addr_key(r["rest"]))[0].strip("-"))
        r["a"] = full
        c = centers.setdefault(r["sub"], geo.center(r["sub"]) or geo.center(r["area"]))
        if r["la"] and c and abs(r["la"] - c[0]) + abs(r["ln"] - c[1]) > .9:
            r["la"] = r["ln"] = None  # 別の自治体に落ちている座標は使わない
        if not r["la"]:
            p = geo.latlng(r["sub"], r["rest"]) if r["g"] != "移動・臨時" else None
            r["la"], r["ln"], r["gl"] = (p[0], p[1], 1) if p else (None, None, None)
    spread_genres(recs)
    gsi_geocode(recs, cache, a.geocode)
    series = link_series(recs)
    seen = set()
    for r in recs:
        r["id"] = hashlib.md5(f"{r['area']}|{r['nk']}|{r['ak']}".encode()).hexdigest()[:10]
        while r["id"] in seen:
            r["id"] = hashlib.md5((r["id"] + "x").encode()).hexdigest()[:10]
        seen.add(r["id"])
        old = prev.get(r["id"]) if skipped else None
        if old:  # 今回取り直していないデータから補っていた項目を引き継ぐ
            for k in ("t", "c", "hn", "ca", "rp", "y"):
                r[k] = r[k] or old[k]
            if old["d"] > r["d"]:
                for k in ("d", "e", "k", "f"):
                    r[k] = old[k]
            if not r["la"] and old["la"]:
                r["la"], r["ln"], r["gl"] = old["la"], old["ln"], old["gl"]
            if old["y"] and r["gb"] != 1 and old["gb"] == 1:
                r["g"], r["gb"] = old["g"], 1

    # 3. 出力
    row = lambda r: [r[f] if r[f] is not None else "" for f in FIELDS]  # noqa: E731
    by_area = collections.defaultdict(list)
    for r in recs:
        by_area[r["area"]].append(r)
    areas = []
    m3 = months_ago(NOW.date(), 3).isoformat()
    since = m3[:7]
    added = collections.Counter()
    for r in recs:
        if prev and r["id"] not in prev:
            added[r["s"]] += 1
    src_max = {k: max((r["d"] for r in v), default="") for k, v in raw_max.items()}
    for code, g in sorted(by_area.items()):
        g.sort(key=lambda r: (r["d"], r["id"]), reverse=True)
        m, mn = latest_month(g)
        c = geo.center(code) or [None, None]
        areas.append({"c": code, "p": geo.pref[code[:2]], "n": geo.name[code], "t": len(g), "m": m, "mn": mn, "r3": sum(1 for r in g if r["d"] >= m3 and r["g"] not in HIDDEN),
                      "tel": sum(1 for r in g if r["t"]), "corp": sum(1 for r in g if r["c"]), "s": [k for k, _ in collections.Counter(r["s"] for r in g).most_common()],
                      "la": c[0], "ln": c[1], "u": bool(code[4] == "0" and code[2:] != "000" and any(geo.city_code.get(k) == code for k in geo.city_code))})
        dump(os.path.join(a.out, "area", code + ".json"), {"f": FIELDS, "r": [row(r) for r in g]})
    recent = [r for r in recs if r["d"][:7] >= since]
    recent.sort(key=lambda r: r["d"], reverse=True)
    dump(os.path.join(a.out, "recent.json"), {"f": ["area"] + FIELDS, "r": [[r["area"]] + row(r) for r in recent]})
    shard = collections.defaultdict(dict)
    for h, g in series.items():
        g.sort(key=lambda r: r["d"], reverse=True)
        shard[h[:2]][h] = [[r["n"], r["area"], r["g"], r["d"], r["a"], r["id"]] for r in g[:150]]
    for k, v in shard.items():
        dump(os.path.join(a.out, "series", k + ".json"), v)
    used = {r["q"] for r in recs}
    dump(os.path.join(a.out, "geocache.json"), {k: v for k, v in cache.items() if k in used})

    count = collections.Counter(r["s"] for r in recs)
    slist = []
    for s in sources:
        st = status[s["id"]]
        slist.append({k: s[k] for k in ("id", "name", "area", "license", "cycle", "mode")} | {
            "page": s.get("page") or f"https://data.bodik.jp/dataset/{s['dataset']}", "count": count[s["id"]], "latest": src_max.get(s["id"], ""),
            "added": added[s["id"]], "checked": NOW.isoformat(timespec="minutes") if st["ok"] and s["id"] not in skipped else prev_src.get(s["id"], {}).get("checked", ""), **st})
    total_added = sum(added.values())
    removed = len(set(prev) - seen)
    log = {"at": NOW.isoformat(timespec="minutes"), "total": len(recs), "added": total_added if prev else len(recs), "removed": removed,
           "by": dict(added.most_common()), "failed": [s["name"] for s in sources if not status[s["id"]]["ok"]]}
    history = [log] + prev_idx.get("log", [])[:23] if total_added or removed or not prev else prev_idx.get("log", [])
    by_month = collections.Counter(r["d"][:7] for r in recs if r["d"])
    dump(os.path.join(a.out, "index.json"), {
        "at": NOW.isoformat(timespec="minutes"), "total": len(recs), "areas": areas, "sources": slist, "log": history, "fit": FIT,
        "genres": dict(collections.Counter(r["g"] for r in recs).most_common()), "months": sorted(by_month.items())[-24:],
        "tel": sum(1 for r in recs if r["t"]), "corp": sum(1 for r in recs if r["c"]), "geo": sum(1 for r in recs if r["la"]), "series": len(series)})

    names = {s["id"]: s["name"] for s in sources}
    lines = [f"追加 **{total_added:,}件**、掲載終了 {removed:,}件、収録合計 {len(recs):,}件", ""]
    if added:
        lines += ["| データソース | 追加 | 最新の許可日 |", "|---|---:|---|"] + [f"| {names[k]} | {v:,} | {src_max.get(k, '')} |" for k, v in added.most_common()]
    bad = [s for s in sources if s["id"] not in skipped and status[s["id"]]["error"] and status[s["id"]]["error"] != "今回は対象外"]
    if bad:
        lines += ["", "### 取得できなかったデータ", "前回までのデータは残しています。公開ページの変更が原因なら `collector/sources.json` を直してください。", ""] + [f"- {s['name']}: {status[s['id']]['error']}" for s in bad]
    if a.summary:
        open(a.summary, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines))
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"changed={'true' if total_added or removed or any(not status[s['id']]['ok'] for s in bad) else 'false'}\nadded={total_added}\n")
    if prev and len(recs) < len(prev) * .7:
        raise SystemExit("収録件数が前回の7割を下回ったため公開を中止しました")


if __name__ == "__main__":
    main()

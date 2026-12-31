import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "collector"))
import collect  # noqa: E402
import readers  # noqa: E402
from normalize import Geo, addr_key, genre, is_restaurant, parse_date, parse_tel  # noqa: E402

GEO = Geo()


def test_dates():
    for s, d in {"令和8年2月25日": "2026-02-25", "R8/11/4": "2026-11-04", "R 8.11. 2": "2026-11-02", "R08.11.12": "2026-11-12",
                 "2023/6/27": "2023-06-27", "1956/7/2 0:00": "1956-07-02", "平成31年4月1日": "2019-04-01", "令和元年5月1日": "2019-05-01", "R8.13.1": "", "": ""}.items():
        assert parse_date(s) == d, s


def test_tel():
    assert parse_tel("03(5791)2181") == "03-5791-2181"
    assert parse_tel("※") == "" and parse_tel("-") == ""


def test_locate():
    assert GEO.locate("名古屋市千種区今池一丁目１２番６号", "23100") == ("23100", "23101", "今池一丁目12番6号")
    assert GEO.locate("東灘区魚崎北町１丁目６‐７", "28100")[:2] == ("28100", "28101")
    assert GEO.locate("東京都港区赤坂一丁目１番", "13103")[0] == "13103"
    assert GEO.locate("市内一円", "")[0] == ""
    assert GEO.latlng("01101", GEO.locate("北海道札幌市中央区南５条西３丁目８", "01100")[2])


def test_addr_key():
    assert addr_key("今池一丁目１２番６号") == addr_key("今池1-12-6")


def test_genre():
    assert genre("スナック薫", "", "飲食店営業") == ("スナック・ラウンジ", 0)
    assert genre("ZINO", "バー", "") == ("バー・バル", 1)
    assert genre("バーガーキング 新橋店", "", "")[0] == "ファストフード・チェーン食堂"
    assert genre("ハンバーグの店", "", "")[0] != "バー・バル"
    assert genre("ＢＡＲ　ｍｏｏｎ", "", "")[0] == "バー・バル"
    assert genre("居酒屋まる", "飲食店営業（一般食堂、レストラン等）", "") == ("居酒屋", 0)


def test_restaurant():
    assert is_restaurant("飲食バー", "x") and is_restaurant("① 飲食店営業", "x")
    assert not is_restaurant("菓子製造業", "x") and not is_restaurant("㉖ 集団給食施設", "x")
    assert is_restaurant("", "居酒屋まる") and not is_restaurant("", "山田工場")


def test_header_mapping():
    r = readers.rows_to_records([["新規一覧", None], ["No", "営業所\n電話番号", "屋号", "営業所所在地", "許可の有効期限・満了日"], [1, "03-1111-2222", "まる", "港区芝1-1", "R14/11/20"]])
    assert r[0]["name"] == "まる" and r[0]["tel"] == "03-1111-2222" and r[0]["exp"] == "2032-11-20"


def rec(**k):
    src = {"id": k.pop("s", "a"), "area": "13103"}
    return collect.to_record({"biz": "飲食店営業", "addr": "東京都港区芝1丁目1番1号", **k}, src, GEO)


def test_dedupe_merges_and_keeps_newest():
    a = rec(name="居酒屋まる 芝店", date="2020-01-01", first="2014-01-01")
    b = rec(name="居酒屋まる", addr="港区芝一丁目1-1 ビル2階", date="2026-01-01", tel="03-1111-2222", s="b")
    out = collect.dedupe([a, b])
    assert len(out) == 1 and out[0]["d"] == "2026-01-01" and out[0]["t"] and out[0]["k"] == "更新" and out[0]["f"] == "2014-01-01"


def test_masked_and_private():
    assert rec(name="※※※") is None
    r = rec(name="まる", corp="山田 太郎", corp_addr="東京都港区芝9-9-9")
    assert r["c"] == "山田 太郎" and r["ca"] == ""


def test_weak_name_hints():
    for name, want in [("蒸しと酒 みちる 品川駅前店", "居酒屋"), ("酒膳 穂のほまれ 浜松町店", "居酒屋"), ("PIZZERIA AGLIANICO", "洋食・イタリアン・フレンチ"),
                       ("ナイトスポット門", "スナック・ラウンジ"), ("鳥一代 はなれ", "焼鳥・串焼き"), ("SISIRI", "その他飲食店")]:
        assert genre(name, "", "飲食店営業")[0] == want, name


def test_tel_hyphen_and_months():
    import datetime as dt
    assert parse_tel("0364351029") == "03-6435-1029"
    assert parse_tel("08012345678") == "080-1234-5678"
    assert collect.months_ago(dt.date(2026, 12, 31), 3) == dt.date(2026, 9, 30)
    assert collect.months_ago(dt.date(2027, 1, 15), 3) == dt.date(2026, 10, 15)

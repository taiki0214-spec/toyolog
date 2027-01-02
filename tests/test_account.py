"""会員機能の画面側・Firestore のルール・認証番号メールで、重複して持つ値がずれていないかを確かめる。"""
import os
import re

ROOT = os.path.join(os.path.dirname(__file__), "..")


def read(p):
    with open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return f.read()


def test_rules_match_client():
    js, rules = read("site/account.js"), read("firebase/firestore.rules")
    client = re.findall(r'"([^"]+)"', re.search(r"const ALLOWED = \[(.*?)\]", js).group(1))
    server = re.findall(r"'([^']+)'", re.search(r"split\('@'\)\[1\] in \[(.*?)\]", rules).group(1))
    assert client == server
    assert re.search(r'ADMIN = "([0-9a-f]{64})"', js).group(1) in rules


def test_mailer_matches_client():
    js, gs, cfg = read("site/account.js"), read("mail/Code.gs"), read("site/account-config.js")
    for pat in (r"const ALLOWED = (\[.*?\])", r'const ADMIN = ("[0-9a-f]{64}")'):
        assert re.search(pat, js).group(1) == re.search(pat, gs).group(1)
    assert re.search(r'const KEY = (".*?")', gs).group(1) == re.search(r'apiKey: (".*?")', cfg).group(1)
    assert re.search(r'const PROJECT = (".*?")', gs).group(1) == re.search(r'projectId: (".*?")', cfg).group(1)

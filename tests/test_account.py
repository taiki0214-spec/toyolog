"""会員機能の画面側と Firestore のルールで、二重に持つ値がずれていないかを確かめる。"""
import os
import re

ROOT = os.path.join(os.path.dirname(__file__), "..")


def read(p):
    with open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return f.read()


def test_rules_match_client():
    js, rules = read("site/account.js"), read("firebase/firestore.rules")
    client = re.findall(r'"([^"]+)"', re.search(r"const PERSONAL = \[(.*?)\]", js).group(1))
    server = re.findall(r"'([^']+)'", re.search(r"split\('@'\)\[1\] in \[(.*?)\]", rules).group(1))
    assert client == server
    assert re.search(r'ADMIN = "([0-9a-f]{64})"', js).group(1) in rules

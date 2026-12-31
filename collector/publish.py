"""dist/ を組み立てて gh-pages ブランチへ公開する。

データは容量が大きいので履歴を残さず、毎回1コミットだけのブランチとして置き換える。
使い方: python collector/publish.py <pushするリポジトリURL>
"""
import datetime as dt
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")


def main(remote):
    if not os.path.exists(os.path.join(DIST, "data", "index.json")):
        shutil.copytree(os.path.join(ROOT, "prev", "data"), os.path.join(DIST, "data"))
    shutil.copytree(os.path.join(ROOT, "site"), DIST, dirs_exist_ok=True)
    key = os.environ.get("GOOGLE_MAPS_API_KEY", "").strip()
    with open(os.path.join(DIST, "config.js"), "w", encoding="utf-8") as f:
        f.write("window.TOYOLOG = { googleMapsKey: %s };\n" % json.dumps(key))
    open(os.path.join(DIST, ".nojekyll"), "w").close()
    now = dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")
    git = ["git", "-C", DIST, "-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"]
    subprocess.run(["git", "init", "-q", "-b", "gh-pages", DIST], check=True)
    subprocess.run(git + ["add", "-A"], check=True)
    subprocess.run(git + ["commit", "-q", "-m", f"公開 {now}"], check=True)
    subprocess.run(git + ["push", "-q", "-f", remote, "gh-pages"], check=True)


if __name__ == "__main__":
    main(sys.argv[1])

#!/usr/bin/env python3
"""
download_toppers_copies.py
--------------------------
Downloads UPSC toppers' copies into a Subject -> Year folder tree, reading the
enriched index produced by build_toppers_index.py.

Base output folder (default):
    D:\\UPSC 2026\\Toppers Copies\\Topper Copies

Folder layout produced:
    D:\\UPSC 2026\\Toppers Copies\\Topper Copies\\
        GS 1\\  GS 2\\  GS 3\\  GS 4\\  I.Essay\\
            2015\\ 2018\\ ... 2025\\ NA\\
                <Topper>_Rank_<r>_<year>_<Subject>_<n>.pdf

Usage (run from the folder that has toppers_index.csv):
    pip install requests
    python build_toppers_index.py --csv questions.csv --out toppers_index.csv --default-year 2025
    python download_toppers_copies.py

    # override the base folder if needed:
    python download_toppers_copies.py --out "E:\\Somewhere Else"

Options:
    --index PATH    path to toppers_index.csv (default: toppers_index.csv)
    --out  PATH     base output folder (default: D:\\UPSC 2026\\Toppers Copies\\Topper Copies)
    --workers 6     parallel downloads (default 6)
    --dry-run       print the plan, download nothing
    --overwrite     re-download even if file exists
    --skip-review   skip rows where needs_review == YES (rank/year uncertain)
    --subject GS1   only download one subject
    --year 2025     only download one year
"""

import argparse
import csv
import os
import re
import sys
import concurrent.futures as cf
import collections

try:
    import requests
except ImportError:
    sys.exit("This script needs 'requests'. Install with:  pip install requests")

# ---- default base folder (your D: drive path) ----
DEFAULT_OUT = r"D:\UPSC 2026\Toppers Copies\Topper Copies"

HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                   "AppleWebKit/537.36 (KHTML, like Gecko) "
                   "Chrome/124.0 Safari/537.36"),
}


def to_download_url(url):
    """Convert Google Drive viewer links to a direct-download URL."""
    m = re.search(r"drive\.google\.com/file/d/([^/]+)", url)
    if m:
        return f"https://drive.google.com/uc?export=download&id={m.group(1)}", True
    return url, False


def download_one(item, out_root, overwrite):
    # os.path.join keeps this working on Windows with the D:\ base path
    dest = os.path.join(out_root, item["subject"], item["year"], item["filename"])
    os.makedirs(os.path.dirname(dest), exist_ok=True)

    if os.path.exists(dest) and not overwrite and os.path.getsize(dest) > 0:
        return ("skip", item["filename"], "already exists")

    dl_url, gdrive = to_download_url(item["url"])
    try:
        sess = requests.Session()
        sess.headers.update(HEADERS)
        resp = sess.get(dl_url, stream=True, timeout=60, allow_redirects=True)

        # Google Drive large-file confirm-token handling
        if gdrive and "text/html" in resp.headers.get("Content-Type", ""):
            token = None
            for k, v in resp.cookies.items():
                if k.startswith("download_warning"):
                    token = v
            m = re.search(r"confirm=([0-9A-Za-z_-]+)", resp.text or "")
            if m and not token:
                token = m.group(1)
            if token:
                resp = sess.get(dl_url + f"&confirm={token}",
                                stream=True, timeout=60, allow_redirects=True)

        resp.raise_for_status()
        ct = resp.headers.get("Content-Type", "")
        if "html" in ct and not gdrive:
            return ("fail", item["filename"], f"got HTML not PDF ({ct})")

        tmp = dest + ".part"
        with open(tmp, "wb") as fh:
            for chunk in resp.iter_content(chunk_size=65536):
                if chunk:
                    fh.write(chunk)
        if os.path.getsize(tmp) == 0:
            os.remove(tmp)
            return ("fail", item["filename"], "empty file")
        os.replace(tmp, dest)
        return ("ok", item["filename"], "")
    except Exception as e:
        return ("fail", item["filename"], str(e)[:120])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--index", default="toppers_index.csv")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--overwrite", action="store_true")
    ap.add_argument("--skip-review", action="store_true")
    ap.add_argument("--subject", default=None)
    ap.add_argument("--year", default=None)
    args = ap.parse_args()

    if not os.path.exists(args.index):
        sys.exit(f"Index not found: {args.index}\nRun build_toppers_index.py first.")

    with open(args.index, encoding="utf-8") as f:
        plan = list(csv.DictReader(f))

    if args.skip_review:
        plan = [r for r in plan if r["needs_review"] != "YES"]
    if args.subject:
        plan = [r for r in plan if r["subject"] == args.subject]
    if args.year:
        plan = [r for r in plan if r["year"] == args.year]

    print(f"Base folder : {args.out}")
    print(f"PDFs to download: {len(plan)}")
    print("By subject:", dict(collections.Counter(r["subject"] for r in plan)))
    print("By year:", dict(sorted(collections.Counter(r["year"] for r in plan).items())))
    print()

    if args.dry_run:
        for r in plan[:40]:
            print("  " + os.path.join(args.out, r["target_path"].replace("/", os.sep)))
        if len(plan) > 40:
            print(f"  ... and {len(plan) - 40} more")
        print("\n[dry-run] Nothing downloaded.")
        return

    os.makedirs(args.out, exist_ok=True)
    ok = skip = fail = 0
    failures = []
    with cf.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(download_one, r, args.out, args.overwrite): r for r in plan}
        for i, fut in enumerate(cf.as_completed(futs), 1):
            status, fname, msg = fut.result()
            if status == "ok":
                ok += 1
            elif status == "skip":
                skip += 1
            else:
                fail += 1
                failures.append((fname, msg))
            tag = {"ok": "OK  ", "skip": "SKIP", "fail": "FAIL"}[status]
            extra = f"  ({msg})" if msg else ""
            print(f"[{i}/{len(plan)}] {tag} {fname}{extra}")

    print("\n==== Summary ====")
    print(f"Downloaded: {ok}   Skipped: {skip}   Failed: {fail}")
    if failures:
        print("\nFailed (likely login-walled or moved):")
        for fname, msg in failures:
            print(f"  - {fname}: {msg}")


if __name__ == "__main__":
    main()
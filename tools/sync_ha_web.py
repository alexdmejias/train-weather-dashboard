#!/usr/bin/env python3
"""Copy the web dashboard into the Home Assistant integration, which serves it.

    python3 tools/sync_ha_web.py           # copy
    python3 tools/sync_ha_web.py --check   # fail if the copy is out of date (CI)
"""

from __future__ import annotations

import filecmp
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "web"
DST = ROOT / "custom_components" / "train_weather_dashboard" / "www"
# what the page needs: not the tests, tools or docs
INCLUDE = ["index.html", "config.js", "manifest.webmanifest", "icons", "js"]


def files(base: Path) -> set[Path]:
    out = set()
    for name in INCLUDE:
        p = base / name
        if p.is_dir():
            out |= {f.relative_to(base) for f in p.rglob("*") if f.is_file()}
        elif p.is_file():
            out.add(p.relative_to(base))
    return out


def main() -> int:
    want = files(SRC)
    have = {f.relative_to(DST) for f in DST.rglob("*") if f.is_file()} if DST.exists() else set()
    stale = sorted(f for f in want if f not in have or not filecmp.cmp(SRC / f, DST / f, shallow=False))
    extra = sorted(have - want)
    if "--check" in sys.argv:
        if stale or extra:
            for f in stale:
                print(f"out of date: {f}")
            for f in extra:
                print(f"not in web/: {f}")
            print("Run: python3 tools/sync_ha_web.py")
            return 1
        print("integration's copy of web/ is up to date")
        return 0
    for f in stale:
        (DST / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SRC / f, DST / f)
    for f in extra:
        (DST / f).unlink()
    print(f"copied {len(stale)} file(s), removed {len(extra)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

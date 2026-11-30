#!/usr/bin/env python3
"""NFL edition: pack what a data rebuild changed into one tarball (the automatic finished-games refresh).

    python3 scripts/nfl/refresh_pack.py <out.tar.gz> [--since <previous.tar.gz>]

Run by nfl-games-refresh.yml after `npm run nfl:rebuild` on a checkout of main (plus the previous refresh, laid on with
refresh_apply.py --mode build). Every file under data/ and public/data/ that differs from main's commit (changed, new or
deleted; the git-ignored nflverse cache never counts) goes into the tarball under files/<path>, with meta.json:
    base     the main commit the rebuild started from: the deploy lays the files over a build only while main's data
             (data/, public/data/) and scripts (scripts/) are still what they were at that commit (refresh_apply.py)
    season, week   the newest finished week in the rebuilt data (public/data/nfl/fantasy.json), for the commit message
    files, deleted the paths written and removed
Prints `changed=0` and writes nothing when the rebuild changed nothing: no file differs from main, or (--since) the pack would
hold exactly what the previous one does, from the same base (no new results: the job stops there, nothing is redeployed).
Standard library only.
"""
import io
import json
import subprocess
import sys
import tarfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PATHS = ("data", "public/data")


def git(*a: str) -> str:
    return subprocess.run(["git", *a], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def same_as(prev: Path, base: str, changed: list[str], deleted: list[str]) -> bool:
    """The previous pack, from the same base, holding the same paths with the same bytes"""
    try:
        with tarfile.open(prev, "r:gz") as t:
            meta = json.load(t.extractfile("meta.json"))  # type: ignore[arg-type]
            if meta.get("base") != base or meta.get("files") != changed or meta.get("deleted", []) != deleted:
                return False
            for p in changed:
                m = t.extractfile(f"files/{p}")
                if m is None or m.read() != (ROOT / p).read_bytes():
                    return False
        return True
    except Exception:
        return False


def main() -> None:
    out = Path(sys.argv[1])
    base = git("rev-parse", "HEAD").strip()
    changed: list[str] = []
    deleted: list[str] = []
    for line in git("status", "--porcelain", "-uall", "--no-renames", "--", *PATHS).splitlines():
        code, path = line[:2], line[3:].strip().strip('"')
        if path.startswith("data/nfl-cache/"):
            continue
        (deleted if "D" in code else changed).append(path)
    changed.sort()
    deleted.sort()
    if not changed and not deleted:
        print("changed=0")
        return
    if "--since" in sys.argv:
        prev = Path(sys.argv[sys.argv.index("--since") + 1])
        if prev.is_file() and same_as(prev, base, changed, deleted):
            print("changed=0")
            print("same as the previous refresh", file=sys.stderr)
            return
    season = week = None
    try:
        f = json.loads((ROOT / "public/data/nfl/fantasy.json").read_text())
        season, week = int(f["season"]), int(f["week"])
    except Exception:
        pass
    meta = {"base": base, "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "season": season, "week": week, "files": changed, "deleted": deleted}
    out.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(out, "w:gz", compresslevel=9) as t:
        raw = json.dumps(meta, indent=1).encode()
        info = tarfile.TarInfo("meta.json")
        info.size = len(raw)
        t.addfile(info, io.BytesIO(raw))
        for p in changed:
            t.add(ROOT / p, arcname=f"files/{p}")
    print(f"changed={len(changed) + len(deleted)}")
    print(f"season={season or ''}")
    print(f"week={week or ''}")
    print(f"packed {len(changed)} files, {len(deleted)} deleted, {out.stat().st_size / 1e6:.1f} MB", file=sys.stderr)


if __name__ == "__main__":
    main()

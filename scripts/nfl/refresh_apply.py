#!/usr/bin/env python3
"""NFL edition: lay the automatic finished-games refresh (refresh_pack.py's tarball) over a checkout.

    python3 scripts/nfl/refresh_apply.py <refresh.tar.gz> --mode deploy   # the Pages deploy, before `npm run build`
    python3 scripts/nfl/refresh_apply.py <refresh.tar.gz> --mode build    # the refresh job, before rebuilding; also by
                                                                         # hand before a local rebuild (npm run nfl:take-refresh)

The refresh was rebuilt from main at commit `base`. It goes on only while the checkout still has that commit's inputs:
    --mode build    data/ and public/data/ unchanged since base (scripts may differ: the rebuild that follows redoes the
                    outputs with them, and the refresh's history, e.g. its market snapshots, carries on)
    --mode deploy   data/, public/data/ AND scripts/ unchanged since base (a newer hand rebuild, or a script change whose
                    output the refresh doesn't have yet, wins: main's own files are served until the next refresh)
Otherwise the checkout is left exactly as it is. Only the two trees are compared (git diff base HEAD), so the base commit
is fetched if the checkout is shallow. Standard library only.
"""
import json
import subprocess
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GUARD = {"build": ("data", "public/data"), "deploy": ("data", "public/data", "scripts")}


def git(*a: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *a], cwd=ROOT, check=check, capture_output=True, text=True)


def main() -> None:
    tar = Path(sys.argv[1])
    mode = sys.argv[sys.argv.index("--mode") + 1] if "--mode" in sys.argv else "deploy"
    if not tar.is_file():
        print("refresh: no tarball, nothing laid on")
        return
    with tarfile.open(tar, "r:gz") as t:
        meta = json.load(t.extractfile("meta.json"))  # type: ignore[arg-type]
        base = meta["base"]
        if git("cat-file", "-e", f"{base}^{{commit}}", check=False).returncode != 0:
            git("fetch", "-q", "--depth", "1", "origin", base, check=False)
        if git("cat-file", "-e", f"{base}^{{commit}}", check=False).returncode != 0:
            print(f"refresh: base {base[:9]} not found, nothing laid on")
            return
        moved = git("diff", "--name-only", base, "HEAD", "--", *GUARD[mode]).stdout.split()
        if moved:
            print(f"refresh: main changed {len(moved)} input file(s) since {base[:9]} (e.g. {moved[0]}), nothing laid on")
            return
        files = set(meta["files"])
        for m in t.getmembers():
            if not m.isfile() or not m.name.startswith("files/"):
                continue
            rel = m.name[len("files/"):]
            if rel not in files or ".." in Path(rel).parts or not rel.startswith(("data/", "public/data/")):
                continue
            dest = ROOT / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(t.extractfile(m).read())  # type: ignore[union-attr]
        for rel in meta.get("deleted", []):
            if rel.startswith(("data/", "public/data/")) and ".." not in Path(rel).parts:
                (ROOT / rel).unlink(missing_ok=True)
    wk = f"{meta.get('season')} week {meta.get('week')}" if meta.get("week") else "the latest data"
    print(f"refresh: laid on {len(files)} files and {len(meta.get('deleted', []))} deletions ({wk}, built {meta.get('built')})")


if __name__ == "__main__":
    main()

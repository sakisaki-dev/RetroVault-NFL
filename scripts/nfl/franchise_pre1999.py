#!/usr/bin/env python3
"""Per-club totals before 1999 for the Franchise leaders -> public/data/nfl/franchise_pre1999.json.

    RV_EDITION=nfl python3 scripts/nfl/franchise_pre1999.py

Reads data/nfl/pre1999_base.json (build_players.py: the Wikipedia career before the weekly data, exactly what sits under every
season line; a career-only player's whole career) and data/nfl/classics.json (clubs, and each season's row by club, from
fetch_classics.py). Per player and stat (pass yards, rush yards, receiving yards, sacks, interceptions):
  - one club before 1999: he gets the whole amount, no table needed;
  - several clubs: Wikipedia's season rows summed per club, only when their total is within 3% of the career amount (at least 1
    of slack); otherwise that stat is left out and listed in the report. Nothing is ever apportioned or guessed.
Output {"POS:Name": {"Club": {"pass": n, ...}, "_pre": {"pass": n, ...}}}; "_pre" (lines1999 players only) is the amount before
1999, which the site uses as the "before" of his 1999 season. Standard library only; deterministic."""
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NFL = ROOT / "data" / "nfl"
OUT = ROOT / "public" / "data" / "nfl" / "franchise_pre1999.json"
# board stat -> (classics key per position)
STAT = {"QB": {"pass": "yds", "rush": "ryds"}, "RB": {"rush": "ryds", "rec": "recyds"}, "WR": {"rec": "yds"}, "TE": {"rec": "yds"},
        "DL": {"sck": "sck", "int": "int"}, "LB": {"sck": "sck", "int": "int"}, "DB": {"sck": "sck", "int": "int"}}
TOL = 0.03


def main():
    base = json.loads((NFL / "pre1999_base.json").read_text())
    cl = {e["title"]: e for e in json.loads((NFL / "classics.json").read_text())["players"]}
    out, report = {}, []
    split = single = 0
    for key in sorted(base):
        b = base[key]
        e = cl.get(b["title"])
        pos = key.split(":", 1)[0]
        if not e or pos not in STAT: continue
        cut = 9999 if b["careerOnly"] else 1998
        clubs = sorted({c["team"] for c in e["clubs"] if min(c["years"]) <= cut})
        if not clubs: continue
        rows = [r for r in e.get("seasons", []) if r["y"] <= cut]
        ent = {}
        for stat, k in STAT[pos].items():
            tot = b["pre"].get(k)
            if tot is None: continue
            if not b["careerOnly"]: ent.setdefault("_pre", {})[stat] = tot
            if tot <= 0: continue
            if len(clubs) == 1:
                ent.setdefault(clubs[0], {})[stat] = tot; single += 1
                continue
            if e.get("seasonsBad") or not rows:
                report.append(f"{key}: {stat} left out ({'a club cell could not be read' if rows else 'no season rows'})"); continue
            by = {}
            for r in rows:
                by[r["team"]] = by.get(r["team"], 0) + (r.get(k) or 0)
            s = sum(by.values())
            if abs(s - tot) > max(TOL * tot, 1):
                report.append(f"{key}: {stat} left out (season rows sum {s:g}, career before 1999 {tot})"); continue
            for t, v in sorted(by.items()):
                if v > 0: ent.setdefault(t, {})[stat] = round(v * 2) / 2 if v % 1 else int(v)
            split += 1
        if ent: out[key] = {k: ent[k] for k in sorted(ent)}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":"), sort_keys=True) + "\n")
    print(f"franchise_pre1999: {len(out)} players, {single} single-club stats, {split} split by season rows, {len(report)} left out")
    for r in report: print("  " + r)


if __name__ == "__main__":
    main()

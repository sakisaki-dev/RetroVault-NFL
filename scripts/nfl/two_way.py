#!/usr/bin/env python3
"""NFL edition: the second side of each two-way player -> public/data/nfl/two_way.json.

Two-way players are the ones in player-extras.json `twoWay` (scripts/nfl/build_players.py two_way: a snap-count rule). Their
Deep Dive can grade and show the other side ("grade him as CB too"): this file holds, per player, what that needs and nothing
more. All sums of his real weekly lines (data/nfl/games) and snap counts, nothing imputed:

  {"WR:Travis Hunter": {"p": "DB", "l": "CB",
     "career": {Player fields of the other side's career line},
     "seasons": {"2026": {"m": main-side snaps, "x": other-side snaps, "line": {Player fields of that season}}},
     "now": {"season", "g", "s": [[label, value, rank, of], ...]}}}      # this season's panel numbers, ranked among that position

`line` uses the field names of public/data/league/season_ovr.json `lines` (the Deep Dive grades those), so the site builds the
other side's player exactly the way it builds a season line. `now` ranks him among the players at his other position (this_season.py's
specs and competition ranking) with him added to that pool.
"""
import csv
import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import season_ovr as so  # noqa: E402
import this_season as ts  # noqa: E402

ROOT = HERE.parents[1]
CACHE = ROOT / "data" / "nfl-cache"
OUT = ROOT / "public" / "data" / "nfl" / "two_way.json"
SIDE = {"QB": "O", "RB": "O", "WR": "O", "TE": "O", "OL": "O", "LB": "D", "DB": "D", "DL": "D"}


def fields(pos, line):
    m = so.FIELD_MAP[so._group(pos)]
    return {m[f]: v for f, v in line.items() if f in m}


def slug(key):
    import re
    return re.sub(r"[^a-z0-9]+", "-", key.lower()).strip("-")


def main():
    extras = json.loads((ROOT / "public/data/player-extras.json").read_text())
    two = extras.get("twoWay") or {}
    players = {f'{p["pos"]}:{p["n"]}': p for p in json.loads((ROOT / "data/y80/players.json").read_text())}
    pfr = {}
    for r in csv.DictReader(gzip.open(CACHE / "players.csv.gz", "rt")):
        if r.get("pfr_id") and r.get("gsis_id"):
            pfr[r["gsis_id"]] = r["pfr_id"]
    want = {k: pfr.get((players[k].get("nfl") or {}).get("gsis")) for k in two}
    snaps = defaultdict(lambda: [0.0, 0.0])        # (key, season) -> [offence, defence]
    for y in range(2013, so.NOW + 1):
        f = CACHE / f"snap_counts_{y}.csv.gz"
        if not f.exists():
            continue
        for r in csv.DictReader(gzip.open(f, "rt")):
            if r["game_type"] != "REG":
                continue
            for k, pid in want.items():
                if pid and r["pfr_player_id"] == pid:
                    snaps[(k, y)][0] += float(r["offense_snaps"] or 0)
                    snaps[(k, y)][1] += float(r["defense_snaps"] or 0)

    # this season's weekly totals of everyone, to rank the second side in his new position's pool
    season = so.NOW
    tot = defaultdict(lambda: defaultdict(float))
    club_g = defaultdict(set)
    club = {}
    gsis_key = {(p.get("nfl") or {}).get("gsis"): k for k, p in players.items() if (p.get("nfl") or {}).get("gsis")}
    for r in csv.DictReader(gzip.open(CACHE / f"stats_player_week_{season}.csv.gz", "rt")):
        if r["season_type"] != "REG":
            continue
        g = r["player_id"]
        if g not in gsis_key:
            continue
        club_g[r["team"]].add(int(r["week"]))
        club[g] = (int(r["week"]), r["team"]) if g not in club or int(r["week"]) >= club[g][0] else club[g]
        for k, v in r.items():
            if k not in ("player_id", "player_name", "player_display_name", "position", "position_group", "headshot_url", "season", "week",
                         "season_type", "game_id", "team", "opponent_team", "fg_made_list", "fg_missed_list", "fg_blocked_list"):
                tot[g][k] += ts.fnum(v)
    teamg = {t: len(w) for t, w in club_g.items()}

    out = {}
    for key, info in sorted(two.items()):
        main_pos = key.split(":")[0]
        pos2 = info["p"]
        d = json.loads((ROOT / "public/data/nfl/games" / f"{slug(key)}.json").read_text())
        cols = d["cols"]
        reg = [g for g in d["games"] if g[2] == "REG"]
        by = defaultdict(list)
        for g in reg:
            by[g[0]].append(g)
        seasons = {}
        for y, gs in sorted(by.items()):
            o, x = snaps.get((key, y), [0, 0])
            m, s2 = (o, x) if SIDE[main_pos] == "O" else (x, o)
            seasons[str(y)] = {"m": int(m), "x": int(s2), "line": fields(pos2, so.line_of(pos2, gs, cols))}
        rec = {"p": pos2, "l": info["l"], "career": fields(pos2, so.line_of(pos2, reg, cols)), "seasons": seasons}
        # this season's panel numbers
        gsis = (players[key].get("nfl") or {}).get("gsis")
        specs = ts.SPECS.get(pos2)
        if specs and gsis in tot and season in by:
            pool = [g for g, k in gsis_key.items() if k.split(":")[0] == pos2 and g in tot] + [gsis]
            rows = []
            for label, fn, kind, fmt in specs:
                v = fn(tot[gsis])
                if v is None:
                    continue
                vals = []
                for g in pool:
                    w = fn(tot[g])
                    if w is None:
                        continue
                    if kind.startswith(("rate", "low")):
                        _, fld, per = kind.split(":")
                        if tot[g][fld] < float(per) * teamg.get(club[g][1], 0):
                            continue
                    if kind == "count" and w <= 0:
                        continue
                    vals.append(w)
                qualifies = not kind.startswith(("rate", "low")) or tot[gsis][kind.split(":")[1]] >= float(kind.split(":")[2]) * teamg.get(club[gsis][1], 0)
                rk = [ts.rank_of(vals, v, reverse=not kind.startswith("low")), len(vals)] if kind != "none" and qualifies and (kind != "count" or v > 0) else [None, None]
                shown = round(v) if fmt == "n" else round(v, 1) if fmt in ("1", "p") else v
                rows.append([label, shown, *rk])
            if any(r[1] for r in rows):
                rec["now"] = {"season": season, "g": len(by[season]), "s": rows}
        out[key] = rec
    OUT.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False, sort_keys=True) + "\n")
    print(f"two-way: {len(out)} players -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

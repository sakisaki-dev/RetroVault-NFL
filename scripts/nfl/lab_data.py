#!/usr/bin/env python3
"""NFL edition: public/data/nfl/lab.json, the Team Lab's real numbers (matchups, fantasy, salary cap).

    python3 scripts/nfl/lab_data.py

Only the fields the Team Lab shows (data rule: add no data no page shows):
  p[key]   per player on a club with a game in the last two seasons: t club abbreviation, s salary (the game's, from
           data/nfl/roster.json, millions), n games in the sample, f recency-weighted per-game fantasy components
           [pass yds, pass TD, INT, rush yds, rush TD, rec, rec yds, rec TD, fumbles lost, 2-pt conversions],
           d defence per game [sacks, QB hits, passes defended, INT, tackles, TFL, forced fumbles] (defenders only),
           r [targets, carries, sacks taken] per game.
           Weights: his last 12 games (this and last season), each game 0.9 times the one after it.
  teams[T] this season's weighted (last 8 games) per-game team numbers: pf, pa, pyA / ryA (pass / rush yards allowed),
           sk (sacks made), skA (sacks allowed), int (takeaways via INT), and `vs` the opponent factor per position
           (fantasy points allowed to QB / RB / WR / TE against the league mean, shrunk toward 1 for few games).
  dst[T]   one row per played game this season [week, sacks, INT, fumble recoveries, TDs, safeties, blocks, points
           allowed], the team defence's fantasy line.
  cap      the game's cap (150, ten key players).
Deterministic.
"""
import csv
import gzip
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "data" / "nfl-cache"
SEASON = 2026
ABBR = {"Cardinals": "ARI", "Falcons": "ATL", "Ravens": "BAL", "Bills": "BUF", "Panthers": "CAR", "Bears": "CHI", "Bengals": "CIN", "Browns": "CLE", "Cowboys": "DAL", "Broncos": "DEN", "Lions": "DET", "Packers": "GB", "Texans": "HOU", "Colts": "IND", "Jaguars": "JAX", "Chiefs": "KC", "Raiders": "LV", "Chargers": "LAC", "Rams": "LAR", "Dolphins": "MIA", "Vikings": "MIN", "Patriots": "NE", "Saints": "NO", "Giants": "NYG", "Jets": "NYJ", "Eagles": "PHI", "Steelers": "PIT", "49ers": "SF", "Seahawks": "SEA", "Buccaneers": "TB", "Titans": "TEN", "Commanders": "WAS"}
FIX = {"LA": "LAR", "WSH": "WAS", "ARZ": "ARI", "BLT": "BAL", "CLV": "CLE", "HST": "HOU", "SD": "LAC", "STL": "LAR", "OAK": "LV", "JAC": "JAX"}
DECAY = 0.9
# The shared weekly projection (src/utils/projection.ts): a decayed mean over every game he played (regular season, previous seasons
# carried), a game g games back weighing 0.5^(g/4) (half-life 4 games). `x` holds, per QB / RB / WR / TE with a game this or last
# season: the decayed stat vector in the order of `f` below, the decayed targets, carries and pass attempts (the inputs of the
# expected-points term), his career games (regular season) and his playing-time share (above).
HALF_LIFE = 4
# Playing time (the share term of the shared projection): of his club's games since he arrived (his rookie games, or this season's
# first game when he played before), the decayed share (same half-life) in which he took a real part: a QB 10+ attempts, a RB 4+
# carries and targets, a WR / TE 2+ targets. A game he missed or sat out counts 0; a rookie's window starts at his debut, so two
# full games read as 1. A game he missed while listed injured (the week's report says Out or Doubtful, or the roster has him on a
# reserve list: IR, PUP, NFI) is left out of the window altogether, neither 0 nor 1: the availability factor already zeroes those
# games, and a starter back from injury is not read as a backup. A miss with no listing (benched, healthy scratch) still counts 0.
PLAYED = {"QB": ("attempts",), "RB": ("carries", "targets"), "WR": ("targets",), "TE": ("targets",)}
PLAYED_MIN = {"QB": 10, "RB": 4, "WR": 2, "TE": 2}
X_GAMES = 48  # 0.5^(48/4) is under 0.0003: older games cannot move the mean
LAST = 12
F = ["passing_yards", "passing_tds", "passing_interceptions", "rushing_yards", "rushing_tds", "receptions", "receiving_yards", "receiving_tds", "fumbles_lost_total"]
TWO = ["passing_2pt_conversions", "rushing_2pt_conversions", "receiving_2pt_conversions"]
D = ["def_sacks", "def_qb_hits", "def_pass_defended", "def_interceptions", None, "def_tackles_for_loss", "def_fumbles_forced"]


def kick_pts(g, row):
    """A kicker's fantasy points for one game row: 3 / 4 / 5 a field goal by distance, 1 an extra point, -1 a miss."""
    m = lambda *bs: sum(g(row, f"fg_made_{b}") for b in bs)
    miss = sum(g(row, f"fg_missed_{b}") for b in ("0_19", "20_29", "30_39", "40_49", "50_59", "60_")) + max(0, g(row, "pat_att") - g(row, "pat_made"))
    return 3 * m("0_19", "20_29", "30_39") + 4 * m("40_49") + 5 * m("50_59", "60_") + g(row, "pat_made") - miss


def r2(x):
    return round(x, 2) if x != int(x) else int(x)


def abbr(t):
    return FIX.get(t, t)


def main():
    roster = {f"{p['pos']}:{p['name']}": p for p in json.loads((ROOT / "data/nfl/roster.json").read_text())["players"]}
    # kickers (owner, 2026-11-25) are not in the save's roster: their club is players.json's, their salary a rule below
    kick_club = {f"K:{p['n']}": p["team"] for p in json.loads((ROOT / "data/y80/players.json").read_text()) if p["pos"] == "K"}
    out_p = {}
    out_x = {}
    team_games = defaultdict(set)  # club -> {(season, week)} of regular-season games, from every QB / RB / WR / TE log
    for f in sorted((ROOT / "data/nfl/games").glob("*.json")):
        d = json.loads(f.read_text())
        if d["key"].split(":")[0] in PLAYED:
            ti, si, wi = d["cols"].index("team"), d["cols"].index("season"), d["cols"].index("week")
            ty = d["cols"].index("type")
            for row in d["games"]:
                if row[ty] == "REG":
                    team_games[abbr(row[ti])].add((row[si], row[wi]))
    team_games = {k: sorted(v) for k, v in team_games.items()}
    # (gsis) -> {(season, week)} listed injured: this and last season's weekly injury reports and roster statuses (nflverse, data/nfl-cache)
    listed = defaultdict(set)
    for y in (SEASON - 1, SEASON):
        p_inj, p_ros = CACHE / f"injuries_{y}.csv", CACHE / f"roster_{y}.csv"
        if p_inj.exists():
            for r in csv.DictReader(open(p_inj)):
                if r["game_type"] == "REG" and r["report_status"] in ("Out", "Doubtful") and r["week"]:
                    listed[r["gsis_id"]].add((y, int(r["week"])))
        if p_ros.exists():
            for r in csv.DictReader(open(p_ros)):
                if r["game_type"] == "REG" and r["status"] == "RES" and r["week"]:
                    listed[r["gsis_id"]].add((y, int(r["week"])))
    gsis_of = {f"{p['pos']}:{p['n']}": (p.get("nfl") or {}).get("gsis") for p in json.loads((ROOT / "data/y80/players.json").read_text())}
    allowed = defaultdict(lambda: defaultdict(list))  # (opp team) -> pos -> [(week, ppr pts)]
    for f in sorted((ROOT / "data/nfl/games").glob("*.json")):
        d = json.loads(f.read_text())
        key = d["key"]
        pos = key.split(":")[0]
        cols = d["cols"]
        ix = {c: i for i, c in enumerate(cols)}
        games = sorted(d["games"], key=lambda g: (g[0], g[1]))
        g = lambda row, c: (row[ix[c]] or 0) if c in ix else 0
        if pos in ("QB", "RB", "WR", "TE"):
            for row in games:
                if row[0] == SEASON and row[2] == "REG":
                    byw = allowed[abbr(row[4])][pos]
                    byw.append((row[1], key, g(row, "fantasy_points_ppr")))
        if pos == "K":
            for row in games:
                if row[0] == SEASON and row[2] == "REG":
                    allowed[abbr(row[4])]["K"].append((row[1], key, kick_pts(g, row)))
            club = kick_club.get(key)
            if not club or club == "FA" or not games or games[-1][0] < SEASON - 1:
                continue
            recent = [r for r in games if r[0] >= SEASON - 1][-LAST:]
            ws = [DECAY ** k for k in range(len(recent) - 1, -1, -1)]
            kp = sum(w * kick_pts(g, r) for w, r in zip(ws, recent)) / sum(ws)
            out_p[key] = {"t": abbr(ABBR.get(club, club)), "s": 0, "n": len(recent), "f": [0] * 10, "r": [0, 0, 0], "kp": r2(round(kp, 2))}
            continue
        if pos in ("QB", "RB", "WR", "TE"):
            reg = [r for r in games if r[2] == "REG"]
            if reg and reg[-1][0] >= SEASON - 1:
                last = reg[-X_GAMES:]
                xw = [0.5 ** (k / HALF_LIFE) for k in range(len(last) - 1, -1, -1)]
                xt = sum(xw)
                cols_x = [lambda r, c=c: g(r, c) for c in F] + [lambda r: sum(g(r, c) for c in TWO), lambda r: g(r, "targets"), lambda r: g(r, "carries"), lambda r: g(r, "attempts")]
                vec = [r2(round(sum(w * fn(r) for w, r in zip(xw, last)) / xt, 3)) for fn in cols_x]
                att = {(r[0], r[1]) for r in reg if sum(g(r, c) for c in PLAYED[pos]) >= PLAYED_MIN[pos]}
                tm = abbr(reg[-1][3])
                ls = reg[-1][0]
                start = (ls, 1) if any(r[0] < ls for r in reg) else min((r[0], r[1]) for r in reg if r[0] == ls)
                out = listed.get(gsis_of.get(key) or "", set())
                gs = [w for w in team_games.get(tm, []) if w >= start and (w in att or w not in out)][-X_GAMES:]
                sw = [0.5 ** (k / HALF_LIFE) for k in range(len(gs) - 1, -1, -1)]
                share = sum(w for w, gm in zip(sw, gs) if gm in att) / sum(sw) if gs else 1
                out_x[key] = vec + [len(reg), r2(round(share, 3))]
        ro = roster.get(key)
        if not ro or ro["club"] == "FA" or not games or games[-1][0] < SEASON - 1:
            continue
        recent = [r for r in games if r[0] >= SEASON - 1][-LAST:]
        if not recent:
            continue
        ws = [DECAY ** k for k in range(len(recent) - 1, -1, -1)]
        tot = sum(ws)
        avg = lambda fn: sum(w * fn(r) for w, r in zip(ws, recent)) / tot
        f_ = [r2(round(avg(lambda r, c=c: g(r, c)), 2)) for c in F]
        f_.insert(9, r2(round(avg(lambda r: sum(g(r, c) for c in TWO)), 3)))
        d_ = [r2(round(avg(lambda r, c=c: g(r, c) if c else g(r, "def_tackles_solo") + g(r, "def_tackle_assists")), 2)) for c in D]
        entry = {"t": abbr(ABBR.get(ro["club"], ro["club"])), "s": ro["salary"], "n": len(recent), "f": f_, "r": [r2(round(avg(lambda r: g(r, "targets")), 2)), r2(round(avg(lambda r: g(r, "carries")), 2)), r2(round(avg(lambda r: g(r, "sacks_suffered")), 3))]}
        if pos in ("LB", "DB", "DL") or any(d_):
            entry["d"] = d_
        out_p[key] = entry

    # team numbers from stats_team + final scores
    scores = {}
    for r in csv.DictReader(gzip.open(CACHE / "games.csv.gz", "rt")):
        if r["season"] == str(SEASON) and r["home_score"] not in ("", "NA"):
            scores[r["game_id"]] = (abbr(r["home_team"]), float(r["home_score"]), abbr(r["away_team"]), float(r["away_score"]))
    rows = [r for r in csv.DictReader(gzip.open(CACHE / f"stats_team_week_{SEASON}.csv.gz", "rt")) if r["season_type"] == "REG"]
    rows.sort(key=lambda r: int(r["week"]))
    by_team = defaultdict(list)
    by_opp = defaultdict(list)
    for r in rows:
        r["team"], r["opponent_team"] = abbr(r["team"]), abbr(r["opponent_team"])
        by_team[r["team"]].append(r)
        by_opp[r["opponent_team"]].append(r)
    num = lambda r, c: float(r[c] or 0)

    def pa(r):
        s = scores.get(r["game_id"])
        if not s:
            return None
        return s[3] if s[0] == r["team"] else s[1]

    def pf(r):
        s = scores.get(r["game_id"])
        if not s:
            return None
        return s[1] if s[0] == r["team"] else s[3]

    teams, dst = {}, {}
    for t, rs in sorted(by_team.items()):
        last = rs[-8:]
        n = len(last)
        mean = lambda fn: round(sum(fn(r) for r in last) / n, 2)
        opp_rows = [o for o in by_opp[t]][-8:]
        m_o = lambda c: round(sum(num(o, c) for o in opp_rows) / len(opp_rows), 2) if opp_rows else 0
        teams[t] = {"g": len(rs), "pf": mean(lambda r: pf(r) or 0), "pa": mean(lambda r: pa(r) or 0), "pyA": m_o("passing_yards"), "ryA": m_o("rushing_yards"), "sk": mean(lambda r: num(r, "def_sacks")), "skA": mean(lambda r: num(r, "sacks_suffered")), "int": mean(lambda r: num(r, "def_interceptions"))}
        dst[t] = [[int(r["week"]), int(num(r, "def_sacks")), int(num(r, "def_interceptions")), int(num(r, "fumble_recovery_opp")), int(num(r, "def_tds") + num(r, "fumble_recovery_tds")), int(num(r, "def_safeties")), int(num(r, "def_fg_blocks") + num(r, "def_punt_blocks") + num(r, "def_pat_blocks")), int(pa(r) if pa(r) is not None else 0)] for r in rs]
    # opponent factors: PPR points allowed per game to a position's players, against the league mean
    per = {}  # team -> pos -> per-week totals
    for t, pos_d in allowed.items():
        for pos, lst in pos_d.items():
            wk = defaultdict(float)
            for w, _k, pts in lst:
                wk[w] += pts
            per.setdefault(t, {})[pos] = [wk[w] for w in sorted(wk)][-8:]
    # a kicker's salary (the save has none for him): 2 to 6 by his rank among the kickers' weighted points per game
    ks = sorted((v["kp"], k) for k, v in out_p.items() if k.startswith("K:"))
    for i, (_, k) in enumerate(ks):
        out_p[k]["s"] = 2 + round(4 * i / max(1, len(ks) - 1))
    for pos in ("QB", "RB", "WR", "TE", "K"):
        vals = [sum(per[t][pos]) / len(per[t][pos]) for t in per if per[t].get(pos)]
        league = sum(vals) / len(vals)
        for t in per:
            xs = per[t].get(pos) or []
            if t in teams and xs:
                raw = (sum(xs) / len(xs)) / league
                teams[t].setdefault("vs", {})[pos] = round((len(xs) * raw + 4) / (len(xs) + 4), 3)
    dest = ROOT / "public/data/nfl/lab.json"
    dest.write_text(json.dumps({"season": SEASON, "cap": 150, "teams": teams, "dst": dst, "p": dict(sorted(out_p.items())), "x": dict(sorted(out_x.items()))}, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"lab data: {len(out_p)} players, {len(teams)} teams, {dest.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()

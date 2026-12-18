#!/usr/bin/env python3
"""NFL edition demo: real careers for every matched save player, in Retro Vault's own data shapes.

    python3 scripts/nfl/build_players.py

Inputs: data/nfl/roster.json (scripts/nfl/match.py), data/nfl/awards.json (scripts/nfl/fetch_awards.py) and the nflverse
cache (scripts/nfl/fetch.py). Writes, in the formats the existing rebuild reads:
  data/y80/players.json   career lines (regular season) in Retro Vault keys, awards, rings, current club
  data/y80/stints.json    exact club stints from the games he played (no inference), rings per stint
  data/nfl/games/         per-player game logs (regular season and playoffs), for the game-by-game pages
  data/nfl/careers.json   per player per season lines (regular season, playoffs apart), for the career graphs

Rules (owner defaults, 2026-11-23): career totals are regular season (playoffs shown apart); his current club is the
real one (the latest week he appears on a roster or in a game this season; none = free agent); a ring = he played for
the Super Bowl winner in that Super Bowl, or was on its roster that season and played for it; awards from Wikipedia
by name, season and club; OL "blocks" = starts (50%+ of the offense's snaps, 2013 on, when snap counts exist).
"""
import csv
import gzip
import json
import os
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import classics as classics_mod  # noqa: E402
from fetch_nicknames_lead import junk as nick_junk, clean_nick  # noqa: E402
CACHE = ROOT / "data" / "nfl-cache"
NFL = ROOT / "data" / "nfl"
Y80 = ROOT / "data" / "y80"
FIRST, LAST = 1999, 2026
LEGEND_MIN_GAMES = 16  # beyond the save: every player who debuted 1999 or later with this many career games, or any award
SNAPS_FROM = 2013       # offensive linemen have no weekly stat lines: their games come from snap counts, which start here
# Hall of Famers who debuted before 1999 (data only from 1999 on, so their lines are partial, nfl.partial = true): off until
# the owner decides. Set RV_INCLUDE_PRE1999_HOF=1 (needs data/nfl/hof.json)
INCLUDE_PRE1999_HOF = os.environ.get("RV_INCLUDE_PRE1999_HOF", "1") != "0"  # owner: "partial stats is fine" (on); 0 turns it off
# nflverse position -> Retro Vault position group (the save's, as scripts/nfl/match.py)
RV_POS = {"QB": "QB", "RB": "RB", "FB": "RB", "HB": "RB", "WR": "WR", "TE": "TE", "OL": "OL", "T": "OL", "G": "OL", "C": "OL",
          "OT": "OL", "OG": "OL", "DL": "DL", "DE": "DL", "DT": "DL", "NT": "DL", "LB": "LB", "ILB": "LB", "OLB": "LB",
          "MLB": "LB", "DB": "DB", "CB": "DB", "S": "DB", "SS": "DB", "FS": "DB", "K": "K"}

ABBR = {"BUF": "Bills", "MIA": "Dolphins", "NE": "Patriots", "NYJ": "Jets", "DEN": "Broncos", "KC": "Chiefs",
        "LAC": "Chargers", "SD": "Chargers", "LV": "Raiders", "OAK": "Raiders", "BAL": "Ravens", "CIN": "Bengals",
        "CLE": "Browns", "PIT": "Steelers", "HOU": "Texans", "IND": "Colts", "JAX": "Jaguars", "JAC": "Jaguars",
        "TEN": "Titans", "DAL": "Cowboys", "NYG": "Giants", "PHI": "Eagles", "WAS": "Commanders", "ARI": "Cardinals",
        "LA": "Rams", "LAR": "Rams", "STL": "Rams", "SF": "49ers", "SEA": "Seahawks", "CHI": "Bears", "DET": "Lions",
        "GB": "Packers", "MIN": "Vikings", "ATL": "Falcons", "CAR": "Panthers", "NO": "Saints", "TB": "Buccaneers"}

# Retro Vault career keys per position, from nflverse weekly columns
def n(r, k):
    try:
        return float(r.get(k) or 0)
    except ValueError:
        return 0.0


def cv(r, col):
    """One column, or the sum of several (a tuple): the kicker's distance bands."""
    return sum(n(r, c) for c in col) if isinstance(col, tuple) else n(r, col)


# Kickers (owner, 2026-11-25: "just kickers"): field goals made / attempted overall and by distance (0-39, 40-49, 50+), extra
# points, the longest. nflverse has no kickoff columns, so touchbacks are skipped. Attempts by band = made + missed there.
KB39 = ("0_19", "20_29", "30_39")
KB49 = ("40_49",)
KB50 = ("50_59", "60_")
K_FIELDS = {"fgm": "fg_made", "fga": "fg_att",
            "fgm39": tuple(f"fg_made_{b}" for b in KB39), "fga39": tuple(f"fg_{m}_{b}" for b in KB39 for m in ("made", "missed")),
            "fgm49": tuple(f"fg_made_{b}" for b in KB49), "fga49": tuple(f"fg_{m}_{b}" for b in KB49 for m in ("made", "missed")),
            "fgm50": tuple(f"fg_made_{b}" for b in KB50), "fga50": tuple(f"fg_{m}_{b}" for b in KB50 for m in ("made", "missed")),
            "xpm": "pat_made", "xpa": "pat_att"}
K_PARTIAL_MIN_GAMES = 64   # a kicker who debuted before 1999 needs this many regular-season games in the data to join (partial career)
K_LOG = ["fg_made", "fg_att", "fg_long", "pat_made", "pat_att"] + [f"fg_{m}_{b}" for b in KB39 + KB49 + KB50 for m in ("made", "missed")]


FIELDS = {
    "QB": {"att": "attempts", "cmp": "completions", "yds": "passing_yards", "td": "passing_tds",
           "int": "passing_interceptions", "sck": "sacks_suffered", "ratt": "carries", "ryds": "rushing_yards",
           "rtd": "rushing_tds"},
    "RB": {"ratt": "carries", "ryds": "rushing_yards", "rtd": "rushing_tds", "fum": "fumbles_lost_total",
           "rec": "receptions", "recyds": "receiving_yards", "rectd": "receiving_tds"},
    "WR": {"rec": "receptions", "yds": "receiving_yards", "td": "receiving_tds", "fum": "fumbles_lost_total"},
    "TE": {"rec": "receptions", "yds": "receiving_yards", "td": "receiving_tds", "fum": "fumbles_lost_total"},
    "OL": {},
    "LB": {"tkl": None, "int": "def_interceptions", "sck": "def_sacks", "ff": "def_fumbles_forced"},
    "DB": {"tkl": None, "int": "def_interceptions", "sck": "def_sacks", "ff": "def_fumbles_forced"},
    "DL": {"tkl": None, "int": "def_interceptions", "sck": "def_sacks", "ff": "def_fumbles_forced"},
    "K": K_FIELDS,
}
# the game log keeps every column a page shows (game-by-game, fantasy, advanced) and nothing else
LOG = ["completions", "attempts", "passing_yards", "passing_tds", "passing_interceptions", "sacks_suffered",
       "passing_epa", "passing_cpoe", "carries", "rushing_yards", "rushing_tds", "rushing_epa", "receptions", "targets",
       "receiving_yards", "receiving_tds", "receiving_air_yards", "receiving_yards_after_catch", "receiving_epa",
       "target_share", "air_yards_share", "wopr", "fumbles_lost_total", "def_tackles_solo", "def_tackle_assists",
       "def_tackles_for_loss", "def_sacks", "def_qb_hits", "def_interceptions", "def_pass_defended",
       "def_fumbles_forced", "def_tds", "passing_2pt_conversions", "rushing_2pt_conversions",
       "receiving_2pt_conversions", "special_teams_tds", "fantasy_points", "fantasy_points_ppr",
       "punt_returns", "punt_return_yards", "kickoff_returns", "kickoff_return_yards"]


# Skill-trait stats that nflverse only carries in some seasons (targets: 1999-2002 and 2009 on; tackles for loss: 1999-2002 and
# 2012 on; passes defended: every season). A career total of them counts only the seasons the league recorded them, next to
# the exposure in those same seasons (receptions with targets, games with tackles for loss), so a rate is never diluted by
# years the source left blank: catch rate = tgr / tgt, TFL per game = tfl / tflg, passes defended per game = pd / pdg.
# A player with none of those seasons gets None (a blank cell: skipped, never a zero).
COVER_COLS = {"tgt": "targets", "tfl": "def_tackles_for_loss", "pd": "def_pass_defended"}
COVER_MIN_ROWS = 1000   # a season has the stat when at least this many player-weeks carry it


def covered_seasons():
    cov = {k: set() for k in COVER_COLS}
    for y in range(FIRST, LAST + 1):
        cnt = {k: 0 for k in COVER_COLS}
        for r in rows(f"stats_player_week_{y}.csv.gz"):
            for k, c in COVER_COLS.items():
                if n(r, c) > 0:
                    cnt[k] += 1
        for k in COVER_COLS:
            if cnt[k] >= COVER_MIN_ROWS:
                cov[k].add(y)
    return cov


def trait_extras(pos, rows_, cov, starts=0):
    """The windowed skill-trait totals of one player over weekly rows (regular season). `starts` (offensive linemen): his starts
    since SNAPS_FROM, the exposure of his penalties (nflverse has no sacks or pressures allowed, but it does count penalties)."""
    out = {}
    if pos == "OL":
        out["pen"], out["penst"] = (int(sum(n(r, "penalties") for r in rows_ if int(r["season"]) >= SNAPS_FROM)), starts) if starts > 0 else (None, None)
    if pos in ("WR", "TE", "RB"):
        w = [r for r in rows_ if int(r["season"]) in cov["tgt"]]
        t = int(sum(n(r, "targets") for r in w))
        out["tgt"], out["tgr"] = (t, int(sum(n(r, "receptions") for r in w))) if t > 0 else (None, None)
    if pos in ("LB", "DL"):
        w = [r for r in rows_ if int(r["season"]) in cov["tfl"]]
        out["tfl"], out["tflg"] = (int(sum(n(r, "def_tackles_for_loss") for r in w)), len(w)) if w else (None, None)
    if pos == "DB":
        w = [r for r in rows_ if int(r["season"]) in cov["pd"]]
        out["pd"], out["pdg"] = (int(sum(n(r, "def_pass_defended") for r in w)), len(w)) if w else (None, None)
    return out


# Two-way players (owner: "travis hunter plays wr and cb so how does that work", "wr/cb pls"). A rule, no names: a player is
# two-way when in one regular season he took at least TW_MIN_SNAPS offensive AND defensive snaps and each side was at least
# TW_MIN_SHARE of his offence + defence snaps (nflverse snap counts, 2013 on). It catches Travis Hunter (WR/CB), Patrick Ricard
# (FB/DT 2019), Scott Matlock (DT/FB 2024) and nobody else; a lineman who lines up in the backfield for a few plays does not.
# His other position is the one he is listed at on the other side of the ball (weekly stat lines, else snap counts), most games first.
TW_MIN_SNAPS, TW_MIN_SHARE = 100, 0.2
SIDE = {"QB": "O", "RB": "O", "WR": "O", "TE": "O", "OL": "O", "LB": "D", "DB": "D", "DL": "D"}
# nflverse position -> (site position group, label shown after the slash)
POS2 = {"CB": ("DB", "CB"), "DB": ("DB", "CB"), "S": ("DB", "S"), "SS": ("DB", "S"), "FS": ("DB", "S"),
        "LB": ("LB", "LB"), "OLB": ("LB", "LB"), "ILB": ("LB", "LB"), "MLB": ("LB", "LB"),
        "DL": ("DL", "DL"), "DT": ("DL", "DL"), "DE": ("DL", "DL"), "NT": ("DL", "DL"), "EDGE": ("DL", "DL"),
        "RB": ("RB", "RB"), "FB": ("RB", "RB"), "HB": ("RB", "RB"), "WR": ("WR", "WR"), "TE": ("TE", "TE"), "QB": ("QB", "QB")}


def other_side(pos2, rows_, cov):
    """A two-way player's stat line at his other position over weekly rows (regular season): that position's FIELDS plus its
    skill-trait extras (passes defended for a back, tackles for loss for a linebacker)."""
    out = {}
    for key, col in FIELDS[pos2].items():
        out[key] = int(sum(n(r, "def_tackles_solo") + n(r, "def_tackle_assists") for r in rows_)) if key == "tkl" else \
            int(round(sum(cv(r, col) for r in rows_)))
    out.update(trait_extras(pos2, rows_, cov, 0))
    return out


def two_way(pos, off_def_by_season, listed):
    """(pos2 group, label) for a player with a real season on both sides of the ball, else None. `listed`: Counter of
    nflverse positions he was listed at (weekly lines and snap counts)."""
    if not any(o >= TW_MIN_SNAPS and d >= TW_MIN_SNAPS and min(o, d) / (o + d) >= TW_MIN_SHARE for o, d in off_def_by_season.values()):
        return None
    other = [(c, q) for q, c in sorted(listed.items(), key=lambda kv: (-kv[1], kv[0])) if q in POS2 and SIDE.get(POS2[q][0]) != SIDE.get(pos)]
    return POS2[other[0][1]] if other else None


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", " ", s.replace(".", " "))
    return re.sub(r"[^a-z]", "", s)


def normk(s: str) -> str:
    """Name identity that keeps Jr./Sr./II (Marvin Harrison and Marvin Harrison Jr. are different names)."""
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def rows(name):
    p = CACHE / name
    if not p.exists():
        return []
    op = gzip.open if name.endswith(".gz") else open
    with op(p, "rt", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def legend_rows(roster, awards):
    """Every player who debuted 1999 or later (complete careers in the data) with LEGEND_MIN_GAMES regular-season games
    or any Wikipedia award, beyond the save's players: roster rows in match.py's shape (uid "l<gsis digits>").
    Offensive linemen have no weekly stat lines, so only those who debuted when snap counts exist (2013) qualify."""
    have = {p.get("gsis") for p in roster}
    nv = {r["gsis_id"]: r for r in rows("players.csv.gz") if r["gsis_id"]}
    gsis_of = {r["pfr_id"]: g for g, r in nv.items() if r["pfr_id"]}
    games = defaultdict(set)                       # gsis -> {(season, game_id)} regular season
    first = {}                                     # gsis -> first season with any game
    seasons_team = defaultdict(lambda: defaultdict(set))   # gsis -> season -> {club abbr}
    last_game = {}                                 # gsis -> (season, week, team)
    for y in range(FIRST, LAST + 1):
        p = CACHE / f"stats_player_week_{y}.csv.gz"
        if not p.exists():
            continue
        with gzip.open(p, "rt", encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                pid = r["player_id"]
                first.setdefault(pid, y)
                seasons_team[pid][y].add(r["team"])
                if r["season_type"] == "REG":
                    games[pid].add((y, r["game_id"]))
                    w = int(r["week"] or 0)
                    if (y, w) >= last_game.get(pid, (0, 0, ""))[:2]:
                        last_game[pid] = (y, w, r["team"])
        sp = CACHE / f"snap_counts_{y}.csv.gz"
        if sp.exists():
            with gzip.open(sp, "rt", encoding="utf-8") as fh:
                for r in csv.DictReader(fh):
                    pid = gsis_of.get(r["pfr_player_id"])
                    if not pid or n(r, "offense_snaps") + n(r, "defense_snaps") + n(r, "st_snaps") <= 0:
                        continue
                    first.setdefault(pid, y)
                    seasons_team[pid][y].add(r["team"])
                    if r["game_type"] == "REG":
                        games[pid].add((y, r["game_id"]))
                        w = int(r["week"] or 0)
                        if (y, w) >= last_game.get(pid, (0, 0, ""))[:2]:
                            last_game[pid] = (y, w, r["team"])
    hof_names = set()
    hp = NFL / "hof.json"
    if INCLUDE_PRE1999_HOF and hp.exists():
        hof_names = {norm(e["name"]) for e in json.loads(hp.read_text())["inductees"] if e.get("role") == "player"}
    award_by = defaultdict(list)
    for k, lst in awards["awards"].items():
        for a in lst:
            if a["season"] >= FIRST:
                award_by[norm(a["player"])].append((a["season"], a["team"]))

    def num(v):
        try:
            return int(v)
        except (TypeError, ValueError):
            return None

    out = []
    for pid, r in nv.items():
        if pid in have or pid not in first:
            continue
        pos = RV_POS.get(r["position"])
        if not pos:
            continue
        fy, rk, dy = first[pid], num(r["rookie_season"]), num(r["draft_year"])
        awarded = any(a[0] in seasons_team[pid] and any(ABBR.get(t, t) == a[1] for t in seasons_team[pid][a[0]])
                      for a in award_by.get(norm(r["display_name"]), []))
        early = bool(rk and 1988 <= rk <= 1998 or dy and 1988 <= dy <= 1998 or fy <= 2000 and not ((rk or 0) >= 1999 or (dy or 0) >= 1999))
        partial = False
        if early:
            # debuted before 1999: a partial (1999-on) career. Only with INCLUDE_PRE1999_HOF, and only real Hall of Famers.
            # a real Hall of Famer, or someone with a Wikipedia award in 1999 or later
            # kickers (owner, 2026-11-25) with 4+ seasons of games in the data join the same way (Vinatieri debuted in 1996)
            long_k = pos == "K" and len(games.get(pid, ())) >= K_PARTIAL_MIN_GAMES
            if not (INCLUDE_PRE1999_HOF and (norm(r["display_name"]) in hof_names or awarded or long_k) and (rk or 0) < 1999 and (games.get(pid) or awarded)):
                continue
            partial = True
        debut = rk if rk and rk >= 1999 else fy
        if pos == "OL" and (debut < SNAPS_FROM or partial):
            continue
        g = len(games.get(pid, ()))
        if g < LEGEND_MIN_GAMES and not awarded and not partial:
            continue
        lg = last_game.get(pid)
        club = ABBR.get(lg[2], lg[2]) if lg else "FA"
        dob = r["birth_date"]
        spos = {"CB": "CB", "S": "S", "SS": "S", "FS": "S"}.get(r["position"], pos)
        out.append({"uid": "l" + re.sub(r"\D", "", pid), "name": r["display_name"], "pos": pos, "spos": spos, "club": club,
                    "number": r["jersey_number"] or None, "age": None, "dob": dob, "rookie": str(debut),
                    "height": inches(r["height"]), "weight": num(r["weight"]), "salary": None, "contract": None,
                    "sprites": 0, "match": "legend", "gsis": pid, "pfr": r["pfr_id"], "espn": r["espn_id"],
                    "nv_name": r["display_name"], "nv_pos": r["position"], "nv_height": inches(r["height"]),
                    "nv_weight": num(r["weight"]), "draft": [r["draft_year"], r["draft_round"], r["draft_pick"], r["draft_team"]],
                    "legend": True, "partial": partial, "debut": (rk if rk and rk not in (1974, 1987) else dy) if partial else None, "games": g, "lastSeason": lg[0] if lg else None})
    out.sort(key=lambda p: (-p["games"], p["gsis"]))
    return out


def inches(h):
    m = re.match(r"(\d+)'\s*(\d+)", str(h or ""))
    if m:
        return int(m.group(1)) * 12 + int(m.group(2))
    try:
        return int(float(h))
    except (TypeError, ValueError):
        return None


def apply_nicknames(players):
    """players.json `nick`: data/nfl/nicknames.json (nfl-wiki: players[] with nicknames, position, teams, era_hint), matched by
    normalised name. Namesakes: the position when the entry has one, then a club he played for (stints) or the era hint
    overlapping his seasons, then the one with the most games. Plus data/nfl/nicknames_infobox.json {gsis: {best, all}} (his own
    page's infobox and lead, scripts/nfl/fetch_nicknames_lead.py). With several attested, the best-known is picked (rule below)."""
    path = NFL / "nicknames.json"
    stints = json.loads((Y80 / "stints.json").read_text()) if (Y80 / "stints.json").exists() else {}
    by = defaultdict(list)
    for p in players:
        by[norm(p["n"].split(" (")[0])].append(p)

    def span(p):
        runs = (stints.get(p["n"]) or {}).get("stints", [])
        return min((r["from"] for r in runs), default=0), max((r["to"] for r in runs), default=0), {r["team"] for r in runs}

    given = 0
    listed = defaultdict(list)
    entries = json.loads(path.read_text()).get("players", []) if path.exists() else []
    for e in entries:
        cands = [p for p in by.get(norm(e["name"]), []) if p["g"] > 0]
        pos = e.get("position")
        if pos:
            g = RV_POS.get(pos.split(",")[0].split("/")[0].strip().upper())
            fit = [p for p in cands if p["pos"] == g]
            cands = fit or ([] if g and len(cands) > 1 else cands)
        if len(cands) > 1:
            teams = set(e.get("teams") or [])
            yrs = (e.get("era_hint") or {}).get("years")
            def score(p):
                lo, hi, clubs = span(p)
                return ((1 if teams & clubs else 0) + (1 if yrs and lo <= yrs[1] and hi >= yrs[0] else 0), p["g"])
            cands = [max(cands, key=score)]
        # junk (own name, diminutive, club, generic, over-long, another person's full name) is not a nickname
        if cands:
            for x in map(clean_nick, e.get("nicknames") or []):
                if not nick_junk(x, cands[0]["n"]) and x not in listed[id(cands[0])]:
                    listed[id(cands[0])].append(x)
    lead = NFL / "nicknames_infobox.json"
    own = json.loads(lead.read_text()) if lead.exists() else {}

    def fold(x):
        return re.sub(r"[^a-z0-9]+", "", x.lower())

    # BEST-KNOWN RULE (deterministic, real data only): among the nicknames attested for one player take (1) one that both
    # his own Wikipedia page (infobox / lead; ranked infobox+lead, infobox, lead, then most lead mentions) and a Wikipedia
    # list page give; else (2) his page's best-ranked one; else (3) the first the list pages give.
    for p in players:
        page = own.get((p.get("nfl") or {}).get("gsis"))
        pn = [[clean_nick(x[0])] + x[1:] for x in (page["all"] if page else []) if not nick_junk(clean_nick(x[0]), p["n"])]
        ln = listed.get(id(p), [])
        lf = {fold(y) for y in ln}
        def core(x):
            return re.sub(r"^the", "", fold(x))

        def agrees(a, b):  # same nickname, or one is the other plus a word ("Flash" / "Flash Gordon")
            a, b = core(a), core(b)
            return bool(a and b and (a == b or (min(len(a), len(b)) >= 3 and (a in b or b in a))))

        pick = None
        for x in pn:  # page order is already the rank order
            m = next((y for y in ln if agrees(x[0], y)), None)
            if m:
                pick = max((x[0], m), key=lambda s: len(core(s)))  # the more specific wording of the two
                break
        pick = pick or (pn[0][0] if pn else None) or (ln[0] if ln else None)
        if pick:
            p["nick"] = clean_nick(pick)  # trailing punctuation off, leading "the" -> "The"
            given += 1
    print(f"nicknames: {given} players")


def main():
    roster = json.loads((NFL / "roster.json").read_text())["players"]
    awards = json.loads((NFL / "awards.json").read_text())
    legends = legend_rows(roster, awards)
    # pre-1999 careers from Wikipedia (scripts/nfl/fetch_classics.py): the full career replaces a partial (1999-on) line, and
    # players with no weekly data at all join as career-only rows (after the others, so none takes a name from a player already here)
    cl = classics_mod.load()
    for p in legends:
        e = cl["partial"].get((norm(p["name"]), p["pos"])) if p.get("partial") else None
        if e:
            p["classic"] = e
    legends = legends + classics_mod.new_rows(cl["new"])
    print(f"{len(legends)} retired and past players beyond the save (debut {FIRST}+, {LEGEND_MIN_GAMES}+ games or an award)")
    save_n = len(roster)
    allp = roster + legends
    want = {p["gsis"]: p for p in allp if p.get("gsis")}
    by_pfr = {p["pfr"]: p for p in allp if p.get("pfr")}

    # names: some Retro Vault data (stints, banner teams, franchises in player-extras) is keyed by the bare name, so
    # two players with one full name clash even at different positions (Justin Jefferson WR / LB). Jr./Sr./II differ
    # already (normk keeps them). The best-known keeps the plain name; the others carry an internal "(POS, club)"
    # tag that the site strips for display (displayName()).
    base = defaultdict(list)
    for p in roster:
        base[normk(p["name"])].append(p)
    for ps in base.values():
        for p in ps:
            if len(ps) == 1:
                p["display"] = p["name"]
            else:
                clash = sum(1 for q in ps if q["club"] == p["club"] and q["pos"] == p["pos"]) > 1
                tag = f"{p['pos']}, {p['club']}" if not clash else f"{p['pos']}, {p['club']} {p['uid'][-3:]}"
                p["display"] = f"{p['name']} ({tag})"
            p["key"] = f"{p['pos']}:{p['display']}"

    games = {r["game_id"]: r for r in rows("games.csv.gz")}
    sb = {int(g["season"]): g for g in games.values() if g["game_type"] == "SB" and g["home_score"]}
    champ_name = {c["season"]: c["winner"] for c in awards["champions"]}   # every Super Bowl winner since 1966, by club nickname
    champ = {y: (g["home_team"] if int(g["home_score"]) > int(g["away_score"]) else g["away_team"]) for y, g in sb.items()}

    logs = defaultdict(list)          # gsis -> game rows
    played = defaultdict(set)         # gsis -> {(season, game_id)}
    team_games = defaultdict(lambda: defaultdict(int))  # gsis -> (season, club) -> games
    kick_rates = {}                   # season -> {"fg": {band: [made, attempts]}, "xp": [made, attempts]}, every kicker
    starts = defaultdict(int)         # OL starts
    starts_y = defaultdict(lambda: defaultdict(int))  # OL starts by season
    od_y = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))   # gsis -> season -> [offence, defence snaps] (regular season)
    listed = defaultdict(lambda: defaultdict(int))                # gsis -> nflverse position -> weekly lines + snap rows
    for y in range(FIRST, LAST + 1):
        for r in rows(f"stats_player_week_{y}.csv.gz"):
            pid = r["player_id"]
            if r["position"] == "K" and r["season_type"] == "REG":   # the league's field goal and extra point rates by season: kicker_rating's baseline
                kr = kick_rates.setdefault(y, {"fg": {}, "xp": [0, 0]})
                for b in KB39 + KB49 + KB50:
                    cell = kr["fg"].setdefault(b, [0, 0])
                    cell[0] += int(n(r, f"fg_made_{b}"))
                    cell[1] += int(n(r, f"fg_made_{b}") + n(r, f"fg_missed_{b}"))
                kr["xp"][0] += int(n(r, "pat_made"))
                kr["xp"][1] += int(n(r, "pat_att"))
            if pid not in want:
                continue
            logs[pid].append(r)
            played[pid].add((y, r["game_id"]))
            if r["season_type"] == "REG" and r.get("position"):
                listed[pid][r["position"]] += 1
        for r in rows(f"snap_counts_{y}.csv.gz"):
            p = by_pfr.get(r["pfr_player_id"])
            if not p or not p.get("gsis"):
                continue
            snaps = n(r, "offense_snaps") + n(r, "defense_snaps") + n(r, "st_snaps")
            if snaps <= 0:
                continue
            pid = p["gsis"]
            gid = r["game_id"]
            if r["game_type"] == "REG":
                od_y[pid][y][0] += n(r, "offense_snaps")
                od_y[pid][y][1] += n(r, "defense_snaps")
                if r.get("position"):
                    listed[pid][r["position"]] += 1
            if (y, gid) not in played[pid]:
                played[pid].add((y, gid))
                # a game with snaps and no stat line (an OL, a quiet day): an empty log row keeps games and clubs true
                g = games.get(gid, {})
                logs[pid].append({"season": str(y), "week": r["week"], "season_type": "REG" if r["game_type"] == "REG" else "POST",
                                  "game_id": gid, "team": r["team"], "opponent_team": r["opponent"]})
            if r["game_type"] == "REG" and n(r, "offense_pct") >= 0.5:
                starts[pid] += 1
                starts_y[pid][y] += 1

    for ps in base.values():
        if len(ps) > 1:
            top = max(ps, key=lambda q: len(logs.get(q.get("gsis"), [])))
            if logs.get(top.get("gsis")):
                top["display"] = top["name"]
                top["key"] = f"{top['pos']}:{top['name']}"
    # past players: the plain name unless a save player (or a better-known namesake) has it; stable keys for the save's
    taken = {normk(p["name"]) for p in roster}
    used = {p["display"] for p in roster}
    for p in legends:  # most career games first
        if normk(p["name"]) not in taken and p["name"] not in used:
            p["display"] = p["name"]
            taken.add(normk(p["name"]))
        else:
            tag = f"{p['pos']}, {p['club']}"
            p["display"] = f"{p['name']} ({tag})"
            if p["display"] in used:
                p["display"] = f"{p['name']} ({tag} {p['uid'][-3:]})"
        used.add(p["display"])
        p["key"] = f"{p['pos']}:{p['display']}"
    # his club now: the latest week of the current season's roster that lists him on a club (cut players drop off)
    now = {}
    for r in rows(f"roster_{LAST}.csv"):
        if r["gsis_id"] in want and r["status"] not in ("CUT", "RET", ""):
            w = int(r["week"] or 0)
            if w >= now.get(r["gsis_id"], (-1, ""))[0]:
                now[r["gsis_id"]] = (w, ABBR.get(r["team"], r["team"]), r["status"])
    latest_week = max((v[0] for v in now.values()), default=0)
    players, stints, careers, moved = [], {}, {}, []
    twoway = []
    COV = covered_seasons()
    ends = {}  # key -> season -> the career line at that season's end (for the career graphs)
    pre1999 = {}  # key -> the Wikipedia career before the weekly data (see franchise_pre1999.py)
    (NFL / "games").mkdir(parents=True, exist_ok=True)
    award_rows = [(k, a) for k, lst in awards["awards"].items() for a in lst]
    award_by = defaultdict(list)   # normalised name -> [(kind, season, club)]
    for k, a in award_rows:
        award_by[norm(a["player"])].append((k, a["season"], a["team"]))
    for p in allp:
        pos = p["pos"]
        pid = p.get("gsis")
        L = sorted(logs.get(pid, []), key=lambda r: (int(r["season"]), r["season_type"] != "REG", int(r["week"])))
        reg = [r for r in L if r["season_type"] == "REG"]
        cur = now.get(pid)
        club = cur[1] if cur and cur[0] >= latest_week - 1 else "FA"  # off every roster the last two weeks: free agent
        retired = bool(p.get("legend")) and club == "FA"
        if retired:
            club = p["club"]  # a past player keeps his last club
        rec = {"n": p["display"], "pos": pos, "team": club, "g": len(reg)}
        tw = two_way(pos, od_y.get(pid, {}), listed.get(pid, {})) if pid else None
        pos2 = tw[0] if tw else None
        if tw:
            rec["pos2"], rec["spos2"] = tw
            twoway.append((p["key"], tw[1], sorted(od_y[pid].items())))
        if not p.get("legend") and club != p["club"]:
            moved.append((p["display"], p["club"], club))
        for key, col in FIELDS[pos].items():
            if key == "tkl":
                rec[key] = int(sum(n(r, "def_tackles_solo") + n(r, "def_tackle_assists") for r in reg))
            else:
                rec[key] = int(round(sum(cv(r, col) for r in reg)))
        if pos in ("WR", "TE"):
            rec["lng"] = None  # not in the weekly data
        rec.update(trait_extras(pos, reg, COV, starts.get(pid, 0)))
        if pos2:   # his other side's career line, kept apart so no column of his main position is touched
            rec["two"] = other_side(pos2, reg, COV)
        if pos == "K":
            rec["lng"] = int(max((n(r, "fg_long") for r in reg), default=0)) or None  # his longest field goal
        if pos == "OL":
            rec["blk"] = starts.get(pid, 0)
        # clubs by season (games played for each), rings, awards
        by_season = defaultdict(lambda: defaultdict(int))
        for r in L:
            by_season[int(r["season"])][ABBR.get(r["team"], r["team"])] += 1
        rings = []
        for y, w in champ.items():
            if any(r["game_id"] == sb[y]["game_id"] and r["team"] == w for r in L):
                rings.append(y)
        ce = p.get("classic")
        # a Wikipedia career (full, from the infobox's clubs and years): the seasons before the weekly data take their clubs from it
        season_clubs = {y: set(c_) for y, c_ in by_season.items()}
        if ce:
            first_seen = min(by_season) if by_season else 9999
            for cc in ce["clubs"]:
                for y in cc["years"]:
                    if y < first_seen:
                        season_clubs.setdefault(y, set()).add(cc["team"])
            for y in ce["ringYears"]:
                if y < first_seen and ce["rings"] > len(rings):
                    rings.append(y)
            rings = sorted(set(rings))
        rec["rings"] = max(len(rings), ce["rings"]) if ce else len(rings)
        mine = defaultdict(int)
        nm = norm(p["name"])
        mine_rows = [(k, ys, t) for k, ys, t in award_by.get(nm, []) if ys in season_clubs and t in season_clubs[ys]]
        for k, ys, t in mine_rows:
            mine[k] += 1
        rec.update({"mvp": mine["mvp"], "opoy": mine["opoy"], "dpoy": mine["dpoy"], "sbmvp": mine["sbmvp"],
                    "roty": mine["oroy"] + mine["droy"]})
        rec["nfl"] = {"gsis": pid, "uid": p["uid"], "number": p.get("number"), "age": p.get("age"), "dob": p.get("dob"),
                      "height": p.get("nv_height") or p.get("height"), "weight": p.get("nv_weight") or p.get("weight"),
                      "draft": p.get("draft"), "rookie": p.get("rookie"), "salary": p.get("salary"),
                      "contract": p.get("contract"), "playoffGames": len(L) - len(reg)}
        base, missing, g_est = {}, [], False
        if ce:
            # the Wikipedia career (data/nfl/classics.json): his full career totals. A partial player keeps his weekly lines from 1999
            # and the difference becomes the baseline of every season line, so a line never reads below the career before it.
            st = ce["stats"]
            first_seen = min(by_season) if by_season else 9999
            for k in ["g"] + list(FIELDS[pos]) + (["blk"] if pos == "OL" else []):
                full = st.get(k)
                have = rec.get(k) or 0
                if full is None:
                    if k == "g":
                        full = have + classics_mod.games_estimate([y for y in ce["years"] if y < first_seen])
                        g_est = True
                    else:
                        if k != "lng":
                            missing.append(k)
                        if not by_season:
                            rec[k] = None
                        continue
                full = int(full + 0.5)
                base[k] = max(0, full - have)
                rec[k] = have + base[k]
            # what the Wikipedia career holds before the weekly data (all of it for a career-only player): franchise_pre1999.py
            pre1999[p["key"]] = {"title": ce["title"], "careerOnly": not by_season, "pre": dict(sorted(base.items()))}
        if p.get("legend"):
            if p.get("partial") and not ce:
                rec["nfl"]["partial"] = True
                rec["nfl"]["debut"] = p.get("debut")
                 # debuted before 1999: only the 1999-on seasons are counted
            rec["nfl"]["past"] = True          # debuted 1999 or later, beyond the save (build_players.legend_rows)
            if retired:
                rec["nfl"]["retired"] = True   # on no 2026 roster: Retired (prepare.py writes the status fact)
        if ce:
            rec["nfl"].update(source="wikipedia", debut=min(ce["years"]), last=max(ce["years"]), rookie=str(min(ce["years"])),
                              wiki=ce["title"], draft=p.get("draft") or ce.get("draft"))
            if not by_season:
                rec["nfl"]["careerOnly"] = True    # no weekly data at all: career totals only, no seasons, no game log
            else:
                rec["nfl"]["lines1999"] = True     # weekly lines and game logs from 1999; the career before it from Wikipedia
            if missing:
                rec["nfl"]["missing"] = sorted(set(missing))   # stats Wikipedia does not carry for his era (tackles before the 1990s...)
            if g_est:
                rec["nfl"]["gEst"] = True          # games estimated from his seasons (no games figure on the page)
            rec["nfl"]["retired"] = True
        players.append(rec)
        # the career as it stood at the end of each season he had played (regular season, awards and rings to date)
        by_y = defaultdict(list)
        for r in reg:
            by_y[int(r["season"])].append(r)
        cum, line = defaultdict(float, base), {}
        upto = []
        for y in sorted(by_season):
            upto += by_y.get(y, [])
            for r in by_y.get(y, []):
                for key, col in FIELDS[pos].items():
                    if key == "tkl":
                        cum[key] += n(r, "def_tackles_solo") + n(r, "def_tackle_assists")
                    else:
                        cum[key] += cv(r, col)
                if pos == "K":
                    cum["lng"] = max(cum["lng"], n(r, "fg_long"))
            cum["g"] += len(by_y.get(y, []))
            if pos == "OL":
                cum["blk"] += starts_y[pid][y] if pid else 0
            won = {k: sum(1 for k2, ys, t in mine_rows if k2 == k and ys <= y)
                   for k in ("mvp", "opoy", "dpoy", "sbmvp", "oroy", "droy")}
            club_y = max(by_season[y].items(), key=lambda x: x[1])[0]
            line[y] = {"n": p["display"], "pos": pos, "team": club_y, "g": int(cum["g"]),
                       **{k: int(round(cum[k])) for k in FIELDS[pos]},
                       **trait_extras(pos, upto, COV, sum(v_ for yy, v_ in starts_y[pid].items() if yy <= y) if pid else 0),
                       **({"lng": None} if pos in ("WR", "TE") else {"lng": int(cum["lng"]) or None} if pos == "K" else {}),
                       "rings": sum(1 for ry in rings if ry <= y), "mvp": won["mvp"], "opoy": won["opoy"],
                       "dpoy": won["dpoy"], "sbmvp": won["sbmvp"], "roty": won["oroy"] + won["droy"]}
        ends[p["key"]] = line

        # stints: consecutive seasons with the same main club (most games that season); a mid-season trade adds the
        # second club that season too
        runs = []
        order = {}  # season -> clubs, the most games first (a Wikipedia season has no games: the infobox's order)
        for y in sorted(season_clubs):
            order[y] = [c_ for c_, _n in sorted(by_season[y].items(), key=lambda x: -x[1])] if y in by_season else \
                [cc["team"] for cc in ce["clubs"] if y in cc["years"]] if ce else []
        for y in sorted(order):
            for club in order[y]:
                for r_ in runs:
                    if r_["team"] == club and r_["to"] in (y, y - 1):
                        r_["to"] = y
                        break
                else:
                    runs.append({"team": club, "from": y, "to": y})
        for s_ in runs:
            s_["rings"] = [y for y in rings if s_["from"] <= y <= s_["to"] and (ABBR.get(champ[y]) if y in champ else champ_name.get(y)) == s_["team"]]
        stints[p["display"]] = {"stints": runs, "confidence": "confirmed",
                                "evidence": ("Clubs and years from his Wikipedia infobox." if not by_season else
                                             "Games played for each club from 1999 (nflverse); the years before from his Wikipedia infobox.")
                                if ce else "Games played for each club, season by season (nflverse)."}
        careers[p["key"]] = {str(y): dict(c) for y, c in sorted(by_season.items())}
        if L:
            cols = LOG + (K_LOG if pos == "K" else [])
            (NFL / "games" / (re.sub(r"[^a-z0-9]+", "-", p["key"].lower()).strip("-") + ".json")).write_text(json.dumps(
                {"key": p["key"], "games": [[int(r["season"]), int(r["week"]), r["season_type"], r["team"],
                                              r.get("opponent_team", ""), r["game_id"]] + [round(n(r, c), 3) for c in cols]
                                             for r in L], "cols": ["season", "week", "type", "team", "opp", "game"] + cols},
                separators=(",", ":")))

    for k, lab, od in sorted(twoway):
        print(f"two-way: {k} / {lab}  (offence, defence snaps by season: {[(y, int(o), int(d)) for y, (o, d) in od if o and d]})")
    apply_nicknames(players)
    Y80.mkdir(parents=True, exist_ok=True)
    (Y80 / "players.json").write_text(json.dumps(players, indent=1) + "\n")
    (Y80 / "stints.json").write_text(json.dumps(stints, indent=1) + "\n")
    (NFL / "kick_rates.json").write_text(json.dumps({str(y): v for y, v in sorted(kick_rates.items())}, separators=(",", ":"), sort_keys=True) + "\n")
    (NFL / "pre1999_base.json").write_text(json.dumps(dict(sorted(pre1999.items())), separators=(",", ":")) + "\n")
    (NFL / "season_ends.json").write_text(json.dumps(ends, separators=(",", ":")))
    (NFL / "careers.json").write_text(json.dumps(careers, separators=(",", ":")) + "\n")
    print(f"current clubs from the {LAST} week {latest_week} roster: {len(moved)} differ from the save "
          f"({sum(1 for m in moved if m[2] == 'FA')} now free agents, {sum(1 for m in moved if m[1] == 'FA')} signed since)")
    with_games = sum(1 for p in players if p["g"])
    print(f"{len(players)} players ({with_games} with NFL regular-season games), "
          f"{sum(p['rings'] for p in players)} rings, {sum(p['mvp'] for p in players)} MVPs on current players")
    for nm in ("Lamar Jackson", "Josh Allen", "Patrick Mahomes", "Justin Jefferson", "T.J. Watt", "Trent Williams"):
        p = next((x for x in players if x["n"] == nm), None)
        if p:
            print(" ", {k: v for k, v in p.items() if k != "nfl"}, stints[nm]["stints"][:4])


if __name__ == "__main__":
    main()

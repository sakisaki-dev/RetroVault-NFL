#!/usr/bin/env python3
"""NFL edition: the iPhone widget's data feed (public/data/nfl/widget.json) and its pre-scaled art.

    python3 scripts/nfl/widget_data.py                 # follows the Vikings (RV_NFL_CLUB=MIN, an nflverse abbreviation)
    RV_NFL_CLUB=PHI python3 scripts/nfl/widget_data.py

Read by public/widgets/rv-nfl-widget.js (Scriptable). Everything is a rule over files the rebuild already wrote, no
network and no AI:
  club        record and division place (public/data/nfl/playoff_odds.json clubs), conference, power rank (the model's
              point-differential rating among the 32)
  schedule    every regular-season game of the newest season from nflverse games.csv.gz: kickoff (UTC, converted from
              the Eastern time nflverse lists), the ESPN event id (for site.api.espn.com summary?event=ID), the score
              once played, the posted line from the club's side
  next        the next unplayed game with its win chance: playoff_odds.json picks (Phi(line / 13.45), see that
              file's `method`), the only weeks the model prices are the current one's
  odds        playoffs, division, bye, Super Bowl chances, expected wins, the CLINCHED / ELIMINATED tag and the clinch
              scenarios that name the club
  mvp         the SZN race: the three best season ratings (public/data/league/season_ovr.json) among QB / RB / WR / TE
              who have played at least half the games of the most-played player
  best        the club's best player this season by SZN, the injury report for the club's depth-chart starters
  players     every player the widget may draw: key, last name, position, club, SZN, ESPN athlete id (so ESPN's live
              leaders map to a sprite) and the pre-scaled sprites (figure, mirrored, celebrating, white silhouette)
Sprites (public/data/nfl/widget-sprites/): the same pipeline as the Retro Vault widget (scripts/widget_sprites.py,
nearest-neighbour 6x, one anchor: centre line 31.5, feet row 58 of 64), written for the club's key players, every
club's top three by SZN and the MVP race.
Art (public/data/nfl/widget-art/): the game's football, timeout clocks, first-down ref and scoreboard frame (cut from
Retro Bowl, 6x) and the stands / crowd painted to each of the 32 clubs (3x: whole device pixels on a 3x phone) with
the day and night turf.
Missing stats are skipped, never zero. Deterministic: two runs give identical bytes.
"""
from __future__ import annotations

import csv
import gzip
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "scripts" / "nfl"))
import widget_sprites as WS  # noqa: E402

DATA = ROOT / "public" / "data" / "nfl"
OUT = DATA / "widget.json"
ART_OUT = DATA / "widget-art"
CLUB = os.environ.get("RV_NFL_CLUB", "MIN")
SIGMA = 13.45
SPRITE_SCALE = 6  # file pixels per game pixel: 6 divides into 3 device pixels exactly on a 3x phone (2 and 3 per game pixel stay crisp)

# nflverse abbreviation -> (nickname, ESPN abbreviation, primary, secondary): the official colours the site and the
# Retro Vault widget use (Raiders / Cowboys silver, Panthers black ...)
CLUBS = {
    "ARI": ("Cardinals", "ARI", "#97233F", "#000000"), "ATL": ("Falcons", "ATL", "#A71930", "#000000"),
    "BAL": ("Ravens", "BAL", "#241773", "#9E7C0C"), "BUF": ("Bills", "BUF", "#00338D", "#C60C30"),
    "CAR": ("Panthers", "CAR", "#101820", "#0085CA"), "CHI": ("Bears", "CHI", "#0B162A", "#C83803"),
    "CIN": ("Bengals", "CIN", "#FB4F14", "#111111"), "CLE": ("Browns", "CLE", "#311D00", "#FF3C00"),
    "DAL": ("Cowboys", "DAL", "#869397", "#003594"), "DEN": ("Broncos", "DEN", "#FB4F14", "#002244"),
    "DET": ("Lions", "DET", "#0076B6", "#B0B7BC"), "GB": ("Packers", "GB", "#203731", "#FFB612"),
    "HOU": ("Texans", "HOU", "#03202F", "#A71930"), "IND": ("Colts", "IND", "#002C5F", "#A2AAAD"),
    "JAX": ("Jaguars", "JAX", "#006778", "#D7A22A"), "KC": ("Chiefs", "KC", "#E31837", "#FFB81C"),
    "LAC": ("Chargers", "LAC", "#0080C6", "#FFC20E"), "LAR": ("Rams", "LAR", "#FFD100", "#003594"),
    "LV": ("Raiders", "LV", "#A5ACAF", "#000000"), "MIA": ("Dolphins", "MIA", "#008E97", "#FC4C02"),
    "MIN": ("Vikings", "MIN", "#4F2683", "#FFC62F"), "NE": ("Patriots", "NE", "#002244", "#C60C30"),
    "NO": ("Saints", "NO", "#D3BC8D", "#101820"), "NYG": ("Giants", "NYG", "#0B2265", "#A71930"),
    "NYJ": ("Jets", "NYJ", "#125740", "#FFFFFF"), "PHI": ("Eagles", "PHI", "#004C54", "#A5ACAF"),
    "PIT": ("Steelers", "PIT", "#FFB612", "#101820"), "SEA": ("Seahawks", "SEA", "#4C8C2B", "#002244"),
    "SF": ("49ers", "SF", "#AA0000", "#B3995D"), "TB": ("Buccaneers", "TB", "#D50A0A", "#34302B"),
    "TEN": ("Titans", "TEN", "#4B92DB", "#0C2340"), "WAS": ("Commanders", "WSH", "#5A1414", "#FFB612"),
}
NICK_TO_ABBR = {v[0]: k for k, v in CLUBS.items()}
DIVISIONS = {
    "AFC East": ["BUF", "MIA", "NE", "NYJ"], "AFC North": ["BAL", "CIN", "CLE", "PIT"],
    "AFC South": ["HOU", "IND", "JAX", "TEN"], "AFC West": ["DEN", "KC", "LAC", "LV"],
    "NFC East": ["DAL", "NYG", "PHI", "WAS"], "NFC North": ["CHI", "DET", "GB", "MIN"],
    "NFC South": ["ATL", "CAR", "NO", "TB"], "NFC West": ["ARI", "LAR", "SEA", "SF"],
}
ORD = {1: "1st", 2: "2nd", 3: "3rd", 4: "4th"}
SKILL = ("QB", "RB", "WR", "TE")


def load_json(p):
    return json.loads(Path(p).read_text())


def kickoff_utc(day: str, time: str) -> str | None:
    if not day or not time:
        return None
    local = datetime.strptime(f"{day} {time}", "%Y-%m-%d %H:%M").replace(tzinfo=ZoneInfo("America/New_York"))
    return local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def schedule(season: int, club: str) -> list[dict]:
    rows = list(csv.DictReader(gzip.open(ROOT / "data" / "nfl-cache" / "games.csv.gz", "rt")))
    out = []
    for r in rows:
        if r["season"] != str(season) or r["game_type"] != "REG" or club not in (r["home_team"], r["away_team"]):
            continue
        home = r["home_team"] == club
        opp = r["away_team"] if home else r["home_team"]
        ps, pa = num(r["home_score"] if home else r["away_score"]), num(r["away_score"] if home else r["home_score"])
        played = ps is not None and pa is not None
        line = num(r["spread_line"])  # the home side's expected margin
        g = {"week": int(r["week"]), "date": r["gameday"], "time": r["gametime"], "kickoff": kickoff_utc(r["gameday"], r["gametime"]),
             "opp": opp, "home": home, "espn": r["espn"] or None, "roof": r["roof"] or None}
        if played:
            g.update({"played": True, "for": int(ps), "against": int(pa), "result": "W" if ps > pa else "L" if ps < pa else "T"})
        else:
            g["played"] = False
        if line is not None:
            g["line"] = line if home else -line  # from the club's side: positive = favoured
        out.append(g)
    out.sort(key=lambda g: g["week"])
    return out


# ---------------------------------------------------------------------------------------------- the large widget's boards
# The large widget's rotating screens (owner, 2026-12-12: "perf put them live"): standings rows, team leaders with their
# NFL rank, the sack race, milestone watch. The same rules in scripts/nfl/widget_data.py and widget/scripts/widget_data.py.
LEADER_STATS = (  # (field in the season line, label, unit, positions that qualify)
    ("passYds", "PASSING", "YDS", ("QB",)),
    ("recYds", "RECEIVING", "YDS", ("WR", "TE", "RB")),
    ("rushYds", "RUSHING", "YDS", ("RB", "QB", "WR")),
    ("sacks", "SACKS", "SACKS", ("DL", "LB", "DB")),
    ("tackles", "TACKLES", "TKL", ("DL", "LB", "DB")),
)
MILESTONES = (  # (field, label, round numbers)
    ("passYds", "PASS YDS", (3000, 4000, 5000)), ("rushYds", "RUSH YDS", (500, 1000, 1500, 2000)),
    ("recYds", "REC YDS", (500, 1000, 1500, 2000)), ("sacks", "SACKS", (5, 10, 15, 20)), ("tackles", "TACKLES", (50, 100, 150, 200)),
)
DEF = ("DL", "LB", "DB")


def _val(x):
    return int(x) if float(x).is_integer() else round(float(x), 1)


def club_form(season: int, games_csv) -> dict:
    """Every club's played regular-season results in week order: {abbr: "WLWWT..."}"""
    res: dict[str, list] = {}
    for r in csv.DictReader(gzip.open(games_csv, "rt")):
        if r["season"] != str(season) or r["game_type"] != "REG":
            continue
        hs, as_ = num(r["home_score"]), num(r["away_score"])
        if hs is None or as_ is None:
            continue
        for t, a, b in ((r["home_team"], hs, as_), (r["away_team"], as_, hs)):
            res.setdefault(t, []).append((int(r["week"]), "W" if a > b else "L" if a < b else "T"))
    return {t: "".join(x for _, x in sorted(v)) for t, v in res.items()}


def streak_of(form: str) -> str | None:
    if not form:
        return None
    n = len(form) - len(form.rstrip(form[-1]))
    return f"{form[-1]}{n}"


def kicker_fgs(season: int, stats_csv, last_name_of) -> list[dict]:
    """Field goals made this regular season by every kicker (nflverse weekly player stats): [{last, team, value, rank}]"""
    if not stats_csv.exists():
        return []
    made: dict[str, list] = {}
    for r in csv.DictReader(gzip.open(stats_csv, "rt")):
        if r["season_type"] != "REG" or r["position"] != "K":
            continue
        m = made.setdefault(r["player_id"], [0, (-1, ""), r["player_display_name"]])
        m[0] += int(num(r["fg_made"]) or 0)
        m[1] = max(m[1], (int(r["week"]), r["team"]))
    rows = [{"last": last_name_of("K:" + v[2]), "team": v[1][1], "value": v[0]} for v in made.values() if v[0] > 0]
    for x in rows:
        x["rank"] = 1 + sum(1 for y in rows if y["value"] > x["value"])
    return sorted(rows, key=lambda x: (-x["value"], x["last"]))


def boards(club: str, clubs: dict, division: list, lines: dict, club_of, last_name_of, season: int, games_csv, stats_csv, live: bool) -> dict:
    """teams (record, streak, last five, point differential for all 32), the club's division in standing order, the
    club's leaders with their NFL rank at the position, the sack race (league top five and the club's own) and the club's
    players nearest a round number, with the pace over the club's games left. Missing stats are skipped, never zero."""
    form = club_form(season, games_csv)
    teams = {}
    for t in sorted(clubs):
        c = clubs[t]
        f = form.get(t, "")
        teams[t] = {"w": c["w"], "l": c["l"], "t": c["t"], "diff": c["diff"], "streak": streak_of(f), "form": f[-5:]}

    def rank(field, key):
        pos, v = key.split(":")[0], lines[key].get(field) or 0
        return 1 + sum(1 for k, l in lines.items() if k.split(":")[0] == pos and (l.get(field) or 0) > v and club_of(k))

    def row(field, key, **extra):
        return {"key": key, "last": last_name_of(key), "pos": key.split(":")[0], "team": club_of(key), "value": _val(lines[key][field]),
                "rank": rank(field, key), "games": lines[key].get("games"), **extra}

    mine = sorted(k for k in lines if club_of(k) == club and (lines[k].get("games") or 0) > 0)
    leaders = []
    for field, label, unit, poss in LEADER_STATS:
        pool = sorted((k for k in mine if k.split(":")[0] in poss and (lines[k].get(field) or 0) > 0), key=lambda k: (-lines[k][field], k))
        for k in pool[: 2 if field == "sacks" else 1]:
            leaders.append(row(field, k, stat=field, label=label, unit=unit))
    kick = [x for x in kicker_fgs(season, stats_csv, last_name_of) if x["team"] == club][:1]
    for x in kick:
        leaders.append({"key": None, "last": x["last"], "pos": "K", "team": club, "value": x["value"], "rank": x["rank"],
                        "stat": "fgMade", "label": "FIELD GOALS", "unit": "FG"})

    sackers = sorted((k for k in lines if k.split(":")[0] in DEF and (lines[k].get("sacks") or 0) > 0 and club_of(k)),
                     key=lambda k: (-lines[k]["sacks"], k))
    league = lambda k: 1 + sum(1 for j in sackers if lines[j]["sacks"] > lines[k]["sacks"])  # noqa: E731  (the whole league)
    sack_race = {"top": [{**row("sacks", k), "rank": league(k)} for k in sackers[:5]],
                 "club": [{**row("sacks", k), "rank": league(k)} for k in sackers if club_of(k) == club][:3]}

    left = clubs[club].get("left") or 0
    miles = []
    if live and left > 0:
        for k in mine:
            g = lines[k].get("games") or 0
            best = None
            for field, label, steps in MILESTONES:
                v = lines[k].get(field) or 0
                if field in ("sacks", "tackles") and k.split(":")[0] not in DEF:
                    continue
                goal = next((s for s in steps if s > v), None)
                if not goal or not g or v < 0.5 * goal:
                    continue
                pace = v + v / g * left
                if pace < goal and v < 0.85 * goal:
                    continue
                cand = ((goal - v) / goal, field, {"key": k, "last": last_name_of(k), "pos": k.split(":")[0], "team": club, "stat": field,
                                                     "label": label, "value": _val(v), "goal": goal, "games": g, "pace": int(round(pace))})
                if best is None or cand[:2] < best[:2]:
                    best = cand
            if best:
                miles.append(best)
        miles.sort(key=lambda c: (c[0], c[2]["key"]))
    return {"teams": teams, "division": division, "leaders": leaders, "sackRace": sack_race, "milestones": [c[2] for c in miles[:4]]}


def main():
    po = load_json(DATA / "playoff_odds.json")
    season = po["season"]
    clubs = po["clubs"]
    me = clubs[CLUB]
    nick = CLUBS[CLUB][0]
    division = next(d for d, ts in DIVISIONS.items() if CLUB in ts)
    mates = sorted(DIVISIONS[division], key=lambda t: (-(clubs[t]["w"] + clubs[t]["t"] / 2) / max(1, clubs[t]["w"] + clubs[t]["l"] + clubs[t]["t"]), -clubs[t]["rating"]))
    place = mates.index(CLUB) + 1
    by_rating = sorted(clubs, key=lambda t: -clubs[t]["rating"])

    sched = schedule(season, CLUB)
    nxt = next((g for g in sched if not g["played"]), None)
    last = next((g for g in reversed(sched) if g["played"]), None)
    pick = None
    if nxt:
        gid = f"{season}_{nxt['week']:02d}_" + (f"{nxt['opp']}_{CLUB}" if not nxt["home"] else f"{CLUB}_{nxt['opp']}")
        pk = next((p for p in po["picks"]["games"] if p["id"] == gid or {p["home"], p["away"]} == {CLUB, nxt["opp"]} and p["week"] == nxt["week"]), None)
        if pk:
            p_home = pk["pHome"]
            pick = {"win": round(p_home if nxt["home"] else 1 - p_home, 3), "basis": pk["basis"]}
        oc = clubs[nxt["opp"]]
        pick = {**(pick or {}), "oppRec": f"{oc['w']}-{oc['l']}" + (f"-{oc['t']}" if oc["t"] else "")}
    scen = [s["text"] for s in po.get("scenarios", []) if s.get("club") == CLUB][:2]

    # --- players -------------------------------------------------------------------------------------------
    players = {f"{p['pos']}:{p['n']}": p for p in load_json(ROOT / "data" / "y80" / "players.json")}
    szn = load_json(ROOT / "public" / "data" / "league" / "season_ovr.json")
    lines = szn["lines"]
    max_g = max((l.get("games", 0) for l in lines.values()), default=0)
    inj = load_json(DATA / "injuries.json")["p"]
    espn = {v: k for k, v in load_json(DATA / "espn_ids.json").items()}
    depth = load_json(DATA / "depth_charts.json")["clubs"]

    def club_of(key):
        t = players.get(key, {}).get("team")
        return NICK_TO_ABBR.get(t)

    def last_name(key):
        n = key.split(":", 1)[1]
        parts = n.replace(" Jr.", "").replace(" Sr.", "").replace(" II", "").replace(" III", "").split()
        if len(parts) >= 2 and parts[-2] in ("Van", "Von", "De", "Di", "La", "Le", "St.", "Du", "Da", "Mc", "Del"):
            return f"{parts[-2]} {parts[-1]}"
        return parts[-1] if parts else n

    def entry(key):
        return {"key": key, "last": last_name(key), "pos": key.split(":")[0], "team": club_of(key), "szn": szn["ovr"].get(key),
                "games": lines.get(key, {}).get("games")}

    active = [k for k in szn["ovr"] if lines.get(k, {}).get("games", 0) > 0 and club_of(k)]
    mvp_pool = [k for k in active if k.split(":")[0] in SKILL and lines[k]["games"] >= max(1, max_g // 2)]
    mvp_keys = sorted(mvp_pool, key=lambda k: (-szn["ovr"][k], k))[:3]
    mine = [k for k in active if club_of(k) == CLUB and lines[k]["games"] >= max(1, (me["w"] + me["l"] + me["t"]) // 2)]
    mine.sort(key=lambda k: (-szn["ovr"][k], k))
    best_key = next((k for k in mine if not k.startswith("K:")), None)   # the club's best player: a kicker is on the card (club_keys) but never the headline

    starters = []
    for grp in ("o", "d"):
        for slot, ks in depth[CLUB].get(grp, {}).items():
            if ks:
                starters.append(ks[0])
    injuries = []
    for k in starters:
        if k in inj:
            injuries.append({**entry(k), "status": inj[k][0], "part": inj[k][1]})
    injuries.sort(key=lambda x: (-(x["szn"] or 0), x["key"]))

    # who gets sprites: the club's key players, every club's top three skill players by SZN, the MVP race
    want: dict[str, set] = {}  # key -> variants {"", "left", "cheer", "sil"}

    def add(key, *variants):
        want.setdefault(key, set()).update(variants or {""})

    club_keys = [k for k in mine if k.split(":")[0] in SKILL][:8] + [k for k in mine if k.split(":")[0] not in SKILL][:6]
    for k in club_keys:
        add(k, "", "left")
    if best_key:
        add(best_key, "", "left", "cheer", "sil")
    for k in mvp_keys:
        add(k, "", "sil")
    top3: dict[str, list] = {}
    for t in CLUBS:
        ks = sorted((k for k in active if club_of(k) == t and k.split(":")[0] in SKILL and lines[k]["games"] >= 3),
                    key=lambda k: (-szn["ovr"][k], k))
        qb = next((k for k in ks if k.startswith("QB:")), None)
        rest = [k for k in ks if k != qb][:2]
        top3[t] = ([qb] if qb else []) + rest
        for k in top3[t]:
            add(k, "", "left")
    for k in [x for x in starters if x.split(":")[0] in SKILL]:
        add(k, "", "left")
    if (depth.get(CLUB, {}).get("o", {}).get("QB") or [None])[0]:
        add(depth[CLUB]["o"]["QB"][0], "", "left", "cheer", "sil")
    # the large widget's screens: standings, leaders, the sack race, milestones (their players drawn too)
    bd = boards(CLUB, clubs, mates, lines, club_of, last_name, season, ROOT / "data" / "nfl-cache" / "games.csv.gz",
                ROOT / "data" / "nfl-cache" / f"stats_player_week_{season}.csv.gz", po["status"] == "live")
    for k in [x["key"] for x in bd["leaders"] + bd["sackRace"]["club"] + bd["milestones"] + injuries if x.get("key")]:
        add(k, "", "left")

    # spare sprites (RV_NFL_SPARE=1, set by `widget_publish.sh --refresh`): drawn but not named in widget.json, so the
    # data repo's daily build (github.com/sakisaki-dev/rv-nfl-widget, which never draws sprites) still finds a file
    # when the week's picks move on: every club's six best skill players and both depth-chart QBs, the MVP race's ten,
    # every club player with a game (the five best and the QBs also celebrating and as silhouettes)
    spare: dict[str, set] = {}
    if os.environ.get("RV_NFL_SPARE"):
        def extra(key, *variants):
            if key:
                spare.setdefault(key, set()).update(variants or {""})
        for t in CLUBS:
            ks = sorted((k for k in active if club_of(k) == t and k.split(":")[0] in SKILL), key=lambda k: (-szn["ovr"][k], k))
            for k in ks[:6] + (depth.get(t, {}).get("o", {}).get("QB") or [])[:2]:
                extra(k, "", "left")
        # every active player on a club, in his current kit (owner: "make pictures of every active player"), so only a
        # trade or a signing between refreshes ever falls back to a number
        for k in sorted(k for k in active if club_of(k)):
            extra(k, "")
        for k in sorted(mvp_pool, key=lambda k: (-szn["ovr"][k], k))[:10]:
            extra(k, "", "sil")
        everyone = sorted((k for k in active if club_of(k) == CLUB), key=lambda k: (-szn["ovr"][k], k))
        for k in everyone:
            extra(k, "", "left")
        for k in everyone[:5] + (depth.get(CLUB, {}).get("o", {}).get("QB") or [])[:2]:
            extra(k, "", "left", "cheer", "sil")

    # sprites, written through the Retro Vault widget's pipeline pointed at the NFL folder
    WS.SCALE = SPRITE_SCALE
    WS.OUT = DATA / "widget-sprites"
    WS.URL = "data/nfl/widget-sprites/"
    sset = WS.SpriteSet()
    urls: dict[str, dict] = {}
    for key in sorted(want):
        t = club_of(key)
        if not t:
            continue
        club = CLUBS[t][0]
        u = {}
        for v in sorted(want[key]):
            if v == "cheer":
                u["cheer"] = sset.want(key, club, "celebrate")
            elif v == "":
                u["fig"] = sset.want(key, club)
            else:
                u[v] = sset.want(key, club, "idle", v)
        urls[key] = u
    for key in sorted(spare):
        t = club_of(key)
        if t:
            for v in sorted(spare[key]):
                sset.want(key, CLUBS[t][0], "celebrate" if v == "cheer" else "idle", "" if v in ("", "cheer") else v)
    written = sset.write()
    sprites = {k: {kind: written.get(u) and u for kind, u in us.items() if written.get(u)} for k, us in urls.items()}

    roster = {}
    for key in sorted(active):
        t = club_of(key)
        e_id = espn.get(key)
        if not t or not e_id or key in want:
            continue
        stem = "-".join(x for x in (re.sub(r"[^a-z0-9]+", "-", key.replace(":", " ").lower()).strip("-"), re.sub(r"[^a-z0-9]+", "-", CLUBS[t][0].lower()).strip("-")) if x)
        if (DATA / "widget-sprites" / (stem + ".png")).exists():
            roster[str(e_id)] = [key, last_name(key), stem, 1 if (DATA / "widget-sprites" / (stem + "-left.png")).exists() else 0]

    pl = {}
    for key in sorted(want):
        e = entry(key)
        e["espn"] = espn.get(key)
        e["sprites"] = sprites.get(key, {})
        pl[key] = e

    # the playoff chance before the last played game, for the final view's "odds change": the previous run's number,
    # kept until the next played game (the file only changes when a game does)
    prev = None
    if OUT.exists():
        try:
            old = json.loads(OUT.read_text())
            if old.get("club", {}).get("abbr") == CLUB and old.get("season") == season:
                same = (old["club"]["w"], old["club"]["l"], old["club"]["t"]) == (me["w"], me["l"], me["t"])
                prev = old["odds"].get("prev") if same else old["odds"].get("playoffs")
        except Exception:  # noqa: BLE001
            prev = None
    data = {
        "_about": "NFL edition: the iPhone widget's feed. Built by scripts/nfl/widget_data.py from the nfl:rebuild outputs; read by public/widgets/rv-nfl-widget.js.",
        "season": season, "week": po["week"], "status": po["status"], "weeksTotal": po["weeksTotal"],
        "club": {"abbr": CLUB, "name": nick, "espnAbbr": CLUBS[CLUB][1], "primary": CLUBS[CLUB][2], "secondary": CLUBS[CLUB][3],
                 "division": division, "conf": me["conf"], "place": ORD[place], "w": me["w"], "l": me["l"], "t": me["t"],
                 "diff": me["diff"], "left": me["left"], "power": by_rating.index(CLUB) + 1},
        "schedule": sched,
        "slate": [{"away": p["away"], "home": p["home"], "kickoff": kickoff_utc(p["date"], p["time"]), "gotw": p["gotw"]} for p in po["picks"]["games"]],
        "next": ({**nxt, **(pick or {})} if nxt else None),
        "last": last,
        "odds": {"prev": prev, "playoffs": me["playoffs"], "divWin": me["divWin"], "bye": me["bye"], "superBowl": me["superBowl"],
                 "expWins": me["expWins"], "tag": me["tag"], "seeds": me.get("seeds"), "scenarios": scen},
        "mvp": [entry(k) for k in mvp_keys],
        "best": entry(best_key) if best_key else None,
        "injuries": injuries[:4],
        **bd,
        "top": {t: top3[t] for t in sorted(top3)},
        "players": pl,
        # every other active player with a published sprite, so ESPN's live leaders in ANY game get a face (owner: "we do
        # have a Konata Mumpfield sprite"): ESPN athlete id -> [key, last name, sprite file stem]; the widget reads the
        # figure as data/nfl/widget-sprites/<stem>.png and the mirrored one as <stem>-left.png when it was published
        "roster": roster,
        "sigma": SIGMA,
        "art": build_art(),
    }
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")
    n, size = WS.SpriteSet.stats()
    print(f"widget_data: {CLUB} {data['club']['w']}-{data['club']['l']} week {po['week']}, {len(sched)} games, next "
          f"{(nxt or {}).get('opp')} {(pick or {}).get('win')}, {len(pl)} players, {n} sprites {size // 1024} KB -> "
          f"{OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")


# ---------------------------------------------------------------------------------------------------- art
def build_art() -> dict:
    """The game's art pieces, pre-scaled with nearest-neighbour pixels. Returns the paths the widget loads (relative
    to the site's data folder is `data/nfl/widget-art/`)."""
    from PIL import Image

    ART_OUT.mkdir(parents=True, exist_ok=True)
    field = ROOT / "public" / "private-sprites" / "field"
    cut = ROOT / "scripts" / "nfl" / "widget_art"
    made = set()
    art = {}

    def save(img, name, k):
        big = img.resize((img.width * k, img.height * k), Image.NEAREST)
        big.save(ART_OUT / name, optimize=True)
        made.add(name)
        return "data/nfl/widget-art/" + name

    for piece in ("spr_ball_1", "clock_on", "clock_off", "spr_firstdown_3", "spr_scoreboard_0"):
        f = cut / f"{piece}.png"
        if f.exists():
            art[piece.replace("spr_", "")] = save(Image.open(f).convert("RGBA"), f"{piece}.png", 4 if piece == "spr_scoreboard_0" else SPRITE_SCALE)  # the frame is drawn at 4 device px a pixel (277 pt wide)

    def hexrgb(h):
        h = h.lstrip("#")
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

    def painted(name, a, b):
        im = Image.open(field / name).convert("RGBA")
        keys = {(0, 255, 0): hexrgb(a), (255, 0, 255): hexrgb(b), (0, 255, 255): (240, 240, 240)}
        px = im.load()
        for y in range(im.height):
            for x in range(im.width):
                r, g, bb, al = px[x, y]
                if (r, g, bb) in keys:
                    px[x, y] = keys[(r, g, bb)] + (al,)
        return im.crop((0, 0, 320, im.height))

    art["stands"], art["crowd"] = {}, {}
    for t, (_, _, a, b) in sorted(CLUBS.items()):
        art["stands"][t] = save(painted("stands.png", a, b), f"stands-{t}.png", 3)
        art["crowd"][t] = save(painted("crowd.png", a, b), f"crowd-{t}.png", 3)
    for kind in ("day", "night"):
        im = Image.open(field / f"turf-{kind}.png").convert("RGBA").crop((100, 76, 540, 152))
        art[f"turf-{kind}"] = save(im, f"turf-{kind}.png", 3)
    for f in ART_OUT.glob("*.png"):
        if f.name not in made:
            f.unlink()
    return art


if __name__ == "__main__":
    main()

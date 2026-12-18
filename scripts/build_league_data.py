#!/usr/bin/env python3
"""Build public/data/initial-data.csv (the app's bundled league) from data/y80/.

Sources, in order of precedence:
  1. data/y80/players.json            stats merged from save screenshots (source of truth)
  2. data/y80/spreadsheet_parsed.json the league sheet (True Talent, status)

True Talent is recomputed from stats with the sheet's own per-position formulas
(reverse-engineered, exact on every sheet row) so screenshot corrections flow through.
QBs whose screenshots lack attempts/INT/sacks get those inputs estimated (flagged in output). Dominance, Career Legacy and TPG are left blank
so the app derives them (see src/config/stats.ts).

Usage: python3 scripts/build_league_data.py
"""
import csv
import json
import os
import re
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "y80"
OUT = ROOT / "public" / "data" / "initial-data.csv"
LEGENDS_OUT = ROOT / "public" / "data" / "legends.json"
# Extra real-NFL legends for the games (optional; same schema as players.json)
EXTRA_LEGENDS = ROOT / "data" / "legends" / "real_nfl_legends.json"
# Freely licensed Commons photos found by scripts/fetch_legend_photos.py (optional)
LEGEND_PHOTOS = ROOT / "data" / "legends" / "photos.json"

NFL = os.environ.get("RV_EDITION") == "nfl"  # real NFL players: no fictional-league legends
GAME_EXCLUSIONS_OUT = ROOT / "public" / "data" / "game-exclusions.json"
PLAYER_EXTRAS_OUT = ROOT / "public" / "data" / "player-extras.json"
SPRITES_OUT = ROOT / "public" / "data" / "sprites.json"
SPRITE_IMAGES = ROOT / "public" / "data" / "sprites"

# Owner-confirmed facts (club of record, earlier clubs, game-HOF club, rosters, card notes, status) live in
# data/y80/owner_facts.json, written by scripts/apply_upload.py. Scripts hold code, not facts.
import sys  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from owner_facts import (  # noqa: E402
    ACTIVE_ROSTERS, CARD_NOTES, CURRENT_CLUB, RETIRED_BY, RETIRED_WITH, SIGNATURE_TEAM, STATUS_FIXES, TEAM_FIXES,
    TEAM_HISTORY,
)
import market_history  # noqa: E402


def g(p, k):
    return p.get(k) or 0


def tt_rb(p):
    return 0.027 * (g(p, "ryds") + g(p, "recyds")) + 1.35 * (g(p, "rtd") + g(p, "rectd") - g(p, "fum")) + 0.18 * g(p, "g")


def lng(p, typical):
    """Longest reception. The NFL weekly data has none, so every player with games gets the same typical value
    (WR 55, TE 45 yards): the term then ranks nobody, instead of scoring every receiver 0 on it."""
    return (typical if g(p, "g") else 0) if NFL else g(p, "lng")


def tt_wr(p):
    return 0.25 * g(p, "rec") + 0.015 * g(p, "yds") + g(p, "td") - 1.5 * g(p, "fum") + 0.05 * lng(p, 55) + 0.125 * g(p, "g")


def tt_te(p):
    ypr = g(p, "yds") / g(p, "rec") if g(p, "rec") else 0
    if NFL and g(p, "rec"):
        ypr = (g(p, "yds") + 11.5 * 20) / (g(p, "rec") + 20)  # a 1-catch cameo's yards per catch is noise: regress it
    return 0.056 * g(p, "yds") + 1.47 * g(p, "td") - 3.5 * g(p, "fum") + 0.07 * lng(p, 45) + 0.035 * g(p, "g") + 28 * ypr


def tt_ol(p):
    # Owner: a lineman's talent is not just his block total. Career blocks count with diminishing returns (square
    # root) and blocks per game count alongside, shrunk toward zero over the first games (+50) so a short career
    # can't ride a hot rate. Weights keep the position's top-3 benchmark where the old 2.85·Blocks formula had it.
    blk, games = g(p, "blk"), g(p, "g")
    return 8.0 * blk ** 0.5 + 0.227 * games + (636 * blk / (games + 50) if blk else 0)


def tt_lb(p):
    return 0.4 * g(p, "tkl") + 10 * (g(p, "int") + g(p, "sck") + g(p, "ff")) + 0.0049 * g(p, "g")


def tt_db(p):
    return 0.1512 * g(p, "tkl") + 12.6 * g(p, "int") + 2.5241 * g(p, "sck") + 3.78 * g(p, "ff") + 0.0126 * g(p, "g")


def tt_dl(p):
    return 0.55 * g(p, "tkl") + 5.5 * g(p, "sck") + 2.75 * g(p, "ff") + 0.11 * g(p, "g")


def tt_k(p):
    """Kickers (NFL edition): the points he put on the board (3 / 4 / 5 for a field goal by distance, 1 for an extra point)
    less 2 for each missed field goal and 1 for each missed extra point, a tenth of it, plus the games."""
    pts = 3 * g(p, "fgm39") + 4 * g(p, "fgm49") + 5 * g(p, "fgm50") + g(p, "xpm")
    miss = 2 * (g(p, "fga") - g(p, "fgm")) + (g(p, "xpa") - g(p, "xpm"))
    return 0.1 * (pts - miss) + 0.05 * g(p, "g")


TT_FORMULAS = {"RB": tt_rb, "WR": tt_wr, "TE": tt_te, "OL": tt_ol, "LB": tt_lb, "DB": tt_db, "DL": tt_dl, "K": tt_k}


# Volume stat used to measure how much a career grew between the sheet and a newer screenshot.
PRIMARY_STAT = {"QB": "yds", "RB": "ryds", "WR": "yds", "TE": "yds", "OL": "blk", "LB": "tkl", "DB": "tkl", "DL": "tkl", "K": "fgm"}
# Copied as-is rather than scaled: identity, awards, rates and single-play maxima.
COPY_AS_IS = {"n", "pos", "team", "nick", "lng", "pct", "rings", "mvp", "opoy", "dpoy", "sbmvp", "roty"}
SHEET_ONLY = {"tt", "legacy", "st"}


def fill_from_sheet(shot, sheet_row):
    """Returns (merged player, names of fields scaled from an older sheet snapshot)."""
    if not sheet_row:
        return dict(shot), []
    primary = PRIMARY_STAT[shot["pos"]]
    ratio = 1.0
    if shot.get(primary) and sheet_row.get(primary):
        ratio = shot[primary] / sheet_row[primary]
    elif shot.get("g") and sheet_row.get("g"):
        ratio = shot["g"] / sheet_row["g"]
    merged, scaled = dict(shot), []
    for k, v in sheet_row.items():
        if k in SHEET_ONLY or k in shot or v is None:
            continue
        if k in COPY_AS_IS or k == "g" or abs(ratio - 1) < 0.02:
            merged[k] = v
        else:
            merged[k] = round(v * ratio, 1) if isinstance(v, float) and v % 1 else round(v * ratio)
            scaled.append(k)
    return merged, scaled


def tt_qb(p):
    """Exact sheet formula (max error 0.004 on every sheet QB, legends included)."""
    att, ints = g(p, "att"), g(p, "int")
    if NFL and att:
        # Real careers include 1-attempt cameos: their yards per attempt and completion % are noise that the sheet
        # formula multiplies by 40 and 45. Regress the rates toward the league median with 150 attempts of it, and the
        # TD:INT ratio with 3 interceptions of it, so small samples land near average (big samples are unchanged).
        k = 150
        ypa = (g(p, "yds") + 6.16 * k) / (att + k)
        pct = (g(p, "cmp") + 0.647 * k) / (att + k)
        tdint = (g(p, "td") + 5.82 * 3) / (ints + 3)
        return (0.0016 * g(p, "yds") + 0.4 * g(p, "td") - 0.25 * ints - 0.12 * g(p, "sck")
                + 0.006 * g(p, "ryds") + 1.5 * g(p, "rtd") + 40 * ypa + 45 * pct + 20 * tdint)
    return (0.0016 * g(p, "yds") + 0.4 * g(p, "td") - 0.25 * ints - 0.12 * g(p, "sck")
            + 0.006 * g(p, "ryds") + 1.5 * g(p, "rtd")
            + (40 * g(p, "yds") / att + 45 * g(p, "cmp") / att if att else 0)
            + (20 * g(p, "td") / ints if ints else 0))


# League medians for QBs whose screenshots lack attempts / interceptions / sacks.
QB_MEDIANS = {"ypa": 6.16, "cmp_pct": 0.647, "td_per_int": 5.82, "sck_per_g": 0.18}


def qb_true_talent(shot, sheet_row):
    """Returns (tt, note). Exact when the screenshot has every input; otherwise rates are
    carried forward from the player's older sheet row, or league medians, and flagged."""
    needed = ("att", "cmp", "int", "sck")
    if all(shot.get(k) is not None for k in needed):
        return tt_qb(shot), None
    p = dict(shot)
    old = sheet_row if sheet_row.get("att") else None
    yds, td, games = g(p, "yds"), g(p, "td"), g(p, "g")
    pct = p["pct"] / 100 if p.get("pct") else None
    if p.get("att") is None:
        p["att"] = yds / (old["yds"] / old["att"] if old else QB_MEDIANS["ypa"])
    if p.get("int") is None:
        p["int"] = old["int"] * td / old["td"] if old and old.get("td") else td / QB_MEDIANS["td_per_int"]
    if p.get("cmp") is None:
        p["cmp"] = p["att"] * (pct or (old["cmp"] / old["att"] if old else QB_MEDIANS["cmp_pct"]))
    if p.get("sck") is None:
        p["sck"] = (old["sck"] / old["g"] if old and old.get("g") else QB_MEDIANS["sck_per_g"]) * games
    return tt_qb(p), "rates from older sheet row" if old else "league-median rates"


APP_KEYS = {
    "QB": {"att": "attempts", "cmp": "completions", "yds": "passYds", "td": "passTD", "int": "interceptions",
           "sck": "sacks", "ratt": "rushAtt", "ryds": "rushYds", "rtd": "rushTD"},
    "RB": {"ratt": "rushAtt", "ryds": "rushYds", "rtd": "rushTD", "fum": "fumbles", "rec": "receptions",
           "recyds": "recYds", "rectd": "recTD"},
    "WR": {"rec": "receptions", "yds": "recYds", "td": "recTD", "fum": "fumbles", "lng": "longest"},
    "TE": {"rec": "receptions", "yds": "recYds", "td": "recTD", "fum": "fumbles", "lng": "longest"},
    "OL": {"blk": "blocks"},
    "LB": {"tkl": "tackles", "int": "interceptions", "sck": "sacks", "ff": "forcedFumbles"},
    "DB": {"tkl": "tackles", "int": "interceptions", "sck": "sacks", "ff": "forcedFumbles"},
    "DL": {"tkl": "tackles", "int": "interceptions", "sck": "sacks", "ff": "forcedFumbles"},
    "K": {"fgm": "fgMade", "fga": "fgAtt", "fgm39": "fgMade39", "fga39": "fgAtt39", "fgm49": "fgMade49", "fga49": "fgAtt49",
          "fgm50": "fgMade50", "fga50": "fgAtt50", "xpm": "xpMade", "xpa": "xpAtt", "lng": "longest"},
}


def to_app_player(p, teams):
    """Player-shaped object (src/types/player.ts) for the games. Unknown stats stay absent."""
    defense = p["pos"] in ("LB", "DB", "DL")
    out = {
        "name": p["n"], "position": p["pos"], "status": "Retired", "isRealLegend": True,
        "team": teams[p["team"]]["name"] if teams.get(p.get("team", ""), {}).get("conference") else "",
        "nickname": p.get("nick"), "era": p.get("era"), "tag": p.get("tag"),
        "games": g(p, "g"), "rings": g(p, "rings"), "mvp": g(p, "mvp"),
        "opoy": g(p, "dpoy") if defense else g(p, "opoy"), "sbmvp": g(p, "sbmvp"), "roty": g(p, "roty"),
        # Raw True Talent by the same per-position formulas as league players; the app applies the league's
        # position factors and derives Dominance / Career Legacy / TPG (see useGamePool)
        "trueTalent": round(qb_true_talent(p, {})[0] if p["pos"] == "QB" else TT_FORMULAS[p["pos"]](p), 2),
        "dominance": 0, "careerLegacy": 0, "tpg": 0,
        # Active real-NFL player: totals are approximate through the 2025 season
        "isCurrentNFL": bool(p.get("current")) or None,
    }
    for src, dst in APP_KEYS[p["pos"]].items():
        if p.get(src) is not None:
            out[dst] = p[src]
    return {k: v for k, v in out.items() if v is not None}


def load_stints() -> dict:
    """Reconstructed career stints (data/y80/stints.json, written by scripts/infer_stints.py)."""
    path = SRC / "stints.json"
    return json.loads(path.read_text()) if path.exists() else {}


def franchise_history(players, teams, cards, stints=None):
    """Full franchise names each league player played for: final team + card former/legacy teams + TEAM_HISTORY
    + every reconstructed stint team."""
    def full(key):
        key = (key or "").split(" (")[0].strip()
        t = teams.get(key)
        return t["name"] if t and t.get("conference") else None

    out = {}
    for p in players:
        if p.get("legend"):
            continue
        team_key = TEAM_FIXES.get(p["n"], p.get("team", ""))
        team_key = CURRENT_CLUB if team_key == "CUR" else team_key
        names = [full(team_key)]
        card = cards.get(p["n"], {})
        names += [full(card.get("former_team")), full(card.get("legacy_team")), full(card.get("retired_team"))]
        names += [full(t) for t in TEAM_HISTORY.get(p["n"], [])]
        names += [full(st["team"]) for st in (stints or {}).get(p["n"], {}).get("stints", [])]
        names = sorted({n for n in names if n})
        if len(names) > 1:
            out[p["n"]] = names
    return out


def inducted_keys() -> set[str]:
    """The Hall of Fame (scripts/hall_of_fame.py: retired players whose frozen score made a ballot), written as the
    sheet's Inducted column; the site's isHallOfFamer() reads it."""
    import hall_of_fame
    return set(hall_of_fame.members())


def player_status(p, sheet_row=None) -> str:
    """Active / Retired (internal only; the UI never shows it): owner status, then the game's team screens, then the
    game's Player HOF screen (retired), then the league sheet; a player with no sheet row is active."""
    return (STATUS_FIXES.get(p["n"]) or ("Active" if p["n"] in ACTIVE_ROSTERS else None)
            or ("Retired" if p["n"] in RETIRED_WITH else None) or (sheet_row or {}).get("st")) or "Active"


# Where a player is best known, by what he did at each club (owner, 2026-11-17: "there needs to be an algorithm for this
# to determine where he's colored"). Points per club: 1 a season, 2 a ring, the awards he won while there (MVP 4,
# OPOY/DPOY 3, Super Bowl MVP 2, Rookie of the Year 1: his career counts rising between two consecutive season-end
# market snapshots, credited to his stint club that season) and 1 per record-board mark he set there (the board counts
# the coach's club; passer and receiver both credited). Award history starts at the first snapshot season, so older
# careers are judged on seasons, rings and records. Ties: more rings there, more seasons, the later club.
CLUB_AWARD_POINTS = {"mvp": 4, "opoy": 3, "dpoy": 3, "sbmvp": 2, "roty": 1}
_SEASON_END = None


def _season_ends():
    """{season: that season's last market snapshot (its season end)}, read once; the history file may be absent."""
    global _SEASON_END
    if _SEASON_END is None:
        _SEASON_END = {}
        path = SRC / "market_history.json"
        if path.exists():
            for snap in market_history.load(path):
                try:
                    _SEASON_END[int(str(snap.get("season", "")).lstrip("Y"))] = snap
                except ValueError:
                    pass
    return _SEASON_END


def club_points(name, pos, runs):
    """{club: points} for one player's stints (see CLUB_AWARD_POINTS)."""
    def club_in(y):
        return next((r["team"] for r in runs if r["from"] <= y <= r["to"]), None)

    pts = {}
    for r in runs:
        pts[r["team"]] = pts.get(r["team"], 0) + (r["to"] - r["from"] + 1) + 2 * len(r.get("rings", []))
    ends = _season_ends()
    key = f"{pos}:{name}"
    for y, snap in sorted(ends.items()):
        prev, club = ends.get(y - 1), club_in(y)
        if not prev or not club:
            continue
        a, b = prev["players"].get(key), snap["players"].get(key)
        if not a or not b:
            continue
        for k, w in CLUB_AWARD_POINTS.items():
            gained = (b.get("s", {}).get(k) or 0) - (a.get("s", {}).get(k) or 0)
            if gained > 0:
                pts[club] = pts.get(club, 0) + w * gained
    first, _, last = name.partition(" ")
    tag = f"{pos} {first[:1]}. {last}" if last else f"{pos} {name}"
    for rec in RECORD_ROWS:
        if tag not in str(rec.get("holder", "")):
            continue
        try:
            club = club_in(int(str(rec.get("year", "")).lstrip("Y")))
        except ValueError:
            club = None
        if club:
            pts[club] = pts.get(club, 0) + 1
    return pts


RECORD_ROWS = json.loads((SRC / "records.json").read_text()).get("records", []) if (SRC / "records.json").exists() else []


def signature_teams(players, teams, stints, sheet=None, legacy=False):
    """The club each league player's card and banners wear: the jersey, helmet and colours.

    Owner rule: "for the banners if its a current team always change to whatever their current team is, the banner
    only takes the best years after they retire since that's what's best known." So an active player always wears
    his current team (club of record), overriding the stint rule and any owner signature_team fact. A retired
    player wears where he was best known: owner facts first (players.<name>.signature_team, then the card's
    legacy_team, "mainly a Seahawk"), else the club with the most points by what he did there (club_points: owner,
    2026-11-17, "there needs to be an algorithm for this to determine where he's colored"); no stints = his club of
    record. Values are full franchise names, like the league CSV's team.

    legacy=True gives where every player is best known, active or not (the retired rule for everyone): the club that
    retires a Hall of Famer's number (owner: Maxwell's number belongs to the Falcons, not the Eagles he plays for now).
    """
    def full(key):
        key = (key or "").split(" (")[0].strip()
        t = teams.get(key) or next((v for v in teams.values() if v.get("name") == key), None)
        return t["name"] if t and t.get("conference") else None

    out = {}
    for p in players:
        if p.get("legend"):
            continue
        name = p["n"]
        team_key = TEAM_FIXES.get(name, p.get("team", ""))
        current = full(CURRENT_CLUB if team_key == "CUR" else team_key)
        owner = SIGNATURE_TEAM.get(name) or CARD_NOTES.get(name, {}).get("legacy_team")
        if not legacy and current and player_status(p, (sheet or {}).get((name, p["pos"]))) == "Active":
            team = current  # still playing: the banner follows him to his current club
        elif full(owner):
            team = full(owner)
        else:
            runs = [s for s in stints.get(name, {}).get("stints", []) if full(s["team"])]
            pts = club_points(name, p["pos"], runs)
            best = max(runs, key=lambda s: (pts.get(s["team"], 0), len(s.get("rings", [])), s["to"] - s["from"] + 1, s["to"]), default=None)
            team = full(best["team"]) if best else current
        if team:
            out[name] = team
    return dict(sorted(out.items()))


def write_player_extras():
    """Card extras from screenshot_extras.json. Single-season lines are intentionally dropped."""
    src = SRC / "screenshot_extras.json"
    if not src.exists():
        return
    extras = json.loads(src.read_text())
    cards = extras.get("player_cards", {})
    for name, notes in CARD_NOTES.items():
        cards[name] = {**cards.get(name, {}), **notes}
    for name, team in RETIRED_WITH.items():
        # Still on a roster: in the game's Hall of Fame but not retired, so no "Retired with"
        extra = {"hof_ingame": True} if name in ACTIVE_ROSTERS else {"retired_team": team, "hof_ingame": True}
        cards[name] = {**cards.get(name, {}), **extra}
    out = {"realNflCareer": {}, "cards": cards,
           "formerNames": {new: old for old, new in extras.get("name_changes", {}).items()},
           "family": extras.get("family", {})}
    for label, stats in extras.get("real_nfl_splits", {}).items():
        name, _, years = label.rpartition(" ")
        if not name or not stats.get("games"):
            continue  # e.g. "Mason Taylor 2025": 0 games, nothing to show
        out["realNflCareer"][name.replace("’", "'")] = {"years": years, **stats}
    stints = load_stints()
    out["franchises"] = franchise_history(json.loads((SRC / "players.json").read_text()),
                                          json.loads((SRC / "teams.json").read_text()), cards, stints)
    out["stints"] = stints
    if NFL:  # his real jersey number (the NFL edition keeps the game's own numbers, not the site's assignment)
        out["realNumbers"] = {f"{q['pos']}:{q['n']}": int(q["nfl"]["number"]) for q in
                              json.loads((SRC / "players.json").read_text())
                              if (q.get("nfl") or {}).get("number") not in (None, "") and str(q["nfl"]["number"]).isdigit()}
    if NFL:  # two-way players (build_players.two_way, a snap-count rule): his other position, its label ("WR/CB") and that career line
        tw = {f"{q['pos']}:{q['n']}": {"p": q["pos2"], "l": q["spos2"], **q["two"]}
              for q in json.loads((SRC / "players.json").read_text()) if q.get("pos2")}
        if tw:
            out["twoWay"] = tw
    if NFL:  # careers from Wikipedia (scripts/nfl/fetch_classics.py): debut, last season, no weekly lines (c), stats the page lacks (m), games estimated (e)
        out["classics"] = {f"{q['pos']}:{q['n']}": {"d": q["nfl"]["debut"], "l": q["nfl"]["last"],
                                                    **({"c": 1} if q["nfl"].get("careerOnly") else {}),
                                                    **({"m": q["nfl"]["missing"]} if q["nfl"].get("missing") else {}),
                                                    **({"e": 1} if q["nfl"].get("gEst") else {})}
                           for q in json.loads((SRC / "players.json").read_text()) if (q.get("nfl") or {}).get("source") == "wikipedia"}
    sheet = {(r["n"], r["pos"]): r for r in json.loads((SRC / "spreadsheet_parsed.json").read_text())}
    out["signatureTeams"] = signature_teams(json.loads((SRC / "players.json").read_text()),
                                            json.loads((SRC / "teams.json").read_text()), stints, sheet)
    # where each player is best known even while he plays (only where it differs from his banner): the club that
    # retires a Hall of Famer's number
    best = signature_teams(json.loads((SRC / "players.json").read_text()),
                           json.loads((SRC / "teams.json").read_text()), stints, sheet, legacy=True)
    out["legacyTeams"] = {n: t for n, t in best.items() if out["signatureTeams"].get(n) != t}
    # owner: the clubs that retired his number, when one club isn't enough (or the best-known club isn't it)
    teams_all = json.loads((SRC / "teams.json").read_text())
    def club(key):
        t = teams_all.get(key) or next((v for v in teams_all.values() if v.get("name") == key), None)
        return t["name"] if t and t.get("conference") else None
    # the club he is best known at (best[n]) leads, so it numbers him; the rest hang the same number
    out["retiredBy"] = {n: sorted([c for c in (club(t) for t in ts) if c], key=lambda c: c != best.get(n))
                        for n, ts in sorted(RETIRED_BY.items())}
    PLAYER_EXTRAS_OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(f"wrote {PLAYER_EXTRAS_OUT.relative_to(ROOT)}: real-NFL splits for {len(out['realNflCareer'])} players")


SPRITE_ENUMS = {
    "skin": {"pale", "light", "tan", "medium", "brown", "deep"},
    "style": {"bald", "buzz", "short", "curly", "twists", "afro", "spikyafro", "freeform", "mohawk", "spiky", "dreads", "crownlocs", "longlocs", "shortlocs", "braids", "cornrows", "long"},
    "facial": {"none", "stubble", "jawline", "shortbeard", "mustache", "goatee", "chinstrap", "beard", "fullbeard"},
    "accessories": {"durag", "visor", "visor-gold", "eyeblack", "earrings", "headband", "sleeve-white", "sleeve-black", "sleeve-team",
                    "wristbands", "gloves-white", "gloves-black", "tattoos", "armbands", "bandana", "hoops"},
    "build": {"normal", "big", "huge"},
    "height": {"normal", "tall"},
    "face": {"oval", "defined", "chiseled"},
    "nose": {"straight"},
    "stubble": {"dense"},
    "expr": {"line", "grimace", "smile", "open", "stern", "exalted", "grin"},
    # Pupil colour (faces.ts EYE_COLORS), or a #hex
    "eyeColor": {"dark", "brown", "hazel", "green", "blue", "grey"},
}
HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{3,8}$")
# Pose keys and their names live in src/components/collection/art/sprite/poses.ts (shown in the Art lab); a lock may use
# either ("cel-heisman" or "Heisman pose"); old short names still work
SPRITE_POSE = re.compile(r"^(qb|rb|wr|te|ol|dl|lb|db|cel|sig)-[a-z]+$|^(qb|rb|wr|ol|def|heisman|lambeau)$")
_POSES_TS = Path(__file__).resolve().parent.parent / "src/components/collection/art/sprite/poses.ts"


def _pose_norm(s):
    return re.sub(r"[^a-z0-9]+", " ", re.sub(r"^signature:\s*", "", s.lower())).strip()


SPRITE_POSE_NAMES = {_pose_norm(n) for _, n in re.findall(r"\['([a-z]+-[a-z]+)', '([^']+)'\]", _POSES_TS.read_text())} if _POSES_TS.exists() else set()


def sprite_pose_ok(pose):
    return bool(SPRITE_POSE.match(pose)) or _pose_norm(pose) in SPRITE_POSE_NAMES


def write_sprites(players):
    """Locked sprite looks (data/y80/sprites.json) → public/data/sprites.json, validated against the league."""
    src = SRC / "sprites.json"
    if not src.exists():
        return
    looks = json.loads(src.read_text()).get("players", {})
    names = {p["n"] for p in players if not p.get("legend")}
    out = {}
    for name, look in looks.items():
        if name not in names:
            print(f"warn: sprites.json: {name} is not a league player (skipped)")
            continue
        bad = [f"{k}={look.get(k)}" for k in ("skin", "facial", "build", "height", "face", "nose", "expr", "stubble")
               if look.get(k) is not None and look[k] not in SPRITE_ENUMS["skin" if k == "skin" else k]]
        eye = look.get("eyeColor")
        if eye is not None and not (eye in SPRITE_ENUMS["eyeColor"] or (isinstance(eye, str) and HEX_COLOR.match(eye))):
            bad.append(f"eyeColor={eye}")
        if look.get("pose") is not None and not sprite_pose_ok(str(look["pose"])):
            bad.append(f"pose={look['pose']}")
        hair = look.get("hair") or {}
        if hair.get("style") is not None and hair["style"] not in SPRITE_ENUMS["style"]:
            bad.append(f"hair.style={hair['style']}")
        bad += [f"accessory {a}" for a in look.get("accessories", []) if a not in SPRITE_ENUMS["accessories"]]
        if bad:
            print(f"warn: sprites.json: {name}: unknown {', '.join(bad)}")
        image = look.get("image")
        if image and not (SPRITE_IMAGES / image).exists():
            print(f"warn: sprites.json: {name}: image public/data/sprites/{image} not found (generated sprite used)")
            image = None
        entry = {k: v for k, v in look.items() if k not in ("notes", "image")}
        if image:
            entry["image"] = image
        out[name] = entry
    SPRITES_OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False))
    custom = sum(1 for e in out.values() if e.get("image"))
    print(f"wrote {SPRITES_OUT.relative_to(ROOT)}: {len(out)} locked sprite looks ({custom} custom images)")


def main():
    global OUT
    cut = os.environ.get("RV_NFL_CUT") if NFL else None  # NFL edition: the league as it stood at the end of a season
    if cut:
        ends = json.loads((ROOT / "data" / "nfl" / "season_ends.json").read_text())
        players = [line[cut] for line in ends.values() if cut in line]
        OUT = ROOT / "data" / "nfl" / "cuts" / f"{cut}.csv"
    else:
        players = json.loads((SRC / "players.json").read_text())
    sheet = json.loads((SRC / "spreadsheet_parsed.json").read_text())
    teams = json.loads((SRC / "teams.json").read_text())
    by_key = {(p["n"], p["pos"]): p for p in sheet}

    # Verify the formulas still reproduce the sheet before trusting them.
    for p in sheet:
        f = tt_qb if p["pos"] == "QB" else TT_FORMULAS.get(p["pos"])
        if f and p.get("tt") and abs(f(p) - p["tt"]) > 0.05:
            print(f"warn: {p['n']} ({p['pos']}) sheet TT {p['tt']} vs formula {f(p):.2f}")

    # NFL edition: a Wikipedia career lacks some stats for its era (tackles before the 1990s: nfl.missing). The cell stays blank in the
    # CSV and True Talent is scored on the stats that exist: the present terms are re-normalised by the share the missing terms carry in
    # complete careers of the position (players with 50+ games), never a zero and never an imputed stat.
    TERMS = {"LB": {"tkl": 0.4, "int": 10, "sck": 10, "ff": 10}, "DB": {"tkl": 0.1512, "int": 12.6, "sck": 2.5241, "ff": 3.78},
             "DL": {"tkl": 0.55, "sck": 5.5, "ff": 2.75}}
    share = {}
    if NFL:
        for pos_, terms in TERMS.items():
            full = [q for q in players if q["pos"] == pos_ and (q.get("g") or 0) >= 50 and not (q.get("nfl") or {}).get("missing")
                    and all(q.get(k) is not None for k in terms)]
            tot = sum(TT_FORMULAS[pos_](q) for q in full) or 1
            for k, w in terms.items():
                share[(pos_, k)] = sum(w * (q.get(k) or 0) for q in full) / tot
    estimated = []
    estimated_fields = []
    out = {pos: [] for pos in ("QB", "RB", "WR", "TE", "OL", "LB", "DB", "DL", "K")}
    legends = [p for p in players if p.get("legend")]
    for p in players:
        if p.get("legend"):
            continue  # real-NFL legends live in the games only
        sheet_row = by_key.get((p["n"], p["pos"]), {})
        shot = {k: v for k, v in p.items() if v is not None}
        # Screenshots win; the sheet fills stats the screenshots didn't capture. When the screenshot
        # is a newer career snapshot, the sheet's counting stats are scaled up to it (and flagged).
        p, scaled = fill_from_sheet(shot, sheet_row)
        if scaled:
            estimated_fields.append(f"{p['n']} ({', '.join(scaled)})")
        if p["pos"] == "QB":
            tt, note = qb_true_talent(shot, sheet_row)
            if note:
                estimated.append(f"{p['n']} ({note})")
        else:
            miss = [k for k in ((p.get("nfl") or {}).get("missing") or []) if p.get(k) is None and (p["pos"], k) in share]
            filled = {**p, **{k: 0 for k in miss}} if miss else p
            tt = TT_FORMULAS[p["pos"]](filled) / max(0.2, 1 - sum(share[(p["pos"], k)] for k in miss)) if miss else TT_FORMULAS[p["pos"]](p)

        team_key = TEAM_FIXES.get(p["n"], p.get("team", ""))
        if team_key == "CUR":
            team_key = CURRENT_CLUB
        # Only real franchises count; teams.json's UNK/CUR placeholders have no conference.
        team = teams[team_key]["name"] if teams.get(team_key, {}).get("conference") else ""
        # In the game's Hall of Fame = retired (internal only; the UI never shows status)
        status = player_status(p, sheet_row)
        out[p["pos"]].append({**p, "_tt": round(tt, 2), "_team": team, "_status": status})

    award = lambda p: g(p, "dpoy") if p["pos"] in ("LB", "DB", "DL") else g(p, "opoy")
    sections = {
        "QB": (["Att", "Cmp", "Pass Yds", "Pass TD", "INT", "Sacks", "Att", "Rush Yds", "Rush TD"],
               ["att", "cmp", "yds", "td", "int", "sck", "ratt", "ryds", "rtd"], "OPOY"),
        "RB": (["Rush Att", "Rush Yds", "Rush TD", "Fum", "Rec", "Rec Yds", "Rec TD"],
               ["ratt", "ryds", "rtd", "fum", "rec", "recyds", "rectd"], "OPOY"),
        "WR": (["Rec", "Rec Yds", "TDs", "Fumbles", "Longest"], ["rec", "yds", "td", "fum", "lng"], "OPOY"),
        "TE": (["Rec", "Rec Yds", "TDs", "Fumbles", "Longest"], ["rec", "yds", "td", "fum", "lng"], "OPOY"),
        "OL": (["Blocks"], ["blk"], "OPOY"),
        "LB": (["Tackles", "INT", "Sacks", "FF"], ["tkl", "int", "sck", "ff"], "DPOY"),
        "DB": (["Tackles", "INT", "Sacks", "FF"], ["tkl", "int", "sck", "ff"], "DPOY"),
        "DL": (["Tackles", "INT", "Sacks", "FF"], ["tkl", "int", "sck", "ff"], "DPOY"),
        "K": (["FGM", "FGA", "FGM 0-39", "FGA 0-39", "FGM 40-49", "FGA 40-49", "FGM 50+", "FGA 50+", "XPM", "XPA", "Longest"],
              ["fgm", "fga", "fgm39", "fga39", "fgm49", "fga49", "fgm50", "fga50", "xpm", "xpa", "lng"], "OPOY"),
    }

    if NFL:
        # skill-trait stats the weekly data carries only in some seasons, with the exposure in those same seasons (build_players.py)
        TGT = (["Targets", "Rec on targets"], ["tgt", "tgr"])
        TFL = (["TFL", "TFL games"], ["tfl", "tflg"])
        PD = (["PD", "PD games"], ["pd", "pdg"])
        PEN = (["Penalties", "Starts since 2013"], ["pen", "penst"])
        for pos_, (lab_, key_) in (("OL", PEN), ("RB", TGT), ("WR", TGT), ("TE", TGT), ("LB", TFL), ("DL", TFL), ("DB", PD)):
            labels_, keys_, award_ = sections[pos_]
            sections[pos_] = ([*labels_, *lab_], [*keys_, *key_], award_)

    inducted = inducted_keys()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", newline="") as fh:
        w = csv.writer(fh)
        # The season tag (the owner's last coached season) is read back by the site header; never hard-code it
        season = cut or max(s["year"] for s in json.loads((SRC / "coach.json").read_text())["seasons"])
        w.writerow([f"NFL League Analysis — {season} (generated by scripts/build_league_data.py)" if NFL
                    else f"Retro Bowl League Analysis — Y{season} (generated by scripts/build_league_data.py)"])
        w.writerow([])
        for pos, (labels, keys, award_label) in sections.items():
            w.writerow([pos])
            w.writerow(["Name", "Status", "Team", "Games", *labels, "Rings", "MVP", award_label, "SBMVP", "ROTY",
                        "True Talent", "Dominance", "Career Legacy", "TPG", "Nicknames", "Inducted"])
            for p in sorted(out[pos], key=lambda r: -r["_tt"]):
                stats = ["" if p.get(k) is None else p[k] for k in keys]
                w.writerow([p["n"], p["_status"], p["_team"], g(p, "g"), *stats, g(p, "rings"), g(p, "mvp"), award(p),
                            g(p, "sbmvp"), g(p, "roty"), p["_tt"], "", "", "", p.get("nick", ""),
                            "Y" if f'{pos}:{p["n"]}' in inducted else ""])
            w.writerow([])

    if cut:
        print(f"season {cut}: {len(players)} players")
        return
    if NFL:
        legends = []
    elif EXTRA_LEGENDS.exists():
        by_key = {(p["n"], p["pos"]): p for p in legends}
        for extra in json.loads(EXTRA_LEGENDS.read_text()):
            have = by_key.get((extra["n"], extra["pos"]))
            if have is None:
                legends.append(extra)
            else:
                # Same legend in both files: keep the save's values, fill any stat the save didn't record
                # (attempts, completions, tackles…) so rate stats and real-life comps work.
                for k, v in extra.items():
                    if have.get(k) is None and v is not None:
                        have[k] = v
    photos = json.loads(LEGEND_PHOTOS.read_text()) if LEGEND_PHOTOS.exists() else {}
    legend_rows = []
    for p in legends:
        row = to_app_player(p, teams)
        ph = photos.get(p["n"], {})
        if ph.get("url"):
            row["photo"] = {"url": ph["url"], "page": ph.get("page"), "author": ph.get("author"), "license": ph.get("license")}
        legend_rows.append(row)
    LEGENDS_OUT.write_text(json.dumps(legend_rows, indent=1, ensure_ascii=False))
    print(f"wrote {LEGENDS_OUT.relative_to(ROOT)}: {len(legends)} legends (games only)")

    # League players kept for stats but left out of the games (in_games: 0, short careers)
    excluded = [f"{p['pos']}:{p['n']}" for p in players if p.get("in_games") == 0 and not p.get("legend")]
    GAME_EXCLUSIONS_OUT.write_text(json.dumps({"excludeFromGames": excluded}, indent=1, ensure_ascii=False))
    print(f"wrote {GAME_EXCLUSIONS_OUT.relative_to(ROOT)}: {len(excluded)} league players out of the games")

    write_player_extras()
    write_sprites(players)

    total = sum(len(v) for v in out.values())
    print(f"wrote {OUT.relative_to(ROOT)}: {total} players")
    print("Stats scaled from an older sheet row (estimates):", "; ".join(estimated_fields) or "none")
    print("QB True Talent with estimated inputs:", ", ".join(estimated) or "none")
    unassigned = [p["n"] for v in out.values() for p in v if not p["_team"]]
    print("no team:", ", ".join(unassigned) or "none")


if __name__ == "__main__":
    if "--extras" in sys.argv:
        # after the market snapshot (npm run rebuild): the best-known clubs read the season-end snapshots, so a
        # season the snapshot just added counts on the same rebuild (two rebuilds stay byte-identical)
        write_player_extras()
    else:
        main()

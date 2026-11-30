#!/usr/bin/env python3
"""NFL edition: the career rating (CAR) and career grade, public/data/nfl/career_rating.json.

    python3 scripts/nfl/career_rating.py

Owner-approved model (2026-11-23, experiments rounds 1-3): career score = 70% EFFICIENCY + 30% PRODUCTION AND HONOURS.
  efficiency   nflverse weekly stats 1999-2026, per position: (1) every rate is measured against THAT season's league
               rate at the position (era adjustment), summed over the career by exposure; (2) empirical-Bayes
               reliability shrinkage n / (n + k) toward the qualified position mean, k from the data per stat (between-player
               signal vs sampling noise of the weekly rows); (3) position weights fitted by ridge NNLS (non-negative) on
               next-season value per game (QB/RB/WR/TE EPA per game, defenders a playmaking composite; seasons 2001-2017),
               with structure imposed: RB rushing 45% / receiving 45% / shared 10%, WR/TE per-target efficiency 40% /
               per-game volume 40% / rest 20%, and stats with no signal (k >= 5,000: RB and WR/TE fumbles, DL interceptions)
               at weight 0. The weighted z-score is ranked among qualified players.
  production   career totals (QB pass yds + TD, RB scrimmage, WR/TE receiving, defenders tackles / sacks / INT / FF), 70%,
               and seasons as a qualified starter (longevity, 1999 on), 30%: percentiles among qualified players.
  honours      raw points, uncapped (MVP 30, OPOY / DPOY 18, SB MVP 12, ring 10, ROY 2), scaled to the position's maximum
               among qualified players, zero = 0.
  score        0.5 x efficiency + 0.5 x (0.5 production + 0.5 honours) (owner tested 70/30, 60/40, 50/50 on 2026-11-23; 50/50 had the best Hall of Fame AUC on retirees); a career that starts before 1999 takes its efficiency from CAREER-TOTAL rates against the real league averages of the seasons he played, flagged; its efficiency is shrunk toward the mean by the share of the career-totals traits it actually has (COV_P, docs/STATS_REFERENCE.md).
  CAR          the score's percentile among qualified players (S = top 10%), then rating = 62 + 37 x (pct / 100) ^ 2.5.
Qualified = QB 1,500 attempts, RB 500 carries, WR / TE 150 catches, LB / DB / DL 48 games. Offensive linemen have no weekly
data and keep the League Score rating (src/config/ovr.ts). Deterministic. The site only reads the number.
"""
import csv
import gzip
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy.optimize import nnls

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "data" / "nfl-cache"
OUT = ROOT / "public" / "data" / "nfl" / "career_rating.json"
NOW = 2026
ZERO_K = 5000
COV_P = float(os.environ.get("RV_COV_P", 0.7))   # evidence shrink for career-totals efficiency built from few traits (see TOT_EFF)
EFF_SHARE = float(os.environ.get("RV_EFF_SHARE", 0.5))   # efficiency's share of the career score; production and honours split the rest evenly

players = json.loads((ROOT / "data/y80/players.json").read_text())
byk = {f"{p['pos']}:{p['n']}": p for p in players}
gmap = {p["nfl"]["gsis"]: (p["pos"], f"{p['pos']}:{p['n']}") for p in players if p.get("nfl") and p["nfl"].get("gsis")}
key_of = {gs: k for gs, (_, k) in gmap.items()}
pos_of = {gs: pos for gs, (pos, _) in gmap.items()}


def fl(x):
    try:
        return float(x)
    except Exception:
        return 0.0


def spec(pos):
    g = lambda r: 1.0
    if pos == "QB":
        return {"ya": (lambda r: r["passing_yards"], lambda r: r["attempts"]), "cmp": (lambda r: r["completions"], lambda r: r["attempts"]),
                "td": (lambda r: r["passing_tds"], lambda r: r["attempts"]), "int": (lambda r: r["passing_interceptions"], lambda r: r["attempts"]),
                "sack": (lambda r: r["sacks_suffered"], lambda r: r["attempts"] + r["sacks_suffered"]),
                "epa_db": (lambda r: r["passing_epa"], lambda r: r["attempts"] + r["sacks_suffered"]),
                "cpoe": (lambda r: r["passing_cpoe"] * r["attempts"], lambda r: r["attempts"]),
                "rush_epa": (lambda r: r["rushing_epa"], lambda r: r["attempts"] + r["sacks_suffered"])}
    if pos == "RB":
        t = lambda r: r["carries"] + r["receptions"]
        return {"ypc": (lambda r: r["rushing_yards"], lambda r: r["carries"]), "repa_c": (lambda r: r["rushing_epa"], lambda r: r["carries"]),
                "ypt": (lambda r: r["rushing_yards"] + r["receiving_yards"], t), "rec_epa_t": (lambda r: r["receiving_epa"], lambda r: r["targets"]),
                "td_touch": (lambda r: r["rushing_tds"] + r["receiving_tds"], t), "fum_touch": (lambda r: r["rushing_fumbles"] + r["receiving_fumbles"], t),
                "catch": (lambda r: r["receptions"], lambda r: r["targets"]), "tgt_g": (lambda r: r["targets"], g), "ryds_g": (lambda r: r["rushing_yards"], g)}
    if pos in ("WR", "TE"):
        return {"ypr": (lambda r: r["receiving_yards"], lambda r: r["receptions"]), "ypt": (lambda r: r["receiving_yards"], lambda r: r["targets"]),
                "epa_t": (lambda r: r["receiving_epa"], lambda r: r["targets"]), "td_rec": (lambda r: r["receiving_tds"], lambda r: r["receptions"]),
                "catch": (lambda r: r["receptions"], lambda r: r["targets"]), "fum_rec": (lambda r: r["rushing_fumbles"] + r["receiving_fumbles"], lambda r: r["receptions"]),
                "yac_rec": (lambda r: r["receiving_yards_after_catch"], lambda r: r["receptions"]), "tgt_g": (lambda r: r["targets"], g),
                "recyds_g": (lambda r: r["receiving_yards"], g)}
    if pos in ("LB", "DB", "DL"):
        return {"tkl_g": (lambda r: r["def_tackles_solo"] + r["def_tackle_assists"], g), "sack_g": (lambda r: r["def_sacks"], g),
                "int_g": (lambda r: r["def_interceptions"], g), "ff_g": (lambda r: r["def_fumbles_forced"], g),
                "pd_g": (lambda r: r["def_pass_defended"], g), "tfl_g": (lambda r: r["def_tackles_for_loss"], g), "qbh_g": (lambda r: r["def_qb_hits"], g)}
    return {}


SPECS = {p: spec(p) for p in ("QB", "RB", "WR", "TE", "LB", "DB", "DL")}
STATS = {p: list(s) for p, s in SPECS.items()}
POS = list(STATS)
LOWER = {"int", "sack", "fum_touch", "fum_rec"}
MAINSTAT = {"QB": "ya", "RB": "ypc", "WR": "ypt", "TE": "ypt", "LB": "tkl_g", "DB": "tkl_g", "DL": "tkl_g"}
THR_SEASON = {"QB": 150, "RB": 60, "WR": 30, "TE": 30, "LB": 10, "DB": 10, "DL": 10}
COLS = ["passing_yards", "attempts", "completions", "passing_tds", "passing_interceptions", "sacks_suffered", "passing_epa", "passing_cpoe", "rushing_epa",
        "rushing_yards", "carries", "rushing_tds", "receptions", "targets", "receiving_yards", "receiving_tds", "receiving_epa", "receiving_yards_after_catch",
        "rushing_fumbles", "receiving_fumbles", "def_tackles_solo", "def_tackle_assists", "def_sacks", "def_interceptions", "def_fumbles_forced",
        "def_pass_defended", "def_tackles_for_loss", "def_qb_hits"]
sgn = lambda st: -1.0 if st in LOWER else 1.0


def pctof(sorted_vals, v):
    n = len(sorted_vals)
    if n <= 1 or not np.isfinite(v):
        return float("nan")
    below = np.searchsorted(sorted_vals, v, "left")
    ties = np.searchsorted(sorted_vals, v, "right") - below
    return 100 * (below + (ties - 1) / 2) / (n - 1) if ties > 0 else 100 * below / n


# ---------- weekly stats -> per player-season sums
acc = defaultdict(lambda: {"g": 0})
LGW = defaultdict(lambda: defaultdict(float))   # league-wide weekly sums per season (every player row), the same definitions as the PFR totals
TGAMES = defaultdict(set)
for y in range(1999, NOW + 1):
    with gzip.open(CACHE / f"stats_player_week_{y}.csv.gz", "rt") as fh:
        for r in csv.DictReader(fh):
            if r["season_type"] != "REG":
                continue
            lw = LGW[y]
            TGAMES[y].add((r.get("team"), r.get("week")))
            for c_, k_ in (("completions", "cmp"), ("attempts", "att"), ("passing_yards", "pyds"), ("passing_tds", "ptd"), ("passing_interceptions", "int"),
                           ("sacks_suffered", "sacked"), ("carries", "ratt"), ("rushing_yards", "ryds"), ("rushing_tds", "rtd"), ("def_sacks", "dsacks"),
                           ("def_interceptions", "dint")):
                lw[k_] += fl(r.get(c_))
            m = gmap.get(r["player_id"])
            if not m or m[0] not in SPECS:
                continue
            row = {c: fl(r.get(c)) for c in COLS}
            a = acc[(r["player_id"], y)]
            a["g"] += 1
            a["pos"] = m[0]
            for name, (nf, df) in SPECS[m[0]].items():
                n, d = nf(row), df(row)
                s = a.setdefault(name, [0.0] * 5)
                s[0] += n; s[1] += d; s[2] += n * n; s[3] += n * d; s[4] += d * d
            raw = a.setdefault("raw", defaultdict(float))
            for c in COLS:
                raw[c] += row[c]
by_pos_season = defaultdict(list)
for (gs, y), a in acc.items():
    by_pos_season[(a["pos"], y)].append((gs, a))
main_exp = lambda a, pos: a[MAINSTAT[pos]][1] if MAINSTAT[pos] in a else 0.0


def qualified(p):
    pos = p["pos"]
    g = lambda k: p.get(k) or 0
    return {"QB": g("att") >= 1500, "RB": g("ratt") >= 500, "WR": g("rec") >= 150, "TE": g("rec") >= 150}.get(pos, g("g") >= 48 if pos in SPECS else False)


qual = {k: qualified(p) for k, p in byk.items()}

# ---------- era adjustment, reliability, career excess
lg = {}
for (pos, y), lst in by_pos_season.items():
    for st in STATS[pos]:
        n = sum(a[st][0] for _, a in lst if st in a); d = sum(a[st][1] for _, a in lst if st in a)
        lg[(pos, y, st)] = n / d if d > 0 else 0.0


def excess(a, pos, y, st):
    if st not in a or a[st][1] <= 0:
        return None
    return a[st][0] - lg[(pos, y, st)] * a[st][1], a[st][1]


K = {}
for pos in POS:
    for st in STATS[pos]:
        xs, ds, ss, den_tot = [], [], 0.0, 0.0
        for y in range(2000, NOW):
            for gs, a in by_pos_season.get((pos, y), []):
                if main_exp(a, pos) < THR_SEASON[pos] or st not in a:
                    continue
                num, den, n2, nd, d2 = a[st]
                if den < 10:
                    continue
                r = num / den
                ss += n2 - 2 * r * nd + r * r * d2; den_tot += den - d2 / den
                xs.append(r - lg[(pos, y, st)]); ds.append(den)
        xs, ds = np.array(xs), np.array(ds)
        sig2 = ss / den_tot
        tau2 = xs.var() - np.mean(sig2 / ds)
        K[(pos, st)] = sig2 / tau2 if tau2 > 1e-12 else 1e9
career = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))
seasons_of = defaultdict(list)
for (gs, y), a in acc.items():
    seasons_of[gs].append(y)
    for st in STATS[a["pos"]]:
        e = excess(a, a["pos"], y, st)
        if e:
            career[gs][st][0] += e[0]; career[gs][st][1] += e[1]
MU = {}
for pos in POS:
    for st in STATS[pos]:
        v = [career[gs][st][0] / career[gs][st][1] for gs in career if pos_of[gs] == pos and career[gs][st][1] > 0 and qual.get(key_of[gs])]
        MU[(pos, st)] = float(np.mean(v)) if v else 0.0


def shrunk_career(gs, pos, st):
    e, d = career[gs][st]
    if d <= 0:
        return None
    mu, k = MU[(pos, st)], K[(pos, st)]
    return mu + (e / d - mu) * d / (d + k)


# ---------- season rows (career-to-date prior) for the weight fit
cum = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))
SEAS = {}
for y in range(1999, NOW + 1):
    for pos in POS:
        for gs, a in by_pos_season.get((pos, y), []):
            row = {}
            for st in STATS[pos]:
                e = excess(a, pos, y, st)
                if not e:
                    continue
                pe, pd_ = cum[gs][st]
                mu, k = MU[(pos, st)], K[(pos, st)]
                p0 = mu + ((pe / pd_) - mu) * pd_ / (pd_ + k) if pd_ > 0 else mu
                row[st] = p0 + (e[0] / e[1] - p0) * e[1] / (e[1] + k)
            SEAS[(gs, y)] = row
    for pos in POS:
        for gs, a in by_pos_season.get((pos, y), []):
            for st in STATS[pos]:
                e = excess(a, pos, y, st)
                if e:
                    cum[gs][st][0] += e[0]; cum[gs][st][1] += e[1]


def zpool(rows, pos):
    sts = STATS[pos]; M = np.full((len(rows), len(sts)), np.nan)
    for i, (_, r) in enumerate(rows):
        for j, st in enumerate(sts):
            if st in r:
                M[i, j] = r[st] * sgn(st)
    mu = np.nanmean(M, axis=0); sd = np.nanstd(M, axis=0); sd[sd == 0] = 1
    return (M - mu) / sd


def target_value(a, pos):
    g = max(1, a["g"])
    if pos == "QB": return (a["epa_db"][0] + a["rush_epa"][0]) / g
    if pos == "RB": return (a["repa_c"][0] + a["rec_epa_t"][0]) / g
    if pos in ("WR", "TE"): return a["epa_t"][0] / g
    r = a["raw"]
    return (3 * r["def_sacks"] + 4 * r["def_interceptions"] + 3 * r["def_fumbles_forced"] + r["def_pass_defended"] + 1.5 * r["def_tackles_for_loss"] + r["def_qb_hits"] + 0.3 * (r["def_tackles_solo"] + r["def_tackle_assists"])) / g


ROWS = defaultdict(list)
for pos in POS:
    for y in range(2000, NOW):
        pool = [(gs, SEAS[(gs, y)]) for gs, a in by_pos_season.get((pos, y), []) if main_exp(a, pos) >= THR_SEASON[pos]]
        if len(pool) < 12:
            continue
        Z = zpool(pool, pos)
        for i, (gs, _) in enumerate(pool):
            a1 = acc.get((gs, y + 1))
            nxt = target_value(a1, pos) if a1 and a1.get("pos") == pos and a1["g"] >= 8 and y + 1 < NOW else None
            ROWS[pos].append({"y": y, "z": Z[i], "next": nxt})
for pos in POS:
    by = defaultdict(list)
    for r in ROWS[pos]:
        if r["next"] is not None:
            by[r["y"]].append(r)
    for y, lst in by.items():
        v = np.array([r["next"] for r in lst]); m, s = v.mean(), v.std() or 1
        for r in lst:
            r["ny"] = (r["next"] - m) / s


def fit(pos):
    tr = [r for r in ROWS[pos] if r.get("ny") is not None and r["y"] <= 2017 and not np.isnan(r["z"]).any()]
    X = np.array([r["z"] for r in tr]); y = np.array([r["ny"] for r in tr])

    def solve(X, y, a):
        A = np.vstack([X, np.sqrt(a) * np.eye(X.shape[1])]); b = np.concatenate([y, np.zeros(X.shape[1])])
        return nnls(A, b)[0]
    best = None; folds = np.arange(len(tr)) % 5
    for a in (1, 10, 100, 300, 1000, 3000):
        err = 0
        for f in range(5):
            w = solve(X[folds != f], y[folds != f], a); err += ((X[folds == f] @ w - y[folds == f]) ** 2).sum()
        if best is None or err < best[0]:
            best = (err, a)
    w = solve(X, y, best[1])
    return w / w.sum() if w.sum() > 0 else np.ones_like(w) / len(w)


GROUPS_RB = {"rush": ["ypc", "repa_c", "ryds_g"], "rec": ["rec_epa_t", "catch", "tgt_g"], "mix": ["ypt", "td_touch"]}
GROUPS_REC = {"eff": ["ypt", "epa_t"], "vol": ["recyds_g", "tgt_g"], "rest": ["catch", "td_rec", "ypr", "yac_rec"]}


def revised_weights(pos):
    sts = STATS[pos]; w = {st: float(x) for st, x in zip(sts, fit(pos))}
    for st in sts:
        if K[(pos, st)] >= ZERO_K:
            w[st] = 0.0   # no signal: no weight, no tile

    def spread(group, share):
        tot = sum(w[s] for s in group)
        for s in group:
            w[s] = share * (w[s] / tot if tot > 0 else 1 / len(group))
    if pos == "RB":
        spread(GROUPS_RB["rush"], .45); spread(GROUPS_RB["rec"], .45); spread(GROUPS_RB["mix"], .10); w["fum_touch"] = 0.0
    if pos in ("WR", "TE"):
        spread(GROUPS_REC["eff"], .40); spread(GROUPS_REC["vol"], .40); spread(GROUPS_REC["rest"], .20); w["fum_rec"] = 0.0
    tot = sum(w.values())
    return {s: w[s] / tot for s in sts}


W = {pos: revised_weights(pos) for pos in POS}

# ---------- career efficiency percentile among qualified players (players with weekly data)
EFF = {}
for pos in POS:
    ids = [gs for gs in career if pos_of[gs] == pos]
    Z = np.full((len(ids), len(STATS[pos])), np.nan)
    for i, gs in enumerate(ids):
        for j, st in enumerate(STATS[pos]):
            v = shrunk_career(gs, pos, st)
            if v is not None:
                Z[i, j] = v * sgn(st)
    qm = np.array([bool(qual.get(key_of[gs])) for gs in ids])
    mu = np.nanmean(Z[qm], axis=0); sd = np.nanstd(Z[qm], axis=0); sd[sd == 0] = 1
    Zs = (Z - mu) / sd; w = np.array([W[pos][s] for s in STATS[pos]]); sc = []
    for i in range(len(ids)):
        ok = ~np.isnan(Zs[i]); sc.append(float((Zs[i][ok] * w[ok]).sum() / w[ok].sum()) if w[ok].sum() > 0 else np.nan)
    sc = np.array(sc); qs = np.sort(sc[qm & np.isfinite(sc)])
    for i, gs in enumerate(ids):
        if np.isfinite(sc[i]):
            EFF[key_of[gs]] = pctof(qs, sc[i])

# ---------- efficiency from CAREER TOTALS for players without full weekly data (classics, partial careers)
# Same traits as the weekly model where the totals allow; every rate is measured against peers whose careers centre within
# 5 years of his (everyone in the data with career totals); shrunk by the same k; the position weights mapped to the traits
# that exist and re-normalised (a missing stat is skipped, never a zero).
WEEKLY_G = defaultdict(int)
for (gs, y), a_ in acc.items():
    WEEKLY_G[key_of[gs]] += a_["g"]
weekly_span = defaultdict(list)
for (gs, y), a_ in acc.items():
    weekly_span[key_of[gs]].append(y)


def centre(k):
    p = byk[k]; nf = p.get("nfl") or {}
    if nf.get("debut") and nf.get("last"):
        return (nf["debut"] + nf["last"]) / 2
    ys = weekly_span.get(k)
    if ys:
        return (min(ys) + max(ys)) / 2
    return None


def num_of(p, key):
    v = p.get(key)
    return float(v) if isinstance(v, (int, float)) else None


def tot_traits(p):
    """{trait: (num, den, weight/k stat name, lower-is-better)} from a players.json row; missing inputs drop the trait."""
    n = lambda k: num_of(p, k)
    g = n("g") or 0
    pos = p["pos"]; out = {}
    def add(name, num, den, stat):
        if num is not None and den and den > 0:
            out[name] = (num, den, stat)
    if pos == "QB":
        att = n("att")
        add("ya", n("yds"), att, "ya"); add("cmp", n("cmp"), att, "cmp"); add("td", n("td"), att, "td"); add("int", n("int"), att, "int")
    elif pos == "RB":
        ratt, rec = n("ratt"), n("rec")
        touches = (ratt or 0) + (rec or 0) if ratt is not None and rec is not None else None
        add("ypc", n("ryds"), ratt, "ypc")
        if touches and n("recyds") is not None and n("ryds") is not None:
            add("ypt", n("ryds") + n("recyds"), touches, "ypt")
        if touches and n("rtd") is not None and n("rectd") is not None:
            add("td_touch", n("rtd") + n("rectd"), touches, "td_touch")
        add("ryds_g", n("ryds"), g, "ryds_g")
    elif pos in ("WR", "TE"):
        rec = n("rec")
        add("ypr", n("yds"), rec, "ypr"); add("td_rec", n("td"), rec, "td_rec"); add("recyds_g", n("yds"), g, "recyds_g"); add("rec_g", rec, g, "tgt_g")
    else:
        add("tkl_g", n("tkl"), g, "tkl_g"); add("sack_g", n("sck"), g, "sack_g"); add("int_g", n("int"), g, "int_g"); add("ff_g", n("ff"), g, "ff_g")
    return out


TOT = {}
for k, p in byk.items():
    if p["pos"] in SPECS:
        t = tot_traits(p)
        if t:
            TOT[k] = (centre(k), t)

# ---- the baseline: the league average of the seasons he played (owner, 2026-11-23: peer pools of 1980s greats were selection bias).
# 1999+ seasons: the weekly league rate of his position (`lg`, and receptions / yards per player-game for rec_g, recyds_g).
# 1970-1998: real league totals per season (Pro Football Reference's yearly pages through web.archive.org copies, parsed by
# scripts/nfl/league_totals.py into the git-ignored data/nfl/league_cache/): Y/A, Cmp%, TD%, INT% (QBs, directly), and for the
# other traits the league series as a ratio to its 1999-2003 level times his position's 1999-2003 weekly rate (so a WR's yards per
# catch sits at the WR level, not the all-receiver level): Y/C, Y/R, TD per catch, catches, yards and rush yards per team-game,
# sacks (from 1982) and INT per team-game. Tackles and forced fumbles have no pre-1999 league data: the 1999-2003 constant.
# Seasons before 1970 use 1970. His baseline is the mean over debut..last (equal weight per season).
# league totals 1970-1998 (scripts/nfl/league_totals.py from cached Pro Football Reference pages): the committed copy in
# data/nfl/ (so the automatic refresh can run without the page cache), else the local cache
_LT = ROOT / "data/nfl/league_totals.json"
if not _LT.exists():
    _LT = ROOT / "data/nfl/league_cache/league_totals.json"
LT = {int(y): v for y, v in json.loads(_LT.read_text()).items()}
REF = range(1999, 2004)
LI = {}   # league index series per name per season
for y in range(1970, NOW + 1):
    if y < 1999:
        t = LT[y]; tg = t["team_games"]
        att, cmp_ = t["pass_att"], t["pass_cmp"]
        d = {"cmp_att": cmp_ / att, "ya": t["pass_yds"] / att, "td_att": t["pass_td"] / att, "int_att": t["pass_int"] / att,
             "ypc": t["rush_yds"] / t["rush_att"], "ypr": t["pass_yds"] / cmp_, "td_cmp": t["pass_td"] / cmp_, "rtd_att": t["rush_td"] / t["rush_att"],
             "cmp_tg": cmp_ / tg, "pyds_tg": t["pass_yds"] / tg, "ryds_tg": t["rush_yds"] / tg, "int_tg": t["pass_int"] / tg,
             "sack_tg": (t["pass_sacked"] / tg) if y >= 1982 else None}
    else:
        w = LGW[y]; tg = len(TGAMES[y])
        d = {"cmp_att": w["cmp"] / w["att"], "ya": w["pyds"] / w["att"], "td_att": w["ptd"] / w["att"], "int_att": w["int"] / w["att"],
             "ypc": w["ryds"] / w["ratt"], "ypr": w["pyds"] / w["cmp"], "td_cmp": w["ptd"] / w["cmp"], "rtd_att": w["rtd"] / w["ratt"],
             "cmp_tg": w["cmp"] / tg, "pyds_tg": w["pyds"] / tg, "ryds_tg": w["ryds"] / tg, "int_tg": w["dint"] / tg, "sack_tg": w["dsacks"] / tg}
    LI[y] = d
LIREF = {n: float(np.mean([LI[y][n] for y in REF])) for n in LI[1999]}
ratio = lambda n, y: (LI[y][n] / LIREF[n]) if LI[y].get(n) is not None else 1.0

# position rates per player-game for the receiving / rushing volume traits, from the weekly sums of the players in the data
PG = {}
for (pos, y), lst in by_pos_season.items():
    gsum = sum(a["g"] for _, a in lst)
    if gsum:
        PG[(pos, y)] = {"rec_g": sum(a["raw"]["receptions"] for _, a in lst) / gsum}


def wk_base(pos, y, tn, stat):
    """the weekly-era league rate for trait `tn` of position `pos` in season y (>= 1999)"""
    if tn == "rec_g":
        return PG.get((pos, y), {}).get("rec_g")
    return lg.get((pos, y, stat))


WK_REF = {}


def ref_base(pos, tn, stat):
    key = (pos, tn)
    if key not in WK_REF:
        v = [wk_base(pos, y, tn, stat) for y in REF]
        v = [x for x in v if x is not None]
        WK_REF[key] = float(np.mean(v)) if v else 0.0
    return WK_REF[key]


def index_ratio(pos, tn, y):
    r = lambda n: ratio(n, y)
    if pos == "RB":
        return {"ypc": r("ypc"), "ypt": 0.8 * r("ypc") + 0.2 * r("ypr"), "td_touch": 0.8 * r("rtd_att") + 0.2 * r("td_cmp"), "ryds_g": r("ryds_tg")}.get(tn, 1.0)
    if pos in ("WR", "TE"):
        return {"ypr": r("ypr"), "td_rec": r("td_cmp"), "recyds_g": r("pyds_tg"), "rec_g": r("cmp_tg")}.get(tn, 1.0)
    if pos in ("LB", "DB", "DL"):
        return {"sack_g": r("sack_tg"), "int_g": r("int_tg")}.get(tn, 1.0)
    return 1.0


def season_base(pos, tn, stat, y):
    if y >= 1999:
        return wk_base(pos, y, tn, stat)
    y = max(y, 1970)
    if pos == "QB":
        return {"ya": LI[y]["ya"], "cmp": LI[y]["cmp_att"], "td": LI[y]["td_att"], "int": LI[y]["int_att"]}.get(tn)
    return ref_base(pos, tn, stat) * index_ratio(pos, tn, y)


def baseline(k, pos, tn, stat):
    p = byk[k]; nf = p.get("nfl") or {}
    d0, d1 = nf.get("debut"), nf.get("last")
    ys = weekly_span.get(k)
    if not d0 and ys:
        d0 = min(ys)
    if not d1 and ys:
        d1 = max(ys)
    if not d0 or not d1:
        return None
    vals = [season_base(pos, tn, stat, y) for y in range(int(d0), min(int(d1), NOW) + 1)]
    vals = [v for v in vals if v is not None]
    return float(np.mean(vals)) if vals else None


TOT_EFF = {}
BASE_USED = {}
for pos in POS:
    ks = [k for k in TOT if byk[k]["pos"] == pos]
    traits = sorted({tn for k in ks for tn in TOT[k][1]})
    ex = {}
    for k in ks:
        c, t = TOT[k]
        for tn, (num, den, stat) in t.items():
            b = baseline(k, pos, tn, stat)
            if b is None:
                continue
            BASE_USED[(k, tn)] = b
            ex[(k, tn)] = (num / den - b, den, stat)
    mu = {}
    for tn in traits:
        v = [ex[(k, tn)][0] for k in ks if (k, tn) in ex and qual[k]]
        mu[tn] = float(np.mean(v)) if v else 0.0
    shr = {}
    for (k, tn), (x, den, stat) in ex.items():
        kk = K.get((pos, stat), 1e9)
        shr[(k, tn)] = mu[tn] + (x - mu[tn]) * den / (den + kk) * (0.0 if kk >= ZERO_K else 1.0) if kk < ZERO_K else None
        if kk < ZERO_K:
            shr[(k, tn)] = mu[tn] + (x - mu[tn]) * den / (den + kk)
    sd = {}; mean = {}
    for tn in traits:
        v = [shr[(k, tn)] * (-1.0 if tn == "int" else 1.0) for k in ks if shr.get((k, tn)) is not None and qual[k]]
        mean[tn] = float(np.mean(v)) if v else 0.0; sd[tn] = float(np.std(v)) or 1.0
    wts = {tn: W[pos].get(TOT[ks[0]][1][tn][2] if tn in TOT[ks[0]][1] else "", 0.0) for tn in traits}
    # weight by the stat each trait maps to (looked up per player below)
    sc = {}
    # Coverage: the share of the position's weight that can exist in career totals (stats some totals-only player has) that THIS player's
    # totals actually cover. Pre-1999 lines miss tackles, forced fumbles and often more (Youngblood: sacks only; Ham: interceptions only), so
    # his weighted z rests on one or two traits and is the noisiest kind of score: an extreme percentile out of a single stat. The score
    # is pulled toward the qualified mean by that coverage, c = share ^ COV_P (0.7): 1 with every trait, ~0.6 with half
    # of them, ~0.08 with a sliver (given only his best stat, his expected whole-game z is a fraction of it). A shrink of the evidence, not a zero for the missing stat (missing traits are still skipped).
    cap = sum(W[pos].get(st, 0.0) for st in {t[2] for k in ks for t in TOT[k][1].values()})
    for k in ks:
        num_w = 0.0; den_w = 0.0
        for tn, (num, den, stat) in TOT[k][1].items():
            x = shr.get((k, tn))
            w = W[pos].get(stat, 0.0)
            if x is None or w <= 0:
                continue
            z = (x * (-1.0 if tn == "int" else 1.0) - mean[tn]) / sd[tn]
            num_w += w * z; den_w += w
        if den_w > 0:
            # coverage = the mean of the weight share and the plain share of traits he has: a rare trait with a tiny fitted weight (a linebacker's
            # interceptions) is still evidence, so weight alone would zero it out
            share = min(1.0, 0.5 * (den_w / cap if cap > 0 else 1.0) + 0.5 * len(TOT[k][1]) / max(1, len(traits)))
            sc[k] = num_w / den_w * share ** COV_P
    qs = np.sort([v for k, v in sc.items() if qual[k]])
    for k, v in sc.items():
        TOT_EFF[k] = pctof(qs, v)

# ---------- production and honours, then the career score
nq = defaultdict(int)


PROD_COMPS = {   # production components per position: (players.json key, points per unit)
    "QB": [("yds", 1 / 80), ("td", .9), ("rtd", .9), ("int", -.6)],
    "RB": [("ryds", 1 / 18), ("rtd", 2.2), ("recyds", 1 / 30), ("rectd", 2.2)],
    "WR": [("yds", 1 / 14), ("td", 2.5)],
    "TE": [("yds", 1 / 8), ("td", 3)],
    "LB": [("tkl", .7), ("int", 12), ("sck", 14), ("ff", 14)],
    "DB": [("tkl", .7), ("int", 12), ("sck", 14), ("ff", 14)],
    "DL": [("tkl", .7), ("int", 12), ("sck", 14), ("ff", 14)],
}


def prod_has(p):
    """the production components his line actually carries (a stat the era never recorded is None: skipped, never a zero)"""
    return tuple(k for k, _ in PROD_COMPS[p["pos"]] if isinstance(p.get(k), (int, float)))


def prod_of(p, keys=None):
    keys = prod_has(p) if keys is None else keys
    return sum(w * (p.get(k) or 0) for k, w in PROD_COMPS[p["pos"]] if k in keys)


honours = lambda p: 30 * (p.get("mvp") or 0) + 18 * ((p.get("opoy") or 0) + (p.get("dpoy") or 0)) + 12 * (p.get("sbmvp") or 0) + 10 * (p.get("rings") or 0) + 2 * (p.get("roty") or 0)
RES = {}
for pos in POS:
    ks = [k for k, p in byk.items() if p["pos"] == pos]
    q = [k for k in ks if qual[k]]
    PCOMP = PROD_COMPS[pos]
    full = [k for k in q if len(prod_has(byk[k])) == len(PCOMP)]
    # mean absolute contribution of each component among full-line qualified players: the weight a missing one takes away
    cmean = {c: float(np.mean([abs(prod_of(byk[k], (c,))) for k in full])) if full else 1.0 for c, _ in PCOMP}
    ctot = sum(cmean.values()) or 1.0
    PQ = {}

    def prod_pct(p):
        # production on the components he carries, ranked against qualified peers on those SAME components (peers with them all),
        # then pulled toward the middle by the share of production weight those components cover (COV_P), so one stat cannot carry it
        keys = prod_has(p)
        if not keys:
            return None
        if keys not in PQ:
            PQ[keys] = np.sort([prod_of(byk[k], keys) for k in q if set(keys) <= set(prod_has(byk[k]))])
        share = sum(cmean[c] for c in keys) / ctot
        return 50 + (pctof(PQ[keys], prod_of(p, keys)) - 50) * share ** COV_P
    Pq = None; Lq = np.sort([byk[k].get("g") or 0 for k in q]); hmax = max([honours(byk[k]) for k in q] + [1])
    score = {}
    for k in ks:
        p = byk[k]
        # a career inside the weekly data: the weekly efficiency model; one that starts before 1999: efficiency from career totals
        nf = p.get("nfl") or {}
        debut = nf.get("debut") or (int(nf["rookie"]) if str(nf.get("rookie") or "").isdigit() else None)
        full = k in EFF and not (debut and debut < 1999)   # a career that starts before the weekly data (1999) uses career totals
        eff = EFF[k] if full else TOT_EFF.get(k)
        pp = prod_pct(p); pl_ = pctof(Lq, p.get("g") or 0)
        prod = (0.7 * pp + 0.3 * pl_) if pp is not None else pl_   # longevity = career games
        hon = 100.0 * honours(p) / hmax
        ph = 0.5 * prod + 0.5 * hon
        score[k] = (EFF_SHARE * eff + (1 - EFF_SHARE) * ph) if eff is not None else ph
        RES[k] = [None, eff, prod, hon, honours(p), 0 if full else 1]
    qs = np.sort([score[k] for k in q])
    for k in ks:
        RES[k][0] = pctof(qs, score[k])
out = {"v": 1,
       "about": "scripts/nfl/career_rating.py: career score = 0.5 efficiency (era-adjusted, reliability-shrunk, fitted weights) + 0.5 (0.5 production + 0.5 honours); p = [CAR percentile among qualified players, efficiency pct (null: career totals only), production pct, honours pct (points scaled to the position max), raw honours points, totals-only flag]",
       "k": {pos: {st: round(float(K[(pos, st)]), 1) if K[(pos, st)] < 1e8 else None for st in STATS[pos]} for pos in POS},
       "weights": {pos: {st: round(w, 3) for st, w in W[pos].items() if w > 0} for pos in POS},
       "p": {k: [round(v[0], 1), None if v[1] is None else round(v[1], 1), round(v[2], 1), round(v[3], 1), v[4], v[5]] for k, v in sorted(RES.items()) if v[0] == v[0]}}
OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
top = lambda pos, n=5: ", ".join(f"{k.split(':')[1]} {RES[k][0]:.0f}" for k in sorted([k for k in RES if k.startswith(pos + ':') and qual[k]], key=lambda k: -RES[k][0])[:n])
print(f"career_rating: {len(out['p'])} players ({sum(1 for v in RES.values() if v[5])} totals-only); QB top: {top('QB')}")

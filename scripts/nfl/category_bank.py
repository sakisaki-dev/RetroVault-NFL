"""Four Downs category bank (NFL edition): every hidden group the Arcade's category game can deal, built by rules.

Reads the league sheet (public/data/initial-data.csv), stints (history/stints.json), draft.json, bio.json,
honours.json, ink.json, streaks.json, career_rating.json, college/draft/<y>.json and clubseason/<y>.json, and writes
public/data/nfl/category_bank.json:

  players  ["POS:Name", ...]                 every league player who can appear (no kickers, like every arcade game)
  fame     [0-100, ...]                      fame percentile over the league (see below)
  cats     [[family, label, difficulty, [player index, ...]], ...]

Difficulty (0 easy .. 1 hard) = 0.6 * the family's base + 0.4 * (1 - fame of its 8 best-known members / 100), so a
category of stars reads easier than the same rule over backups. No hand-written trivia: each category is a rule over
the data, and the game (src/components/games/fourDowns/) builds and checks the puzzles. Deterministic output.
"""

from __future__ import annotations

import csv
import glob
import json
import os
import re
from collections import Counter, defaultdict
from datetime import date

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PUB = os.path.join(ROOT, 'public', 'data')
NFL = os.path.join(PUB, 'nfl')
OUT = os.path.join(NFL, 'category_bank.json')

MIN_MEMBERS = 4
PLAYABLE = 80  # fame percentile: the floor of the hardest puzzles
POS_NAMES = {'QB': 'QBs', 'RB': 'RBs', 'WR': 'WRs', 'TE': 'TEs', 'OL': 'linemen (OL)', 'LB': 'LBs', 'DB': 'DBs', 'DL': 'DLs'}


def load(path: str):
    with open(path) as f:
        return json.load(f)


# ---------------- the league sheet ----------------
POSITIONS = ('QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K')
sheet: dict[str, dict] = {}
with open(os.path.join(PUB, 'initial-data.csv')) as f:
    lines = f.read().split('\n')
pos = None
hdr = None
for line in lines[1:]:
    s = line.strip()
    if s in POSITIONS:
        pos, hdr = s, None
        continue
    if not s or pos is None:
        continue
    row = next(csv.reader([s]))
    if hdr is None:
        hdr = row
        continue
    if pos == 'K':
        continue
    rec = dict(zip(hdr, row))
    # QB has two "Att" columns (passing, then rushing): keep the first
    rec['_att_pass'] = row[4] if pos == 'QB' else None
    sheet[f'{pos}:{rec["Name"]}'] = {'pos': pos, **rec}


def num(rec: dict, col: str) -> float:
    try:
        return float(rec.get(col) or 0)
    except ValueError:
        return 0.0


keys = sorted(sheet)
index = {k: i for i, k in enumerate(keys)}
name_count = Counter(k.split(':', 1)[1] for k in keys)

# Fame: how well a fan knows him, as a percentile over the league. A blend of the career rating (CAR percentile,
# production and honours percentiles), star seasons (SZN 95+, clubseason/<y>.json), the Hall of Fame, and the
# spotlight of his position (a quarterback or a receiver is better known than a guard with the same résumé).
cr = load(os.path.join(NFL, 'career_rating.json'))['p']
star_seasons: Counter = Counter()
for f in sorted(glob.glob(os.path.join(NFL, 'clubseason', '*.json'))):
    for rows in load(f)['clubs'].values():
        for r in rows:
            if (r.get('szn') or 0) >= 95:
                star_seasons[r['k']] += 1
SPOTLIGHT = {'QB': 12, 'RB': 6, 'WR': 6, 'TE': 4, 'OL': -10, 'LB': 0, 'DB': -2, 'DL': 0}
raw_fame = {}
for k in keys:
    v = cr.get(k) or [0, 0, 0, 0, 0, 0]
    raw_fame[k] = (0.3 * (v[0] or 0) + 0.35 * (v[2] or 0) + 0.35 * (v[3] or 0) + 5 * min(star_seasons[k], 6)
                   + SPOTLIGHT[sheet[k]['pos']] + (15 if sheet[k].get('Inducted') == 'Y' else 0) + 4 * min(num(sheet[k], 'Rings'), 3))
ranked = sorted(keys, key=lambda k: (raw_fame[k], k))
fame_of = {k: round(100 * i / (len(ranked) - 1), 1) for i, k in enumerate(ranked)}
fame = [fame_of[k] for k in keys]

cats: dict[tuple[str, str], tuple[float, set[int]]] = {}


def add(family: str, label: str, base: float, members) -> None:
    m = {index[k] for k in members if k in index}
    if len(m) < MIN_MEMBERS:
        return
    key = (family, label)
    if key in cats:
        cats[key][1].update(m)
    else:
        cats[key] = (base, m)


# ---------------- honours: AP awards, rings, Hall of Fame ----------------
AWARDS = {
    'mvp': ('Won MVP', 0.1), 'opoy': ('Offensive Player of the Year', 0.3), 'dpoy': ('Defensive Player of the Year', 0.3),
    'oroy': ('Offensive Rookie of the Year', 0.35), 'droy': ('Defensive Rookie of the Year', 0.4),
    'cpoy': ('Comeback Player of the Year', 0.55), 'sbmvp': ('Super Bowl MVP', 0.3),
}
honours = load(os.path.join(NFL, 'honours.json'))['awards']
won: dict[str, Counter] = defaultdict(Counter)
for yr, kinds in honours.items():
    for kind, rows in kinds.items():
        for r in rows:
            if r.get('k'):
                won[kind][r['k']] += 1
for kind, (label, base) in AWARDS.items():
    add('award', label, base, won[kind])
add('award', 'Two or more MVPs', 0.15, [k for k, n in won['mvp'].items() if n >= 2])
add('award', 'Rookie of the Year, then MVP', 0.4, [k for k in won['mvp'] if k in won['oroy']])
add('rings', 'Won a Super Bowl', 0.4, [k for k in keys if num(sheet[k], 'Rings') >= 1])
add('rings', 'Three or more rings', 0.3, [k for k in keys if num(sheet[k], 'Rings') >= 3])
add('hof', 'Hall of Famers', 0.2, [k for k in keys if sheet[k].get('Inducted') == 'Y'])

# ---------------- stints: clubs, one-club men, journeymen, club pairs, teammates ----------------
stints = load(os.path.join(PUB, 'history', 'stints.json'))
clubs_of: dict[str, set[str]] = {}
years_at: dict[str, dict[str, set[int]]] = {}
span: dict[str, tuple[int, int]] = {}
for k in keys:
    name = k.split(':', 1)[1]
    if name_count[name] > 1 or name not in stints:
        continue
    ys: dict[str, set[int]] = defaultdict(set)
    for st in stints[name]['stints']:
        ys[st['team']].update(range(st['from'], st['to'] + 1))
    if not ys:
        continue
    years_at[k] = ys
    clubs_of[k] = set(ys)
    allyears = set().union(*ys.values())
    span[k] = (min(allyears), max(allyears))

for club in sorted({c for cs in clubs_of.values() for c in cs}):
    add('oneclub', f'One-club career: {club} (8+ seasons)', 0.45,
        [k for k, ys in years_at.items() if set(ys) == {club} and len(ys[club]) >= 8])
add('journey', 'Played for six or more clubs', 0.6, [k for k, cs in clubs_of.items() if len(cs) >= 6])
add('journey', 'Played for eight or more clubs', 0.65, [k for k, cs in clubs_of.items() if len(cs) >= 8])

pairs: dict[tuple[str, str], list[str]] = defaultdict(list)
for k, cs in clubs_of.items():
    if len(cs) > 5:  # a journeyman fits too many pairs to make a pair a clue
        continue
    cl = sorted(cs)
    for i in range(len(cl)):
        for j in range(i + 1, len(cl)):
            pairs[(cl[i], cl[j])].append(k)
for (a, b), ms in sorted(pairs.items()):
    add('pair', f'Played for the {a} and the {b}', 0.55, ms)

# Teammates (2+ seasons at the same club) of the league's 90 best-known careers
by_club_year: dict[tuple[str, int], list[str]] = defaultdict(list)
for k, ys in years_at.items():
    for c, yy in ys.items():
        for y in yy:
            by_club_year[(c, y)].append(k)
stars = sorted((k for k in years_at), key=lambda k: (-fame[index[k]], k))[:90]
for s in stars:
    shared: Counter = Counter()
    for c, yy in years_at[s].items():
        for y in yy:
            for o in by_club_year[(c, y)]:
                if o != s:
                    shared[o] += 1
    add('mates', f'Teammates of {s.split(":", 1)[1]} (2+ seasons)', 0.6, [o for o, n in shared.items() if n >= 2])

# ---------------- draft ----------------
draft = load(os.path.join(NFL, 'draft.json'))
dp = draft['p']
for r in range(1, 8):
    add('round', f'Round {r} picks', 0.35 if r == 1 else 0.55 if r == 2 else 0.7, [k for k, v in dp.items() if len(v) > 2 and v[2] == r])
add('pick', 'No. 1 overall picks', 0.2, [k for k, v in dp.items() if len(v) > 3 and v[3] == 1])
add('pick', 'Top-five picks', 0.4, [k for k, v in dp.items() if len(v) > 3 and v[3] and v[3] <= 5])
add('pick', 'Picked 200th or later', 0.7, [k for k, v in dp.items() if len(v) > 3 and v[3] and v[3] >= 200])
add('undrafted', 'Went undrafted', 0.45, [k for k, v in dp.items() if len(v) == 1 or v[2] is None])
drafted_by: dict[str, list[str]] = defaultdict(list)
draft_year: dict[int, list[str]] = defaultdict(list)
for k, v in dp.items():
    if len(v) > 4 and v[4]:
        drafted_by[v[4]].append(k)
    if len(v) > 1 and v[1] and len(v) > 2 and v[2]:
        draft_year[v[1]].append(k)
for club, ms in sorted(drafted_by.items()):
    add('draftclub', f'Drafted by the {club}', 0.65, ms)
    # drafted by a club he then never played for
    add('draftaway', f'Drafted by the {club}, never played for them', 0.85,
        [k for k in ms if k in clubs_of and club not in clubs_of[k]])
for y, ms in sorted(draft_year.items()):
    add('class', f'Draft class of {y}', 0.75, ms)
last_picks = []
for f in sorted(glob.glob(os.path.join(NFL, 'college', 'draft', '*.json'))):
    b = load(f)
    if b.get('picks'):
        last = max(b['picks'], key=lambda p: (p[1] or 0))
        if len(last) > 6 and last[6]:
            last_picks.append(last[6])
add('pick', 'Last pick of his draft', 0.8, last_picks)

# Colleges
college_of = {k: v[0] for k, v in dp.items() if v and v[0]}
by_school: dict[str, list[str]] = defaultdict(list)
for k, c in college_of.items():
    by_school[c].append(k)
for school, ms in sorted(by_school.items()):
    add('college', f'Went to {school}', 0.45, ms)

# ---------------- bio: size, age ----------------
bio = load(os.path.join(NFL, 'bio.json'))['p']


def ft(inches: int) -> str:
    return f"{inches // 12}'{inches % 12}\""


by_pos: dict[str, list[tuple[str, int, int]]] = defaultdict(list)
for k, v in bio.items():
    if k in index and v and v[0] and v[1]:
        by_pos[k.split(':')[0]].append((k, int(v[0]), int(v[1])))
for p, rows in sorted(by_pos.items()):
    if p not in POS_NAMES or len(rows) < 40:
        continue
    hs = sorted(r[1] for r in rows)
    ws = sorted(r[2] for r in rows)
    tall = hs[int(len(hs) * 0.93)]
    short = hs[int(len(hs) * 0.07)]
    heavy = ws[int(len(ws) * 0.94)]
    light = ws[int(len(ws) * 0.06)]
    pn = POS_NAMES[p]
    add('size', f'{pn} listed {ft(tall)} or taller', 0.7, [r[0] for r in rows if r[1] >= tall])
    add('size', f'{pn} listed {ft(short)} or shorter', 0.7, [r[0] for r in rows if r[1] <= short])
    add('size', f'{pn} listed {heavy} lb or more', 0.75, [r[0] for r in rows if r[2] >= heavy])
    add('size', f'{pn} listed {light} lb or less', 0.75, [r[0] for r in rows if r[2] <= light])


def birth(k: str) -> date | None:
    v = bio.get(k)
    if not v or not v[2]:
        return None
    try:
        return date.fromisoformat(v[2])
    except ValueError:
        return None


def age_in(k: str, season: int) -> int | None:
    b = birth(k)
    if not b:
        return None
    ref = date(season, 9, 1)
    return ref.year - b.year - ((ref.month, ref.day) < (b.month, b.day))


add('age', 'Played a season at 38 or older', 0.5, [k for k in span if (a := age_in(k, span[k][1])) is not None and a >= 38])
add('age', 'Started his career at 21 or younger', 0.7, [k for k in span if (a := age_in(k, span[k][0])) is not None and a <= 21])
bday: dict[str, list[str]] = defaultdict(list)
byear: dict[int, list[str]] = defaultdict(list)
for k in keys:
    b = birth(k)
    if b:
        bday[b.strftime('%B %-d')].append(k)
        byear[b.year].append(k)
for d, ms in sorted(bday.items()):
    add('birthday', f'Born on {d}', 0.95, ms)
for y, ms in sorted(byear.items()):
    add('birthyear', f'Born in {y}', 0.85, ms)

# ---------------- career totals (the league sheet) ----------------
CAREER = [
    ('QB', 'Pass Yds', 50000, '50,000+ career passing yards', 0.25),
    ('QB', 'Pass Yds', 35000, '35,000+ career passing yards', 0.35),
    ('QB', 'Pass TD', 300, '300+ career passing TDs', 0.3),
    ('QB', 'Rush Yds', 3500, 'QBs with 3,500+ career rushing yards', 0.45),
    ('QB', 'Rush TD', 30, 'QBs with 30+ career rushing TDs', 0.5),
    ('RB', 'Rush Yds', 10000, '10,000+ career rushing yards', 0.3),
    ('RB', 'Rush TD', 75, '75+ career rushing TDs', 0.35),
    ('RB', 'Rec', 450, 'RBs with 450+ career catches', 0.55),
    ('WR', 'Rec Yds', 12000, '12,000+ career receiving yards', 0.3),
    ('WR', 'Rec', 900, '900+ career catches', 0.35),
    ('WR', 'TDs', 90, 'WRs with 90+ receiving TDs', 0.35),
    ('TE', 'Rec Yds', 7500, 'TEs with 7,500+ receiving yards', 0.4),
    ('TE', 'TDs', 60, 'TEs with 60+ receiving TDs', 0.45),
    ('DL', 'Sacks', 100, '100+ career sacks', 0.35),
    ('LB', 'Sacks', 80, 'LBs with 80+ career sacks', 0.45),
    ('DB', 'INT', 45, '45+ career interceptions', 0.4),
    ('LB', 'Tackles', 1200, 'LBs with 1,200+ tackles', 0.55),
    ('DB', 'Sacks', 15, 'DBs with 15+ career sacks', 0.75),
    ('DL', 'INT', 5, 'DLs with 5+ career interceptions', 0.8),
    ('LB', 'INT', 20, 'LBs with 20+ career interceptions', 0.7),
    ('OL', 'Games', 230, 'Linemen with 230+ games', 0.7),
]
for p, col, mark, label, base in CAREER:
    add('career', label, base, [k for k in keys if sheet[k]['pos'] == p and num(sheet[k], col) >= mark])
add('career', 'Played 250+ games', 0.5, [k for k in keys if num(sheet[k], 'Games') >= 250])

# ---------------- season feats, numbers and oddities (clubseason/<y>.json, 1999 on) ----------------
FEATS = [
    (None, 'pyds', 5000, 'A 5,000-yard passing season', 0.35),
    (None, 'ptd', 40, 'A 40-TD passing season', 0.35),
    (None, 'ryds', 1800, 'An 1,800-yard rushing season', 0.4),
    (None, 'rtd', 18, 'An 18-TD rushing season', 0.45),
    (None, 'rec', 120, 'A 120-catch season', 0.45),
    (None, 'recyds', 1600, 'A 1,600-yard receiving season', 0.4),
    (None, 'rectd', 15, 'A 15-TD receiving season', 0.45),
    (None, 'sck', 16, 'A 16-sack season', 0.45),
    (None, 'dint', 9, 'A 9-interception season', 0.55),
    (None, 'tkl', 160, 'A 160-tackle season', 0.65),
    ('QB', 'ryds', 1000, 'A QB with a 1,000-yard rushing season', 0.3),
    ('QB', 'pint', 25, 'A 25-interception season', 0.6),
    ('RB', 'rec', 90, 'An RB with a 90-catch season', 0.55),
    ('TE', 'recyds', 1200, 'A TE with a 1,200-yard season', 0.4),
    ('DB', 'sck', 5, 'A DB with a 5-sack season', 0.75),
    (None, 'kry', 1500, 'A 1,500-yard kick return season', 0.7),
    (None, 'pry', 600, 'A 600-yard punt return season', 0.75),
]
feat_members: dict[str, set[str]] = defaultdict(set)
number_years: dict[str, Counter] = defaultdict(Counter)
threw_td: set[str] = set()
qb_caught: set[str] = set()
for f in sorted(glob.glob(os.path.join(NFL, 'clubseason', '*.json'))):
    d = load(f)
    for club, rows in d['clubs'].items():
        for r in rows:
            k = r['k']
            if k not in index:
                continue
            p = k.split(':')[0]
            for need, stat, mark, label, _ in FEATS:
                if (need is None or need == p) and (r.get(stat) or 0) >= mark:
                    feat_members[label].add(k)
            if r.get('no') is not None and r.get('g', 0) >= 4:
                number_years[k][r['no']] += 1
            if p != 'QB' and (r.get('ptd') or 0) > 0:
                threw_td.add(k)
            if p == 'QB' and (r.get('rec') or 0) > 0:
                qb_caught.add(k)
for _, _, _, label, base in FEATS:
    add('feat', label, base, feat_members[label])
add('oddity', 'Non-QBs who threw a TD pass', 0.7, threw_td)
add('oddity', 'QBs who caught a pass', 0.75, qb_caught)
by_number: dict[int, list[str]] = defaultdict(list)
for k, c in number_years.items():
    no, _ = sorted(c.items(), key=lambda x: (-x[1], x[0]))[0]
    by_number[no].append(k)
for no, ms in sorted(by_number.items()):
    add('number', f'Wore No. {no}', 0.7, ms)

# ---------------- black ink and streaks ----------------
ink = load(os.path.join(NFL, 'ink.json'))
INK_LABEL = {'pyds': 'passing yards', 'ptd': 'passing TDs', 'ryds': 'rushing yards', 'rtd': 'rushing TDs', 'rec': 'catches',
             'recyds': 'receiving yards', 'rectd': 'receiving TDs', 'tkl': 'tackles', 'sck': 'sacks', 'int': 'interceptions'}
for stat, lab in INK_LABEL.items():
    add('ink', f'Led the league in {lab}', 0.45, [k for k, v in ink['players'].items() if stat in v])
streaks = load(os.path.join(NFL, 'streaks.json'))
mark_label = {t['id']: t['label'] for t in streaks['thresholds']}
run_len: dict[str, Counter] = defaultdict(Counter)
for mid, k, a, b, _ in streaks['runs']:
    run_len[mid][k] = max(run_len[mid][k], b - a + 1)
for mid, lens in sorted(run_len.items()):
    for n in (3, 5):
        add('streak', f'{n}+ straight seasons of {mark_label.get(mid, mid)}', 0.45 if n == 3 else 0.35, [k for k, L in lens.items() if L >= n])

# ---------------- names ----------------
first: dict[str, list[str]] = defaultdict(list)
last: dict[str, list[str]] = defaultdict(list)
for k in keys:
    parts = k.split(':', 1)[1].replace(' Jr.', '').replace(' Sr.', '').split()
    parts = [x for x in parts if not re.fullmatch(r'I{2,3}|IV|V', x)]
    if len(parts) < 2:
        continue
    first[parts[0]].append(k)
    last[parts[-1]].append(k)
for n, ms in sorted(first.items()):
    if re.fullmatch(r"[A-Z][a-z'\-]+", n):
        add('first', f'First name {n}', 0.5, ms)
for n, ms in sorted(last.items()):
    if re.fullmatch(r"[A-Z][A-Za-z'\-]+", n):
        add('last', f'Last name {n}', 0.6, ms)
add('initials', 'Goes by his initials', 0.55, [k for k in keys if re.match(r'^[A-Z]\.?[A-Z]\.?\s', k.split(':', 1)[1])])
add('suffix', 'Jr., II, III or IV in his name', 0.6, [k for k in keys if re.search(r'\s(Jr\.?|Sr\.?|II|III|IV)$', k.split(':', 1)[1])])

# ---------------- write ----------------
# Only players a fan could know (fame percentile PLAYABLE+) are ever dealt, so only they are written: a puzzle's
# checks read the categories of its sixteen players, never anyone else's.
known = [i for i in range(len(keys)) if fame[i] >= PLAYABLE]
remap = {i: j for j, i in enumerate(known)}
out_cats = []
for (family, label), (base, m) in sorted(cats.items()):
    top = sorted((fame[i] for i in m), reverse=True)[:8]
    ms = sorted(remap[i] for i in m if i in remap)
    if len(ms) < 4:
        continue
    top_fame = sum(top) / len(top)
    d = round(0.6 * base + 0.4 * (1 - top_fame / 100), 3)
    out_cats.append([family, label, d, ms])

doc = {
    '_about': 'scripts/nfl/category_bank.py: the Four Downs category bank. cats = [family, label, difficulty 0-1, member indexes into players]; fame = fame percentile over the league.',
    'players': [keys[i] for i in known],
    'fame': [fame[i] for i in known],
    'cats': out_cats,
}
with open(OUT, 'w') as f:
    json.dump(doc, f, separators=(',', ':'))
fam = Counter(c[0] for c in out_cats)
print(f'category_bank.json: {len(out_cats)} categories in {len(fam)} families, {len(known)} players; ' + ', '.join(f'{k} {v}' for k, v in sorted(fam.items())))

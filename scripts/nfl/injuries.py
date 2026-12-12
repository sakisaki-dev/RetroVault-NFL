#!/usr/bin/env python3
"""NFL edition: public/data/nfl/injuries.json, the Injured tag's data.

    python3 scripts/nfl/injuries.py

Only the fields the tag shows (data rule: add no data no page shows): per player key `POS:Name`, [code, part]:
  IR   roster_<season>.csv status RES (reserve / injured), the club's own list
  Out / Doubtful / Questionable   the latest week's official report_status (nflverse injuries release), with the report's
       primary injury (and the secondary after a slash) as `part`, shown only in the tag's tooltip
IR beats a report line. The week is the latest report week of the season. Deterministic.

    python3 scripts/nfl/injuries.py --espn     # the live job only (nfl-widget-daily.yml, every 10 minutes)

With --espn the report statuses come from ESPN's league injury list instead (owner, 2026-12-12: "van ginkel was decided
as out and i only found out days later … this website needs to be as instant as possible"): ESPN posts a designation
within minutes, nflverse's report file lags by a day or more. Players are matched by ESPN id (espn_ids.json); Out,
Doubtful and Questionable as posted, Injured Reserve as IR; a player ESPN lists as Active or not at all has no report
line. The roster's IR still applies. If ESPN can't be reached the nflverse report is used, as without the flag. Not
deterministic (live data), so the hand rebuild never passes it.
"""
import csv
import json
import re
import ssl
import sys
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "data" / "nfl-cache"
SEASON = date.today().year if date.today().month >= 8 else date.today().year - 1  # the season in progress (as fetch.py)
CODE = {"Out": "Out", "Doubtful": "Doubtful", "Questionable": "Questionable"}
ESPN_URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries"
ESPN_CODE = {"Out": "Out", "Doubtful": "Doubtful", "Questionable": "Questionable", "Injured Reserve": "IR"}


def espn_report():
    """{key: [code, part]} from ESPN's league injury list, or None when it can't be read."""
    try:
        try:
            ctx = ssl.create_default_context()
        except Exception:
            ctx = None
        req = urllib.request.Request(ESPN_URL, headers={"User-Agent": "RetroVaultDemo/1.0"})
        with urllib.request.urlopen(req, timeout=60, context=ctx) as r:
            data = json.load(r)
        ids = json.loads((ROOT / "public/data/nfl/espn_ids.json").read_text())
        out = {}
        for team in data["injuries"]:
            for x in team.get("injuries", []):
                code = ESPN_CODE.get(x.get("status"))
                links = x.get("athlete", {}).get("links") or [{}]
                m = re.search(r"/id/(\d+)", links[0].get("href", ""))
                key = ids.get(m.group(1)) if m else None
                if code and key:
                    out[key] = [code, (x.get("details", {}).get("type") or "").strip().lower()]
        return out if data["injuries"] else None
    except Exception as e:  # network or shape: fall back to nflverse
        print(f"injuries: ESPN unavailable ({e.__class__.__name__}); using the nflverse report")
        return None


def main():
    gsis = {p["nfl"]["gsis"]: f"{p['pos']}:{p['n']}" for p in json.loads((ROOT / "data/y80/players.json").read_text()) if p.get("nfl") and p["nfl"].get("gsis")}
    rep = list(csv.DictReader(open(CACHE / f"injuries_{SEASON}.csv")))
    week = max(int(r["week"]) for r in rep)
    live = espn_report() if "--espn" in sys.argv else None
    out = dict(live) if live is not None else {}
    for r in rep if live is None else []:
        if int(r["week"]) != week or r["report_status"] not in CODE or r["gsis_id"] not in gsis:
            continue
        part = " / ".join(x.strip().lower() for x in (r["report_primary_injury"], r["report_secondary_injury"]) if x.strip())
        out[gsis[r["gsis_id"]]] = [CODE[r["report_status"]], part]
    for r in csv.DictReader(open(CACHE / f"roster_{SEASON}.csv")):
        if r["status"] == "RES" and r["gsis_id"] in gsis:
            out[gsis[r["gsis_id"]]] = ["IR", out.get(gsis[r["gsis_id"]], ["", ""])[1]]
    dest = ROOT / "public/data/nfl/injuries.json"
    dest.write_text(json.dumps({"season": SEASON, "week": week, "p": dict(sorted(out.items()))}, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"injuries: {len(out)} players, week {week}{' (ESPN statuses)' if live is not None else ''}")


if __name__ == "__main__":
    main()

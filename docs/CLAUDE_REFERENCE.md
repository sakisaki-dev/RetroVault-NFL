# Retro Vault

Fan stats hub for one Retro Bowl franchise save: stats, games, collection, Hall of Fame, Front Office.
Vite + React + TypeScript + Tailwind. Live at https://sakisaki-dev.github.io/RetroVault/. Every push to
`retrovault-v2` (or `main`) redeploys it through `.github/workflows/deploy-pages.yml`.

## The rule: data in, everything else generated

> "The only AI components in the entire system should be the speeches and the art lab variants. New information is
> uploaded through Claude in the backend; everything else must be heuristic, dynamic, and not dependent on AI
> intervention." (the owner)

The owner later approved a third AI lane, the Season Story: "option 1 give me the season story it can be multiple
articles in a news format or whatever you think is best I'm giving u creative liberty" (asked for as "for the timeline
section for what changed, make a story about the previous year … I want it in a news format").

On 2026-11-12 the owner approved a fourth AI lane, **Hot Takes** (chose "New AI lane"): columnist opinions about each
completed season, written like the Season Story and checked by the same fact-checker, every number cited.

On 2026-11-14 the owner approved a fifth AI lane, **Player Tributes** ("both yes" to "Should player tributes become a
new written article type, checked like the Season Story?"): a long-form feature on one player's whole career, checked
by the same fact-checker, every number cited.

| Kind | What | Where |
|---|---|---|
| **Data entry** (facts) | Career lines, awards, Super Bowls, coach seasons, weekly league scores and standings, record board, teams/trades/rosters, nicknames, owner-confirmed history ("one Titans season", "mainly a Seahawk"), card notes, the owner's own tags, sprite looks; the live state read from the game's save (see Save import) | `data/y80/players.json`, `super_bowls.json`, `coach.json`, `schedules.json`, `records.json`, `owner_facts.json`, `screenshot_extras.json`, `sprites.json`, `save_state.json` |
| **Owner prose** (verbatim) | Season notes about rivalries, disputes, drama, in the owner's words | `data/y80/journal.json` |
| **Generated** (rules over the data) | Eras, storylines, rivalries, lineages, snubs, outsiders, record chases, iron men, one-team legends, open questions, player tags and eras, Hall of Fame classes, career stints and their evidence text, market prices | `scripts/*.py`, `scripts/market_snapshot.ts` → `public/data/` |
| **AI-authored** (only these five) | Hall of Fame induction speeches; card art styles and custom sprites (Art lab; custom sprites retired with the sprite card, see step 2); the Season Story (news articles about each completed season); Hot Takes (columnist opinions about each completed season); Player Tributes (a long-form feature on one player's career) | `data/y80/speeches.json`; `src/components/collection/art/**`, `public/data/sprites/`; `data/y80/stories.json`; `data/y80/hot_takes.json`; `data/y80/tributes.json` |

Never hand-write analysis: no era write-ups, storylines, rivalry blurbs, player tags or per-player stint judgments.
If something reads like analysis, it must come out of a rule in `scripts/build_league_content.py` or
`scripts/infer_stints.py`. **Phone sessions write only facts (through an upload manifest), speeches, season
stories, hot takes and player tributes.**

## Single source of truth

The site loads only the bundled files in `public/data/`, which `npm run rebuild` builds from `data/y80/`. Never
hand-edit generated files, and never edit `data/y80/` directly: every change goes through an upload bundle.

`npm run rebuild` runs, in order: `infer_stints.py` (career stints) → `build_league_data.py` (league CSV, extras,
legends, sprites) → `market_snapshot.ts` (Career Legacy / OVR snapshot) → `schedule_content.py` → `league_records.py` → `career_seasons.py` (`public/data/league/career_seasons.json`: each
player's card numbers and career totals at every season end, for the Deep Dive's career graphs) →
`hall_of_fame.py` → `save_state.py` (`public/data/league/save_state.json`) → `build_league_content.py`
(`public/data/league/content.json`) → `build_widget_data.py` (`public/data/widget.json`) → `build_app_icons.py --splash`
(the launch screens' line-up) → `audit.ts`. It is
deterministic: two runs give byte-identical output.

## Updating: the upload pipeline (the usual phone request)

### When the owner says "update"

1. Build the bundle (steps 1–3 below), then run **one command**: `npm run update -- data/uploads/<bundle>`. It
   validates and applies the bundle, rebuilds everything (stints, league data, market snapshot, eras, storylines,
   HOF classes, edition, audit), checks a season rollover, typechecks, runs `check:sprites` and `npm run build`, then
   prints a summary (players added or updated, players needing teams, records, new Hall of Famers, SPEECH NEEDED,
   STORY NEEDED, TAKES NEEDED, market movers, open questions, the new edition) and stops. It never commits.
2. If it printed `SPEECH NEEDED`, write the speech (step 5) as a `speech.set` mutation in a follow-up bundle and run
   `npm run update` on that bundle.
3. If it printed `STORY NEEDED: Y<n>` (a season completed with no story), write the Season Story (step 6) as a
   `story.set` mutation in a follow-up bundle and run `npm run update` on that bundle.
4. If it printed `TAKES NEEDED: Y<n>` (a season completed with no hot takes), write the Hot Takes (step 6b) as a
   `takes.set` mutation in a follow-up bundle and run `npm run update` on that bundle.
5. If it printed `TRIBUTE NEEDED: Y<n> POS:Name (<reason>…)` (the season's one tribute pick, chosen by the rule in
   step 6c, has none yet), write the tribute (step 6c) as a `tribute.set` mutation in a follow-up bundle and run
   `npm run update` on that bundle. The `tribute queue: N players` line is information only.
6. Commit and push with the commands it prints (step 7).

### Season update plan: what is AI and what is a rule

Everything an update touches, in order. **AI** steps are the only places a model writes or reads something; every
other row is a deterministic rule that `npm run update` / `npm run rebuild` runs with no AI involvement.

| # | Step | AI or rule | Trigger | How / where |
|---|---|---|---|---|
| 1 | Read the screenshots (career cards, Super Bowl list, staff screen, record board, rosters, HOF pages) | **AI** (`transcribe`) | New images in the upload | `player.set`, `superbowl.set`, `coach.season` / `coach.set`, `record.set`, `fact.set active_rosters/…` |
| 2 | ~~Describe new portraits as sprite looks~~ **Retired** (sprite cards removed, see step 2 below) | ~~**AI** (`portrait→look`)~~ | ~~The upload has portraits~~ | ~~`sprite.set`~~ |
| 3 | Owner notes → journal entries with tags | **AI** (`tag notes`, text copied verbatim) | `notes.md` present | `journal.add` |
| 4 | Owner-stated facts: teams, trades, club switch, retirements, nicknames, card notes, signature teams, `career.never` | Data entry (owner's words) | Owner says it | `fact.set` / `fact.remove` / `player.set {nick}`; ask for teams of new players (`UNK`) |
| 5 | Career stints and their evidence text | Rule | Every rebuild | `infer_stints.py` |
| 6 | League sheet, extras, signature (banner) teams, active/retired status | Rule | Every rebuild | `build_league_data.py` (`signature_team()`) |
| 7 | Market snapshot (OVR, skill, Career Legacy, value, grade, totals) | Rule | Any rating changed | `market_snapshot.ts` → `market_history.json` |
| 8 | Eras, storylines, rivalries, lineages, snubs, record chases, open questions, HOF classes, headlines ("The Wire"), edition seed | Rule | Every rebuild | `build_league_content.py` |
| 9 | Skill grades, player families (map zones), similarity, Deep Dive boards | Rule (computed in the app) | Data changes | `src/config/skillGrades.ts`, `families.ts`, `advanced.ts` |
| 10 | Widget feed: the latest story's articles, the latest hot takes (headline, evidence line, heat, players), its written facts plus rule-generated "Did you know" facts, "From the Vault" history cards, movers, headlines, HOF watch, record chases, milestone countdowns, the champion and his title run, the spotlight pool, the champions' photo, the Gauntlet, banner cards; pre-scaled game sprites of the players it draws | Rule | Every rebuild | `build_widget_data.py` → `public/data/widget.json`, `widget_sprites.py` → `public/data/widget-sprites/` |
| 10b | Season Rewind: a tap-through recap card deck for each of the latest three completed seasons (owner: "just the past 3 seasons is fine"; cover, champion, awards, records, the Gauntlet / milestones, market, Hall of Fame class, farewells, power No. 1 and upset, tribute pick, the story lead and hottest take quoted, outro) | Rule | Every rebuild | `scripts/season_rewind.py` (called by `build_league_content.py`) → `public/data/league/rewind/<Y>.json` + `seasonRewindIndex` |
| 11 | Hall of Fame speech for each new member | **AI** (`speech`) | Rebuild prints `SPEECH NEEDED` | `speech.set` (step 5) |
| 12 | Season Story: news articles plus written "Did you know" facts for the completed season | **AI** (`story`) | Rebuild prints `STORY NEEDED: Y<n>` | `story.set` (step 6); professional voice, no "owner", only true facts; optional `art` scene per article |
| 13 | Hot Takes: columnist opinions about the completed season, every figure cited | **AI** (`takes`) | Rebuild prints `TAKES NEEDED: Y<n>` | `takes.set` (step 6b); provocative but only true facts, no "owner", no "you"; optional `art` scene per take |
| 13b | Player Tributes: one a season, a long-form feature on the player the rule picks for it (relevance that season, else the queue; owner: "pick one per season based on relevance for that season or if there's no one notable pick from the list"), every figure cited | **AI** (`tribute`) | Rebuild prints `TRIBUTE NEEDED: Y<n> POS:Name` | `tribute.set` (step 6c); same rules as the story, frozen sources preferred |
| 14 | Refresh speeches, stories, hot takes or tributes whose numbers went stale | **AI** (same lanes) | Audit warns that a cited number no longer matches | `speech.set` / `story.set` / `takes.set` / `tribute.set` |
| 15 | Card art styles (custom sprites retired with the sprite card) | **AI** (`art`) | Only when the owner asks | Art lab, `card.design` (~~`sprite.image`~~) |
| 16 | Checks: audit (0 errors), typecheck, sprite check, build | Rule | `npm run update` | `audit.ts`, `check_sprites.ts` |
| 17 | Publish: commit and push (Pages redeploys), rebuild the LAN preview (`npm run build`), the widget picks up `widget.json` (and its own code) within about 2 hours | Rule | After the checks pass | Step 7 |

**Players missing from a full-league recording are retired** (owner: "if a player does not show up in the screen
recording assume that they have retired"): when an upload covers every club's roster, anyone active before who is on no
roster gets `fact.set players/<name>/status "Retired"` (source "owner", reason quoting this rule) in the same or a
follow-up bundle, with no question asked. The owner's own word overrides it (a release is `team "FA"`, a trade is
`team "<club>"`), and a club change seen on the rosters is recorded from the roster screen as usual.

After an update, ask the owner about anything left open: new players' teams, a misread the audit flagged, open stint
questions in content.json.

The owner sends Retro Bowl screenshots (and maybe a few lines about the season) and asks to "add these". One upload
is one bundle, `data/uploads/<YYYY-MM-DD>-<slug>/`:

- `manifest.json`: the structured mutations (format below)
- `notes.md`: the owner's free text, copied verbatim (only if they wrote some)
- `images/`: the screenshots (or list their paths in the manifest). **Local only:** `.gitignore` keeps every
  bundle image out of git (owner rule: screenshots never go to GitHub); the manifest still names them.

### 1. Transcribe (AI step `transcribe`; trigger: new images)

Each player card shows `POS - FIRST LAST` and GAME / SEASON / CAREER panels. **Use only the CAREER panel**, plus
the award row (RINGS, MVP, OPOY, DPOY, ROTY, SBMVP). players.json keys:

- QB: `g att cmp yds td int sck ratt ryds rtd`
- RB: `g ratt ryds rtd fum rec recyds rectd`
- WR/TE: `g rec yds td fum lng`
- OL: `g blk`
- LB/DB/DL: `g tkl int sck ff`
- awards: `rings mvp opoy dpoy roty sbmvp`
  (`roty` counts both Rookie of the Year awards, Offensive and Defensive; owner: "OROY and DROY exist". Write it as
  Offensive Rookie of the Year for an offensive player, Defensive for a defender.)

Read the pixel digits carefully and cross-check: rushing/receiving `Avg` = yards ÷ attempts (or catches); **QB
passing `Avg` = yards ÷ completions**; `Cmp (x%)` = cmp ÷ att. A QB or RB often spans two screenshots; merge them
into one mutation. Career totals only go up; `apply-upload` refuses a drop (a misread) unless you re-check and mark it.
New players: add them with `team` from the owner. If the owner hasn't said, use `"UNK"` and **ask for their teams**
(stars beside a name don't reliably mean the current team).

Other screens: Super Bowl list → `superbowl.set` (gold rows are the owner's wins); staff screen → `coach.season` /
`coach.set`; the owner switching clubs before the new club plays → `coach.set currentStint` `{team, abbr, from}` plus
`fact.set current_club` (no `coach.season` row until the season is played); record board → `record.set`; team screens → `fact.set active_rosters/<Team>`; the LEAGUE schedule screens (one per week), the standings and the season summary (each opponent's record and O/D rating) → one `schedule.set` for the season (`data/y80/schedules.json`; apply-upload refuses a club outside the 32, a team playing twice in a week, or W-L-T that doesn't match the standings); game Player HOF screen →
`fact.set players/<name>/retired_with`. The site's Hall of Fame is its own (Career Legacy ≥ 7500, see Hall of Fame below); the game's HOF
list must not add or remove anyone. Stale lines in `screenshot_extras.json` (e.g. "Y80, in progress") →
`extras.set <section>/<key>` (value `null` deletes it). A name correction ("rename X to Y") → `player.rename`
(target `POS:Old Name`, value the new name; it renames the player everywhere but the stories), then a `story.set`
rewrite of every season story that names him, in a follow-up bundle.

### 2. Looks (AI step `portrait→look`; trigger: the upload has portraits), retired

**Retired:** the Retro Bowl sprite card variant was removed from the card game (owner: "Remove the sprite card from
the game, it's been a hassle to design the characters and they don't look good either"). Packs no longer roll it,
saved sprite cards load as Locker stall cards, and the Art lab's Poses, Helmets and Faces tabs are gone. Don't
describe portraits or write `sprite.set` / `sprite.image` mutations any more. `data/y80/sprites.json`,
`public/data/sprites.json`, the sprite modules (`art/sprite/`: uniforms and helmets still feed the other card art)
and `check:sprites` stay in place. The rest of this section is kept as history.

Describe portraits as sprite fields (`sprite.set`, the `data/y80/sprites.json` format: skin, hair, facial,
accessories, build, height, pose, eyes, signature). Custom sprite images and card-design requests (`sprite.image`,
`card.design`) only when the owner asks (AI step `art`).

- **Standardisation rule:** everything is standard unless specified. Players with no `sprites.json` entry all get the
  same generic character (standard face and body) and vary only by stable rolls seeded by name (hair style, hair
  colour, facial hair, eye colour; loosely matched to the skin tone), the skin toggle (Player editor → Sprite skin tone,
  stored with the player edits; "Auto" = the neutral default), the pose roll, the uniform (the kit the pull rolled, see
  Kits below; the old fixed roll for cards owned before per-pull kits and for galleries) and the number. Only players with a `sprites.json` entry (locked looks from portraits, owner requests)
  deviate: build, signature pose, face, and any hair, facial-hair, eye or `eyeColor` field they set (locked fields win
  field by field; the rolls fill the rest). Only describe league players
  with cards; skip real-NFL players who just share a surname.
- **Custom pixel image:** put the PNG in the bundle and use `sprite.image` (`{"file": "images/x.png", "as":
  "<slug>.png"}`); it is copied to `public/data/sprites/<slug>.png` and listed as `"image"` in the look, replacing the
  generated sprite. Use a transparent background, feet at the bottom edge, about 58 × 60 pixels.
- Pose keys and names: the Art lab's Poses strip (`src/components/collection/art/sprite/poses.ts`); a `pose` lock may
  use the key or the name ("Heisman pose"). The sprite modules are documented in
  `src/components/collection/art/sprite/README.md`; helmet logos are regenerated with
  `python3 scripts/build_helmet_logos.py` (hand-drawn glyphs, no network). After any sprite change run `npm run check:sprites` (every
  pose draws the same head and torso, one baseline, contact poses have stand-ins).

### 3. Notes (AI step `tag notes`; trigger: `notes.md` present)

Each owner note becomes a `journal.add` with the text **copied exactly** (apply-upload checks it appears verbatim in
`notes.md`) and tags: `players`, `teams`, `seasons`, `kind` (`rivalry` | `dispute` | `drama` | `note`). Never
rewrite, summarize or add prose. Owner-stated facts ("he was traded to the Falcons") also become `fact.set`
mutations with `source: "owner"`, e.g. `players/<name>/team`, `team_history`, `career` (`order`, `on`, `stints`,
`longest`, `next_team`, `never`, `says`), `tag`, `card`, `signature_team` (the club his card and banners wear: "where he
was best").

### 4. Apply, rebuild, check

```bash
npm run apply-upload -- data/uploads/2026-10-21-y81-week1 --check   # validate only
npm run apply-upload -- data/uploads/2026-10-21-y81-week1           # apply, log in data/y80/mutations_log.json, rebuild
npx tsc --noEmit -p tsconfig.app.json
npm run build
```

A manifest applies once (its id is logged). `npm run audit` must have 0 errors: it checks every mutation has a
source, reason and trigger, that owner text (nicknames, owner tags, card notes, quotes, journal) matches an applied
manifest, that every Hall of Famer has a speech and every speech belongs to a Hall of Famer, and that speech numbers
still match the data. Read the warnings.

### 5. Speech (AI step `speech`; trigger: the rebuild prints `SPEECH NEEDED: <name>`)

Only when the rebuild finds a new Hall of Famer with no speech, or the owner corrects one.
Write it as a `speech.set` mutation (lane `speech`, target the player's name, value `{"reason": "New Hall of Famer",
"trigger": "Voted into the Hall of Fame: <class>", "text": "..."}`, with the `speech` AI step logged) and apply
the bundle; apply-upload checks the length, the em dash and the closing line, and the audit fails if the speech later
differs from the manifest. Never let the generic template in `src/components/ceremony/speech.ts` show. Match the
existing speeches: a one-line hook, then 2–3 short paragraphs, closing "…, welcome to the Hall of Fame."; about
120–190 words; only facts from the data (play style from his rates, never invented looks or quotes); no em dashes.

### 6. Season story (AI step `story`; trigger: the rebuild prints `STORY NEEDED: Y<n>`)

Only the latest three seasons keep a story (owner: "the stories we don't need all of them anymore, only keep the last
3"). When a new season's story goes in, remove the oldest with `story.remove` (target the season, value null, source
"owner") in the same or a follow-up bundle, and trim any `related` links that pointed into it (a `story.set` of the
seasons that kept them). The builder deletes the removed season's file.

When a season completes (a new `coach.season` row) and `data/y80/stories.json` has no story for it, the rebuild prints
`STORY NEEDED`. Write a news package about that season in a bundle `data/uploads/<date>-story-y<n>/` with one
`story.set` mutation: lane `story`, target the season (`"Y82"`), source `"data:<files read>"`, the `story` AI step
logged, value `{reason, trigger: "Season Y<n> completed (coach.season <n>)", tagline, articles}`. A rewrite (a
correction, stale numbers) is another `story.set` for the same season.

Article: `{id, kind, headline, dek, body: [paragraphs], players: [names], teams: [names], stats: [{label, value,
source}], related: [ids of earlier articles it continues]}`. `kind` is `lead` (exactly one) | `feature` | `trade` |
`rise` | `fall` | `rivalry` | `chase` (record watch) | `milestone` | `wherenow` | `quickhits` (at most one; `body` is
4–8 one-liners). About 7–10 articles. Ids are unique across seasons (`y82-...`); `related` may point at an earlier
season's article, which the Timeline shows as "Continued from…". The first `stats[]` entry is the card's big number.
The season value may also carry `didYouKnow: [{id, text, players, stats}]`: short standalone facts (statistical
outliers with small samples, rookies posting elite numbers, oddities like most rings without an MVP), at most 40 words
each, under the same rules; the Timeline shows them as a rail and the Arcade widget shows one a day.

A **lasting rivalry** (content.json `rivalryFiles` with `status: "lasting"`, see "Rivalry files" below) that met the
coach's club that season deserves a `rivalry`-kind article: tell the series from its file (record, streaks, biggest
margin), citing `schedule.json headToHead/<Club>/...`.

Research first: players.json, the two market snapshots around the season (career deltas, OVR, grades, values),
super_bowls.json, coach.json (and `currentStint`), owner_facts (trades, current club, careers), journal.json,
records.json, content.json (storylines, rivalries, headlines, record chases, eras), stints.json, families.

Write it as a professional sports outlet covering a real league (owner: "love the stories but remove my words or
'the owner', treat it like a professional story"). Creative liberty (owner: "feel free to take creative liberty on how
the players feel and what it means etc etc"): narrative voice, emotion, stakes and interpretation are welcome ("you
could feel Lock's relief in New York", what a trade means for a franchise or a rivalry). **Immersive, league-wide**
(owner, 2026-11-14: "make them a bit more immersive when it comes to the articles, some can be critics, show drama
through trades performances etc, and it doesn't have to be specific to my players, where there is something to write
about go for it regardless"): this holds for stories, hot takes and tributes alike.
- Cover the whole league, not only the coach's club: any club's collapse, a rival's dynasty, a breakout on a bad team,
  a veteran fading elsewhere, a lopsided trade between two other clubs. Aim for a real share of each package away from
  the coach's club whenever the data has a story there.
- Some pieces may be critical: a columnist panning a trade, a player who disappeared in a big season, a club that
  wasted a star. They argue with figures, never with invented facts.
- Find the drama in the data: trades told as gambles with what each side gave up and how it turned out (the market
  at the time, games and rings since), slumps and comebacks (season deltas between snapshots), injuries (missed games),
  rivalries, record chases, a contender's sudden fall in the standings (schedules.json), the end of a career.

Hard rules (unchanged by the above):
- Every fact, number, team and who-went-where is true to the data: stats, Super Bowls, coach seasons, trades and owner
  facts, the record board, the market, stints, families, skill grades, headlines. Trades are told as the whole chain,
  ending at each player's final club (owner: "oxley went to the bears, there were so many trades").
- Never mention the owner, his notes or the person playing the save, and no second person ("you", "your"). The coach
  is Dorren Skura ("Skura", "the coach", "the head coach"). What the owner told us is restated as plain reported
  fact with no attribution (Conklin is "Takeoff" for a vertical that catches anything above his head; nobody Skura
  has coached recovered more fumbles than Van Oxley).
- Nothing in quotation marks except a player's nickname: no journal quotes, no direct quotes attributed to players or
  coaches, and no invented contracts or off-field events.
- Missed games are injuries (owner: "note that some players play less games due to injury"; later: "note that if any
  player misses games its cuz they're injured not benched etc etc"): when a player's games for the season (the `s.g`
  change between the two snapshots around it) are fewer than his club played (a teammate's full count, e.g. the
  champion's 20), he missed those games through injury. Say so plainly ("missed 2 through injury", "injury cost him
  those games"); never suggest benching, rest, a lost role, age or a new team as the reason, and never name a specific
  injury, body part or diagnosis. Cite the games figure (and the gap, as `<a> minus <b>`). The same rule holds for hot
  takes.
- Play style comes from rates (yards per catch, tackles per game…), never from imagined looks.
- No em dashes. Lead body 180–350 words, other articles 90–220.
- Every number written in a headline, dek or body is in that article's `stats[]` with its source. Sources
  (`scripts/story_check.py` documents them all): `players.json QB:Ty Lock yds` (a career total; `yds/rec` for a
  rate), `market_history.json <snap> <POS:Name> <field>` or `<snapA>..<snapB>` for the change on a season's card
  (`s.yds`, `ovr`, `value%`, `s.yds/s.rec`), `super_bowls.json Y82 <field>`, `coach.json Y82 record` /
  `coach.json superBowlRecord/0/titles`, `records.json <record> mark`, `content.json rivalries/[id=rival-eagles]/record/won`,
  `<a> minus <b>` for a gap, `crossed: market_history.json <A>..<B> <POS:Name> <field>` for a round milestone passed,
  `save_state.json <path>` for the live save (`players/RB:Ryland Maxwell/age`, `clubs/Eagles/w`; current season only)
  and `content.json mechanics/<path>` for the game-mechanics numbers.
- **Game mechanics** (stories and hot takes alike): writers may explain with the rule facts in content.json
  (`ruleFacts`, numbers in `mechanics`: defensive credit, the injury model, draft quality, the upset index, final
  seasons, star ceilings; see "Game-mechanics rule facts" below) and `docs/GAME_MECHANICS.md`, citing every figure
  from `mechanics/...` or `save_state.json`. A rule explains, it never invents: no named injury, no claim the data
  contradicts (defensive linemen do have interceptions here).

**Art** (owner: "use the sprites in the news articles when we talk about them, feel free to create graphics with VS
or the turf weather snow etc, full creative liberty with the new sprites"): every article is drawn as a sprite scene
(`src/components/news/ArticleArt.tsx`; the private build only, the public build keeps its club art). A rule picks it
from the kind, players and teams; an article may set an optional `art` hint, `{"scene": "vs" | "turf" | "weather" |
"podium" | "lineup" | "spotlight", "players": [names], "teams": [clubs], "weather": "snow" | "rain" | "dome" |
"clear"}`. Pick **vs** for two clubs or two players squared up (the lead's final, a rivalry, a trade), **turf** for one
player's story (rise, milestone, feature; a chase stiff-arms, a fall is drawn in grey), **weather** when the club's
stadium is the point (a snow game in Buffalo), **podium** for a top three, **lineup** for where-are-they-now or quick
hits. Leave it out when the rule's choice is right. Every name must be a card player, every club one of the 32, and
weather must match the club's stadium in the save (snowfall 50+, rainfall 55+, a roof is a dome); story_check refuses
anything else.

apply-upload runs `scripts/story_check.py` on the mutation (lengths, em dashes, tags exist, every stats value matches
its source, every number in the text is cited, no "owner" or second person, only nicknames in quotes) and refuses the
bundle on any failure. The
audit re-checks the stored stories: a figure that no longer matches the data after a later update is a warning (stale,
like speech numbers), and a story that differs from its applied manifest is an error. The Timeline's "What changed"
area shows it (`src/components/news/SeasonStory.tsx`: masthead, lead hero, feed, quick hits, reading sheet, season
switcher), with the rule-based headlines as "The Wire" above it; the Arcade ticker links to the lead.
**One file per season:** `build_league_content.py` writes each season's full story to
`public/data/league/stories/<Y>.json` and keeps only `seasonStoryIndex` in content.json (season, tagline, upload,
file, article and Did you know counts, the lead's id and headline, every article's id, kind and headline). The site
loads a season's file when it is shown (`loadSeasonStory` / `useSeasonStory` in `src/utils/leagueContent.ts`,
memoized per season, with a loading placeholder); a deep link (`openSeasonStory(id)`) finds its season in the index
and opens once that file is in. `build_widget_data.py` and `update.py` read the files too. The audit errors when an
index entry has no file, a file has no entry, or a file differs from `data/y80/stories.json`.

### 6b. Hot takes (AI step `takes`; trigger: the rebuild prints `TAKES NEEDED: Y<n>`)

The fourth AI lane (owner, 2026-11-12: "New AI lane"). When a season completes and `data/y80/hot_takes.json` has no
takes for it, the rebuild prints `TAKES NEEDED`. Write them in a bundle `data/uploads/<date>-takes-y<n>/` with one
`takes.set` mutation: lane `takes`, target the season (`"Y90"`), source `"data:<files read>"`, the `takes` AI step
logged, value `{reason, trigger: "Season Y<n> completed (coach.season <n>)", intro?, takes}`. A rewrite (a correction,
stale numbers) is another `takes.set` for the same season. The first set is `data/uploads/2026-11-12-takes-y90/`.

A take: `{id ("y90-take-<slug>"), headline (the take itself, one punchy line, at most 20 words), dek (one line on the
evidence), body: [1-3 paragraphs, 60-180 words], heat: 1 | 2 | 3 (warm, hot, scorching), players: [names], teams:
[names], stats: [{label, value, source}]}`. About 8-11 takes a season. `intro` is one or two lines with no figures.
The first `stats[]` entry is the card's big number. Ids are unique across every season's takes and never reuse a story
article or Did you know id.

Write it as a sports columnist: provocative, opinionated, willing to rank and to call players overrated, but every
fact true to the data. The Season Story rules apply word for word (`scripts/story_check.py check_takes` runs
`check_article` on each take): every number in the headline, dek or body is in its `stats[]` with a source that
resolves and matches, no em dashes, nothing in quotation marks but a nickname, no "owner", no second person, the coach
is Dorren Skura, no invented injuries, contracts or quotes. A take the data can't back is dropped or rephrased, never
stretched (ages aren't in the data; the record board counts the coach's club only). Rates must resolve too:
`players.json QB:Ty Lock yds/g`, sums `td+rtd/g`, percentages `cmp/att%`, season rates
`market_history.json <snapA>..<snapB> <POS:Name> s.ryds/s.g`; a record-board mark counts by its number in a gap
(`records.json Best passing season mark minus …`).

**Art**: a take is drawn as the player under a spotlight tinted by its heat; the optional `art` hint (step 6) may pick
another scene (a vs for a two-man argument), under the same checks.

apply-upload refuses the bundle on any failure. The audit holds `hot_takes.json` to its last applied `takes.set` (a
difference is an error), re-checks every figure (a stale one is a warning), and checks the site's copy:
`build_league_content.py` writes every season to `public/data/league/takes.json` (newest first) and a `hotTakesIndex`
(season, upload, count, each take's id, heat and headline) to content.json; `build_widget_data.py` puts the latest
season's take headlines in widget.json (`takes`, with `takesSeason`). The Timeline shows them under the Season Story
(`src/components/news/HotTakes.tsx`, loaded once by `useHotTakes` in `src/utils/leagueContent.ts`), for the season
the story's switcher shows (falling back to the latest season with takes): heat meter (pixel flames), the take, the
dek, the first figure as a big number (source on hover or tap), player chips in club colours, and the argument with
every figure and its source behind a toggle. The story's Did you know facts sit above the feed as their own deck
(`src/components/news/DidYouKnow.tsx`: one card at a time with previous, next, shuffle and All facts on a phone; a grid
from 768px).

### 6c. Player tributes (AI step `tribute`; trigger: the rebuild prints `TRIBUTE NEEDED: Y<n> POS:Name (<reason>…)`)

The fifth AI lane (owner, 2026-11-14: "both yes" to "Should player tributes become a new written article type, checked
like the Season Story?"). A tribute is a long-form feature about one player's whole journey as far as the data knows it:
every club (stints), the trades and who went where (owner_facts `career.says`, `team_history`, the trade chains), the
drama (journal notes that name him, restated as reported fact, never quoted), his rise and fall in the market (OVR,
grade, card value across the snapshots), records, awards, rivals, Hall of Fame standing and, for an active player, the
live save (age, final season by the retirement clock). Professional sports-feature voice with interpretation ("was that
trade a risk? what did the market say at the time").

**Who qualifies** (`tribute_candidates()` in `build_league_content.py`, `tributeCandidates` in content.json): Career
Legacy at the Hall of Fame bar or a Hall of Famer, AND at least two of: two or more clubs or a trade on record, a
journal mention, a record (club board or league career mark), named as a rivalry's star, four of the five award kinds
(ring, MVP, Player of the Year, Super Bowl MVP, Rookie of the Year), an owner career line. 20 players on 2026-11-14.

**One tribute per season** (owner, 2026-11-14: "pick one per season based on relevance for that season or if there's no
one notable pick from the list"). `tribute_plan()` in `build_league_content.py` → `tributePlan` in content.json
(`[{season, player, reason, detail, score, signals, written}]`, from the first season a tribute was written, Y94):
each completed season scores every candidate by what happened to him in it (`tribute_signals()`, weights in
`TRIBUTE_SIGNALS`):
- `hof` 3: voted into the Hall of Fame that season (its class);
- `retired` 3: his final season (retired now, games last rose that season) or a Retired status fact in its bundles;
- `gauntlet` 3: completed the award set that season (ring, MVP, OPOY/DPOY, Rookie of the Year, Super Bowl MVP);
- `record` 2: a record-board mark dated that season or set by its bundles, or took a league career mark;
- `award`: MVP 2, OPOY / DPOY / Super Bowl MVP 1 each (career deltas across the season's snapshot pair, only for a
  player whose games rose);
- `story`: the Season Story's lead names him first 2, at all 1;
- `trade` 1: moved off a known club by a team fact in that season's bundles.

A season's bundles are the ones applied after its `coach.season` row (the import opens it; follow-ups stay with it).
The best score at **3 or more** (`TRIBUTE_NOTABLE`: one big moment or two smaller ones) is the pick; ties by Career
Legacy, then key. Nobody clears it ("no one notable") → the queue's head: candidates with no tribute and no earlier
pick, highest Career Legacy first (`tributeQueue`). A player with a tribute is never picked again, and a season whose
bundles wrote a tribute keeps it as its pick, so later uploads never re-pick a written season (Y94: Ryland Maxwell,
which the rule also picks: the Gauntlet, records, MVP, the lead). The rebuild prints `TRIBUTE NEEDED: Y<n> POS:Name
(<reason>: <detail>)` only for the latest completed season's pick when it has no tribute, plus a `Tribute queue: N
players` line; the audit warns (never errors) while that pick is unwritten. Write the pick; another tribute only when
the owner asks for one.

Write it in a bundle `data/uploads/<date>-tribute-<slug>/` with one `tribute.set` mutation: lane `tribute`, target
`"POS:Name"`, source `"data:<files read>"`, the `tribute` AI step logged, value `{reason, trigger, nickname?, deck,
chapters}`. `tribute.remove` (value null) deletes one. A rewrite (a correction, stale numbers) is another `tribute.set`.
The first is `data/uploads/2026-11-14-tribute-maxwell/`.

- `deck`: one or two lines under the hero, no figures, at most 60 words. `nickname` must be his players.json `nick`.
- `chapters` (4-14): `{id ("<player-slug>-<slug>", unique across tributes, stories and takes), kind, club?, headline (at
  most 16 words), dek?, body, players, teams, stats, art?}`. Kinds: `chapter` (a club chapter, at least two; `club` one
  of his stints; 70-260 words), `trade` (60-220; carries `trade: {after: "Y82", snapshot, later?, sides: [{to, players:
  ["POS:Name"]}]}`), `market` (30-160; `market: {players: [him, up to two others]}`), `rival` (30-160; `rival: {player}`),
  `numbers` (15-120; at least 4 stats, which are its tiles), `lastlap` (30-160). At most one market, rival, numbers and
  last lap.
- The structured cards carry only keys: the builder fills their figures from the data (each trade side's OVR, grade,
  card value and games at `snapshot`, games and rings gained by `later`, and whether he played for the club he was
  traded to; the card value per season from the season-end snapshots from his first stint; the rival's career side by
  side) under the chapter's `data` in the site file.
- The Season Story rules apply word for word (`scripts/story_check.py check_tribute` runs `check_article` on every
  chapter): every number in a headline, dek or body is in that chapter's `stats[]` with a source that resolves and
  matches, no em dashes, nothing in quotation marks but a nickname, no "owner", no second person, the coach is Dorren
  Skura, no invented quotes, contracts or injuries, missed games are injuries. Extra sources: `league_records.json
  <path>` (public/data/league/records.json, the league-wide marks) and `halloffame.json <path>` (the ballot).
- A tribute spans a career, so prefer frozen sources: a season's change between its two snapshots
  (`market_history.json <snapA>..<snapB> ...`) or a past season's end-of-season snapshot, not live career totals, where
  a figure describes the past. Current-career figures are fine but go stale (audit warning) and need a refresh.

apply-upload refuses the bundle on any failure. The audit holds `tributes.json` to its last applied `tribute.set` (a
difference is an error), re-checks every figure (stale is a warning), and checks the site's copy: one file per tribute,
`public/data/league/tributes/<pos-name>.json` (the stored text verbatim plus `hero`, `journey` and each card's `data`),
and a `tributeIndex` in content.json (key, file, nickname, deck, chapter ids, kinds and headlines). The widget ignores
tributes for now. **Site:** `src/components/tribute/` (`TributeView.tsx`, mounted once through `TributeHost` in
`pages/Index.tsx`, opened with `openTribute(key)`; `TributeButton` shows only when he has one): a "Tribute" button on the
player card beside Deep Dive, "Read his tribute" in the Deep Dive hero and on a Hall of Fame plaque. The sheet: a hero
(his sprite celebrating, the nickname as a watermark, the deck), the journey strip (him in each club's kit, a logo
without private sprites), the sections in order with every figure and its source behind a toggle; loaded on demand
(`loadTribute` / `useTribute`), a delayed loader, reduced motion respected.

### 7. Commit and push

Commit to `retrovault-v2` with a message listing who was added or updated (include the bundle). The site redeploys
in about two minutes. Reply with a short summary: updated players, new players needing teams, anything notable
(records broken, new Hall of Famers, open questions in content.json).

### Manifest example

```json
{
  "id": "2026-10-21-y81-week1",
  "created": "2026-10-21",
  "images": [
    {"file": "images/IMG_6301.PNG", "shows": "QB Ty Lock career card"},
    {"file": "images/IMG_6302.PNG", "shows": "Super Bowl winners list"}
  ],
  "ai_steps": [
    {"step": "transcribe", "reason": "Images need reading", "trigger": "New images in the upload"},
    {"step": "tag notes", "reason": "Link the owner's notes to players and teams", "trigger": "notes.md present"}
  ],
  "mutations": [
    {"lane": "stats", "op": "player.set", "target": "QB:Ty Lock",
     "value": {"g": 61, "att": 1980, "cmp": 1402, "yds": 15880, "td": 171, "int": 31, "rings": 1},
     "source": "image:images/IMG_6301.PNG", "reason": "Career panel", "trigger": "New image"},
    {"lane": "stats", "op": "superbowl.set", "target": "Y81",
     "value": {"number": 140, "roman": "CXL", "winner": "Jets", "score": "31-24", "loser": "Chiefs",
               "your_result": "won", "your_team": "Jets"},
     "source": "image:images/IMG_6302.PNG", "reason": "Super Bowl winners list", "trigger": "New image"},
    {"lane": "stats", "op": "fact.set", "target": "players/Obinna Leary/team", "value": "Seahawks",
     "source": "owner", "reason": "Owner: traded to Seattle", "trigger": "Owner statement in notes.md"},
    {"lane": "notes", "op": "journal.add", "target": "y81-chiefs-feud",
     "value": {"text": "The Chiefs ran up the score in week 3. I haven't forgotten.", "kind": "rivalry",
               "season": "Y81", "players": [], "teams": ["Chiefs"], "seasons": [81]},
     "source": "owner", "reason": "Owner season note", "trigger": "notes.md present"}
  ]
}
```

The first bundle, `data/uploads/2026-10-19-y80-initial/`, is the backfilled record of everything before the
pipeline existed (IMG_6141–6205, the coaching screen recording, owner facts given in chat). Applying it to the
current data is a no-op.

## Save import (the game's own save replaces screen recordings)

The owner's NFL Retro Bowl save comes off the iPhone with `scripts/pull_save.py` into `data/saves/<date>/nfl/Documents/`
(a second pull the same day goes to `<date>-<HHMMSS>/`, never over the first, and the pull prints the season and whether it is complete, so several seasons can be pulled offline, one after each Super Bowl, and imported in order later with `--save`; **git-ignored, private: never commit or push the raw save**; only the data files derived from it through an upload
bundle are committed, like screenshots). `scripts/save_read.py` reads the newest pull, picks the slot with the highest
`settings.year` (or `--slot N`, or `--save <file>`), normalises it and matches its players to `players.json` by
normalised name (accents folded, apostrophes dropped, the site's `normalizeName`) and position (save codes 8 CB and 9 S
are both DB; a name found once at another position in the same stat group also matches; uids repeat in the pool, so
never key on them). The verified stat mapping, the "playing" rule and the rounding rule are in `docs/GAME_MECHANICS.md`
"Save format". Reading a save is **data entry, not an AI step**: no `ai_steps`, every mutation's source is
`save:<file>` and the manifest carries `save` {file, path, sha256, season, week, complete} (apply-upload checks the
source names that file).

- `npm run -s save:check` (`save_read.py --check`): reconciliation report, no writes. Matched count, every field where
  Retro Vault's career differs from the save's (career before this season for players still playing, the career as it
  stands for the rest), players new in the save, Retro Vault players the game has dropped (long retired), Retro Vault
  actives not playing in the save, club differences.
- **Live mode** (mid-season, any time): `python3 scripts/save_read.py --state` writes
  `data/uploads/<date>-save-y<n>w<week>/manifest.json` with one `save.state` mutation (lane `stats`, target
  `Y<season>w<week>`, source `save:<file>`), then `npm run update -- <bundle>`. apply-upload writes the value whole to
  `data/y80/save_state.json` (each save.state replaces the last): per player keyed by Retro Vault key (`POS:Name`,
  playing players only) the club, age, the four ratings and their ceilings (`max_*`), `injury_week`, `contract`
  (1 to 3, likely years left; not checked against a screen), `salary`, `delay_retirement`, `xp_level`, `spos` (the game's own position: CB and S apart, they differ in pay), `signed_year` (only when set: the season the coach last signed, re-signed or traded for him; a re-signing resets it) and the season so far in Retro Vault keys; `newPlayers` (playing
  in the save, not yet in Retro Vault; kickers and punters left out, Retro Vault has none); per club W-L-T now and the
  offense / defense ratings and its stadium weather (`rainfall`, `snowfall`, `roof`: 0 open air, 1 and 2 covered); the
  coach's seasons with their playoff record (`coachHistory`: year, club, W-L-T, playoff `pw` / `pl`, finish); every league game of the season (`leagueGames`: week, home, away, `hs` / `as` once played); settings (facilities, `salary_cap` in force = base + boost and `salary_cap_base`, fans, coach rating, `credits`, `draft_picks` per round, `games_coached`, `difficulty` 1–4, `training` regimes 1–3, `roster_cap`, `facilities_upgraded`: the week each was upgraded this season, 0 = not yet); `staff` (the club's OC and DC: role, name, rating 1–10, age, contract, trait, level, retirement delay); `counters` (lifetime tallies from the save's `achievements`, `COUNTER_TAGS` in save_read.py: trades in/out, draftees, free agents, cuts, coordinators hired, wins, unbeaten seasons, titles, shutouts, 50-point games, doinks, facility upgrades…; morale and the threshold counters left out); the coach's game log
  (`coachGames`: week, opponent, home, score, result; unplayed weeks have no score). **Never in it** (owner decisions):
  attitude / morale, height and weight (bio is age only), the game's own `hof` / `hof_candidate`. apply-upload refuses
  any of those keys, a player key not in `players.json`, a club outside the 32 or a target that doesn't match the value.
  `scripts/save_state.py` (run by `npm run rebuild`) exports it to `public/data/league/save_state.json` (compact,
  minus `_about`); the audit errors when the data file differs from the last applied save.state, the site copy differs
  from it, a player key isn't in players.json, or a banned key appears. `save_state.py` also builds `public/data/league/live_season.json` from `leagueGames` with `schedule_content.py`'s own `season_content` (the live 32-club table, power, SOS, form, notable games). The Season page reads both (`src/utils/seasonLive.ts`). Each club sheet (Stats → Teams, `teams/StadiumWeather.tsx`) shows its
  stadium's weather odds by the game's rule (`src/utils/stadiumWeather.ts`: rain, then snow from week 12 and in home
  playoff games; a roof plays dry).
  The Front Office's **Club office** reads it too (`src/utils/clubOffice.ts` rules, `src/components/frontoffice/ClubOffice.tsx`
  and `CapSheet.tsx`, under the coach header): the cap sheet (every key player on the coach's club: salary, contract years,
  age and final season, stars now → ceiling, "Signed Y<n>", payroll against the cap with the room left), sortable and
  stacked into cards under 768px; two rule tags per player, **fair salary** (the game's salary formula, stars × position
  pay × 3 × age factor, against his salary: within max(1, 10% of the price) "Fair deal", else "Underpaid" / "Overpaid"
  with the gap; an expiring deal shows its re-price a year older) and **trade value** (the pick the game offers when the
  coach trades him: 1st at 8+ half-stars, 2nd at 4+, else 3rd); the coordinators (each drawn as his own game sprite in
  the club's polo, see Coach sprites below; the pixel-art coach without them) with their team-strength sum
  (0.225 / 0.25 × (key players' stars + coordinator)) and final season (staff max age 65); facilities with the season-end
  decline risk (stadium and training 1 in 3, rehab 2 in 3, none once upgraded that season or at level 1) and the credits
  to protect each; fans, coach rating, credits, draft picks, games coached, difficulty; the franchise counters, club-neutral
  on purpose (owner: they cover the coach's whole career, every club): no club logo or colours, gold on navy, the coach's
  bust in his white polo in the logo's place, his surname on the pennants (`Desk team={null}` in `board.tsx`). Formulas:
  docs/SAVE_INVENTORY.md 7.1–7.3, 7.7, 7.8.
- **Season-complete mode** (after a season's Super Bowl): `python3 scripts/save_read.py --complete` writes an ordinary
  bundle `data/uploads/<date>-save-y<n>/manifest.json`: `player.set` career lines (only fields that changed, Retro
  Vault keys), new players with their club from the save (never `UNK`; at least one game), `superbowl.set` for any
  season missing or different (from `history_bowls`: Y = year − start_year, number Y + 59, the loser's TLA turned into
  the club name, `your_result` from `human` 1 won / −1 lost / 0 not in it), `coach.season` from `history`, `record.set`
  from the record board when the mark or the year differs (holder "QB S. Brandson → WR D. Haley"; marks set after the
  season wait), plus the board's detail `week`, `opponent` (club name), `qb` (a play's QB) and `exact` (2 decimals) on
  game and play rows (a detail-only record.set carries just those keys and makes no headline; the Record Book's Game
  tab shows "Set in week 17 against the Bills", weeks after 18 as playoff games; first applied by
  `2026-11-13-save-y92-records`), `schedule.set` for the season from the save's `schedule.list` (every played game,
  standings by division from `teams.list` W-L-T, ties in team-list order as the standings screen lists them,
  `"weather": 1` on flagged games, the coach's playoff games when `playoffs.list` holds them; screen-only
  `coachOpponents` / `opponentTotals` / `coachPlayoffs` already stored are kept, and every difference from a stored
  season is printed). The save keeps only the season it is in, so the schedule is written only from a pull made after
  that season's Super Bowl and before the new season starts; otherwise it prints why. Then `fact.set
  players/<name>/status "Retired"` for Retro Vault actives no longer playing (a player the coach re-signed past the usual age stays on his club with no `team_leave_reason`: still playing, never retired by age alone; owner, Y97: "brock or maxwell both ahven't retired yet"), and
  `fact.set players/<name>/team` for club changes. `--tag X` adds `-X` to the bundle id. A player whose save total is **below** Retro Vault's is held back
  whole and printed for a human (apply-upload refuses drops). Review the printout, then `npm run update -- <bundle>`, then `python3 scripts/private_nfl_sprites.py` so new players get their own game sprites (the update doesn't run it; commit `public/private-sprites`);
  speeches, stories and takes follow as usual. `--complete --check` is the dry run (builds the bundle in memory and
  prints it; nothing written). The season is the save's latest completed one: its own year once `history` has a row for
  it, else the year before (careers then = save career − save season for players still playing).
- **Career clocks** (`python3 scripts/save_read.py --careers` → `data/uploads/<date>-save-y<n>-careers/`, one
  `save.careers` mutation, source `save:<file>`, target `Y<season>`; written whole to `data/y80/save_careers.json`;
  first applied by `2026-11-17-save-y95-careers`; owner: "give me a complete timeline that works and we can be sure is
  100% correct based on real data"): per Retro Vault key the save's `born` (age in season Y = Y − born: ages tick once a
  season and retirees keep ageing in the pool), `delay` (retirement delays), `signed` (signed_year: the season of the
  coach's last transaction with him, signed, re-signed **or traded away**), `club` (his club now, a retiree's last),
  `left` (retired / cut) and a retiree's `last_games` (sta_s isn't reset: his final season, e.g. Brandson's 6 games in
  Y62). `infer_stints.py` turns them into rules: no season before age 17 (nearly every debut is 21–22; Sawyer was 17,
  Maxwell 17), none after the final age (34, 39 for a QB, plus delays); `signed` puts him on the coach's club that
  season or the one before (soft, cost 2: a draft pick traded before playing leaves no season); debuts away from 21–22
  cost a little; when one extra club can't explain the rings inside the window, two are tried (Friend: Vikings Y68–69
  and Titans Y70–72 before his Seahawks years); and a star QB (players.json score 1500+) pays 1 a season for sharing
  the coach's club with a higher-ranked star QB (a second pass; the rings can still force it, Wayne Wilson and Aubrey
  Jewell on the Y40 Chargers). Players the save has dropped (long retired, about 190) keep the ring-arithmetic
  solution. Refresh the clocks after each season-complete import (the save drops more retirees each year, so a later
  bundle would hold fewer players, so `--careers` merges the stored clocks with the new save's: the newer save wins field by field, except `ages` (every age a save recorded, by season) and `born` (the earliest any save implies), because the game sometimes holds a veteran's age for a season (31 players between the Y95 and Y97 saves). Stories cite a past season's age as `save_careers.json age Y95 <POS:Name>`: the age a save recorded that season, else the nearest saves; never `save_state.json` for a past season, which goes stale. A season the save moved past before it was pulled (Y96) keeps its careers, Super Bowl, coach row and records, but loses its weekly games for good).
- **Save over transcriptions** (owner, 2026-11-13: "take the save data over the ones i have"): where the save and
  Retro Vault disagree for completed seasons, the save wins. `data/uploads/2026-11-13-save-reconcile/` set the 19
  mismatched (all retired) players' full career lines and awards to the save's `sta_c`, using the existing
  `"_allow_decrease": true` re-check mark where the save is lower (reason quoting the owner), filled the Y67 and Y85
  Super Bowls (`"note": null` in a superbowl.set drops a row's stale note) and added the two record-board marks Retro
  Vault lacked. Never import a mid-season career total into players.json: the live state covers the season in progress.

## NFL nicknames (Wikipedia only)

`players.json` `nick` (NFL build): `fetch_nicknames.py` (Wikipedia list pages) and `fetch_nicknames_lead.py` (each player's own
page: infobox `nickname(s)` and lead "nicknamed/known as/dubbed" quotes, namesake guard by birth year, disambiguated titles
and redirects). Junk is rejected by `junk()` (own name, diminutive, club, generic, over 3 words/24 chars). Best-known rule
(`build_players.apply_nicknames`): a nickname both his page and a list page give, else his page's best (infobox+lead, infobox,
lead, then most lead mentions), else the list page's first. Never invented; re-run both fetchers, then `npm run nfl:rebuild`.

## Owner facts (confirmed; don't "correct" them)

- The current club is the **Eagles** (from Y88; owner: "in this new season i've moved to the eagles"). Before that the
  Falcons Y83–87 (owner: "I switched teams to the falcons") and the Jets Y76–82. The coach is Dorren Skura; his coached
  seasons are in `coach.json` and the current stint is its `currentStint` ({team, abbr, from}), mirrored by
  `current_club` in `owner_facts.json`. Code never hard-codes
  the club: it reads `currentClub()` / `useCurrentClub()` (`src/utils/club.ts`); the audit errors if the two disagree.
- Real NFL legends appear only in the games, never in league stats or the Collection (cards are league players only).
- Active players show an **Active** tag (owner: "add in a little in the league rn indicator for the players that are",
  "An active tag"): `InLeague` / `isInLeague` in `src/components/InLeague.tsx`, active on a club only (no free agents,
  no real NFL legends), in search rows, the player picker, the Deep Dive and game cards; never on a collectible card's
  face (cards are timeless) and never as a game clue. Retired is still never shown.
- Single-season stats are intentionally not tracked.

## How the generated parts work

- **Career stints** (`scripts/infer_stints.py` → `data/y80/stints.json`): ring arithmetic over Super Bowl winners,
  games per season, hard anchors from the record board (`records.json` counts the owner's club only) and from
  `owner_facts.json` (`career.on`, `career.stints`, `season_rosters`), and the owner's order of clubs. Evidence text
  is templated ("4 rings = Chargers Y10, Y11, Y14, Y15"). The seasons the market snapshots show him playing (his games went up between two season ends; a lone rise in the first recorded season is an import correction) bound his career: it covers them, and ends at the last one when he was recorded later with no more games. A season between two snapshots in which his games and rings both rose puts him on that season's champion (inside the save's age window; Dotson's Y97 ring was the Eagles'), and the save's final age never cuts a season the snapshots show him playing (a player re-signed past it, Maxwell Y96–97). Ambiguous players become `openQuestions` in content.json;
  the owner's answer is a `fact.set players/<name>/career` mutation.
- **Signature team** (`signature_team()` in `scripts/build_league_data.py` → `signatureTeams` in
  `public/data/player-extras.json`): the club a player's card, art, walkout, HOF card and player banners wear. Owner
  rule: "for the banners if its a current team always change to whatever their current team is, the banner only
  takes the best years after they retire since that's what's best known." **Active** players always wear their
  current team (overriding the stint rule and any owner `signature_team` fact, which stays stored and takes effect
  once he retires). **Free agents** (owner: "free agent"): `fact.set players/<name>/team "FA"` with status `Active`; the league sheet leaves the club blank (the site's "Free agents" fallback), the banner follows the retired rule (where he was best known), and the audit accepts both. **Retired** players: owner fact `players/<name>/signature_team`, else the card's `legacy_team`,
  else the club where he is **best known by what he did there** (`club_points` in `build_league_data.py`; owner,
  2026-11-17: "there needs to be an algorithm for this to determine where he's colored", keeping the 17 hand-set clubs
  as overrides and dropping Maxwell's): 1 a season, 2 a ring, MVP 4 / OPOY or DPOY 3 / Super Bowl MVP 2 / Rookie of the
  Year 1 won while there (career counts rising between consecutive season-end market snapshots, so from the first
  snapshot season on), 1 per record-board mark set there; ties by rings, seasons, the later club. `npm run rebuild` reruns
  `build_league_data.py --extras` after the market snapshot so a just-added season counts at once. A `retired_by` list
  leads with that club (it numbers him). No stints = current team. Stats, rosters,
  filters, jersey numbers and market keys keep the current team (`signatureTeamOf` / `withSignatureTeam` in
  `src/utils/playerExtras.ts`); every player also carries it as `bannerTeam` from the league load (`bannerTeamOf`), which
  search, the games, logos and colours read (owner: "change this to be a constant state since we use that regularly"); the player card's "Latest club" line shows for retired players only. Audit errors
  when an active player's banner isn't his current team, and warns when a retired player's is a club he has no stint
  with.
  **Retired numbers** (owner: Maxwell's number belongs to the Falcons, "run this check for everyone else"): a Hall of
  Famer's number is retired by the club he is best known for, active or not: the retired rule above applied to everyone
  (`legacyTeams` in player-extras.json where it differs from the banner, `legacyTeamOf`; `withHomeClubs` in
  `src/utils/jerseys.ts` numbers him in that club's pool). The owner can name the clubs outright, more than one when both retired it:
  `fact.set players/<name>/retired_by ["Giants", "Buccaneers"]` (owner: "sherm and michael can be retired for both,
  pacheco retired jersey with the packers and jakeem friend both with the jets and seahawks"); the first club numbers
  him, every other one hangs the same number and never issues it (`retiredBy`, `retiringClubsOf`,
  `buildJerseyIndexWithAlso`).
  **The rafters** (approved mockup Rafters.dc.html): a club's retired numbers are drawn as an arena ceiling
  (`src/components/teams/RaftersScene.tsx`, `rafters.css`; data from the jersey index through `src/utils/rafters.ts`
  `useRafters`): steel truss, spotlight cones, a club-colour banner per number with a gold trim (HALL OF FAME, the number,
  the surname, position and years with that club and "N rings here" from the career stints), hung a little unevenly and
  swaying only when motion is allowed (never in lite mode), the club's Ring of Honor (halloffame.json `ringOfHonor`) as
  a band over a crowd silhouette, and a note on how numbers go up (an empty club shows the bare truss and that note).
  Tap a banner for his card, hold it for the quick look; drag it sideways and it swings like a swing seat:
  each wire turns about its own fixed hook on the rail and the banner rides the arc of their ends, level (trailing a touch
  while it moves), then settles; pulled down, the wires give up to 34px and spring back with a bounce (`Pendulum` in
  RaftersScene.tsx writes `rotate` / `scale` / `translate` only, `touch-action: none` on the banner; owner: "make the
  rafters swing, I can drag them", then "it feels like it isn't hanging its just a rotating asset"; reduced motion eases
  straight back). It replaces the old row in the team sheet's Overview
  (`RetiredRafters.tsx` is now a wrapper), sits compact in a Hall of Fame plaque, and has its own Hall of Fame section,
  **The Rafters** (`src/components/hof/HofRafters.tsx`, anchor `hof-rafters-title`, in BottomNav's HOF hold menu), with
  club chips to walk every club. **The player card's badge** (CardBanner.dc.html, `src/components/teams/RetiredBadge.tsx`):
  a retired player's hero gets a small banner per club that hangs his number (at most 3; three slim down), hanging on long wires from the
  top edge (RETIRED, the number, the club's abbreviation, club colours; it replaces the hero's "Number retired by" tag),
  and the identity strip gets a club-colour strip, "#N retired by the <Club>" (a slice of the rafters, `raf-cere`: a steel truss, the number in gold
  with the clubs named, and a banner per club hanging on wires in its colours with a ★ for its Ring of Honor; owner: the
  chip strip "looks a bit boring for what it represents") with the other numbers in those rafters and
  Ring of Honor. The card's identity row (`pc-ids` in PlayerDetailCard.tsx, playerCard.css) hangs Position, Number and
  Club as tiles (position glyph, his jersey, the club puck) under one truss with the rafters strip as a fourth tile:
  one line from 900px, below that the three tiles in a row and the strip a full-width band sized to its banners. The Deep Dive
  hero hangs the same banners (`RetiredHangers`, `.dd-hangers`) on its right, between the sprite and the career numbers;
  small in the top right corner on a phone. Either opens that club's rafters: `openRafters(clubId)` (`src/utils/raftersLink.ts`) closes the card,
  pages/Index.tsx switches to the Hall of Fame tab and the Rafters section picks the club and scrolls to itself. Never on
  Collection card faces (cards are timeless).
- **Eras**: the owner's coaching stints (`coach.json`), split at 3+ title-less seasons between titles and merged when
  a stint won fewer than 3 titles (the current stint always stands alone); named "<Team> dynasty" (5+ titles),
  "<Team> run" (3–4) or "<Team> years". Key players: best Career Legacy whose stints overlap the era on the owner's club.
- **Edition seed** (`edition` in content.json, `src/utils/edition.ts`): FNV-1a of the season, the number of applied
  uploads and the last upload's id. It changes on every update and never between two rebuilds. Rotating,
  non-identity picks key off it (featured players, hero picks, Front Office headline order, featured storylines, the
  pack shelf accent) so the site looks fresh after each update. Never use it for player identity: sprite looks, owned
  card art, poses and uniforms stay stable.
- **Current season**: derived from the data (the owner's last season in `coach.json`; `latestSeasonYear()` in
  `src/utils/leagueContent.ts` on the site). Never hard-code "Y80" or 80 as "now"; a rollover is just new
  `coach.season` + `superbowl.set` mutations. `career.never` (owner: clubs a player never played for) keeps the stint
  solver and the audit away from those clubs.
- **Hall of Fame** (owner, Y92 rework: "about 20–25, bar 65", "retired only", "ring of honor yes", "every member is now
  treated as completely new if they fit they fit whether its the hall of fame or the ring of honor for clubs"):
  `scripts/hall_of_fame.py` → `public/data/league/halloffame.json`, run by `npm run rebuild` before the content builder.
  Only retired players are eligible. Each player's case is frozen the season he last played (the end-of-season market
  snapshot where his games last went up; a lone rise between the first two recorded seasons is an import correction,
  not a season; one retired before he was recorded freezes at his first snapshot), so later uploads never move a retired
  player in or out. **Hall of Fame Score** 0–100 from that snapshot: standing at his position (his Career Legacy rank
  among every player at his position then: 1st 60, 2nd 54, 3rd 49 … 10th 27, then 2 fewer a place) + honours (30 per
  MVP, 18 per OPOY/DPOY, 12 per SB MVP, 4 per ring, capped at 40, × 0.6) + 15 per league career record he held (the ten in `RECORDS`, Blocks for an OL among them) + 5 per league season record
  he held then (owner, 2026-11-17: "Count season records, at maybe +5 each. yes and career locks for OL"), capped at 100. The
  **ballot**: each season, eligible retirees at 65 or more go in, highest score first, at most 3 a class (the inaugural
  class uncapped); the rest wait ("years on ballot"). First year eligible = First Ballot; one added to the data after he
  retired is a Veteran. Once in, always in (no floor). Owner override: `fact.set players/<name>/hof "in" | "out"`.
  Active players are "Future Hall of Famers" (`watch`, their case today). `isHallOfFamer()` reads the league sheet's
  Inducted column, written from the ballot (`build_league_data.inducted_keys`); `is_hall_of_famer()` and the classes in
  the content builder read the same module, so the whole site, the audit and the widget follow one list.
  **Rings of Honor** (`ringOfHonor`): each club honours its Hall of Famers (`retired_by` clubs, else where he is best
  known) and the retirees best known there with a frozen Career Legacy of 6,000+ or 3+ rings with the club.
  Career Legacy itself is still re-scaled on every upload (position normalization, §2.2 of docs/STATS_REFERENCE.md); the
  frozen snapshot is what keeps the Hall stable.
- **Hall of Fame classes**: the ballot's classes, "Inaugural class" then "Y<n>"; a class's new members need speeches
  (`SPEECH NEEDED: <name> was voted into the Hall of Fame`). A speech for someone not in the Hall is an audit error:
  remove it with `speech.remove` (the text stays in the bundle's history and can be restored when he is voted in).
- **"What changed" headlines** (`build_headlines()` in `build_league_content.py` → `content.json` `headlines`
  `[{kind, text, players, teams, weight}]` + `headlinesInfo`): templated news, ranked by weight (ties by kind, then
  text; at most 2 per player). Inputs: the last two market snapshots (each point carries `grade` and the career totals
  `s`; `market_snapshot.ts` writes them and records the bundle as `upload`), the mutations of the bundles between
  them (`mutations_log.json` → manifests), `records.json`, `super_bowls.json`. Rules: Super Bowls of a rolled-over
  season; record.set / records dated in it; owner `players/<name>/team` facts ("Traded: …"); crossed Career Legacy
  the Hall of Fame bar; new cards; career totals passing a step (10,000 passing yards, 5,000 rushing / receiving yards, 100 passing
  TDs, 500 tackles…); award counts; skill grade families (S/A/B…, `skillGrades.ts` GRADE_SCALE); market movers (≥ 5%,
  base value ≥ 50); plus up to 2 record chases (≥ 85% of the mark). If the latest bundle changed nothing headline-worthy,
  it walks back to the last snapshot pair that did and marks it "Last update". Shown on the Arcade landing (ticker +
  Spotlight) and in full on the Timeline (`src/components/news/WhatChanged.tsx`); `npm run update` prints them.
- **Edition** (`content.edition`, `src/utils/edition.ts`): one seed per applied upload, stable across rebuilds. Used
  only for rotating presentation: Front Office featured stint players and rivals order, Timeline storyline order, the
  landing Spotlight (up to 2 headline players, then top Career Legacy, shuffled per edition) and the Collection
  hero / pack shelf accent (`EDITION_ACCENTS`). Never for player identity (looks, card art, poses, uniforms).
- **Widget feed** (`scripts/build_widget_data.py` → `public/data/widget.json`, about 78 KB): the only data file the
  Scriptable iPhone widget (`public/widgets/retro-vault-widget.js`) reads, from raw GitHub, then Pages, then its cache.
  Templates only, numbers straight from the data: `stories` (the latest Season Story's articles, no quick hits), `takes` (the latest season's Hot Takes: id, headline, dek, heat, team and `players`, up to two card players it names with sprites, the second mirrored so they face each other),
  `didYouKnow` (the story's written facts, then rule facts up to 120: record chases, active players closing on a
  `MILESTONES` step, up-and-comers with an S/A grade or OVR 85+ in 60 games or fewer, oddities such as most rings
  without an MVP, one-team legends, small-sample standouts, rate leaders per position with a minimum sample, career
  leaders and the active leader, iron men, the game-mechanics `ruleFacts` (kind `rule`, ranked after milestones); every rate names its stat, e.g. "scores a touchdown on 27.3% of his
  catches", via `UNIT`), `vault` (every Super Bowl with the owner's wins flagged, the record board credited to the
  owner's club that year, each Hall of Famer with his speech's first line, class and Career Legacy, the generated
  storylines), `movers` (top 2 risers and top faller, base value ≥ 50), the top 4 `headlines`, `spotlightFallback`,
  `hofWatch` (top 5 active non-members under Career Legacy 7,500: points to go, share), `chases` (the closest active
  record chases: have, mark, share, amount to go), `milestones` (top 6 countdowns to a round career number),
  `retirements` and `ceilings` (live save only, with `liveSeason`: top 6 players in their final season, `seasonsLeft`
  0, or one from it; top 6 young players' game stars now → ceiling), drawn in the countdown slot (MILESTONES, FINAL
  SEASON, ROOM TO GROW in turn) and on the lock screen ("Atwell · final season Y95", "Pircher · 3.5→5★ ceiling"),
  `champion` (the latest season's Super Bowl and `run`, the winner's straight titles ending there), `coach` (surname),
  `coachTitles` (the coach's Super Bowl wins), `spotlights` (the spotlight pool: the market's risers, then the notable
  actives, up to 8; per player his Career Legacy `rank`, his position's headline career number `stat` {value, label,
  record when he holds the league mark}, `sprite` and `sil`), `photo` (the champions' photo: the story season's
  champion, its ring holders that season by their stints, the first the lead names `star` and celebrating, the next
  two by Career Legacy, each in the champion's kit), `gauntlet` (the full set a player can win on his side of the
  ball: a ring, MVP, OPOY or DPOY, Rookie of the Year, Super Bowl MVP; every `holders` entry and the `closest` active
  player with what he lacks), `cards` (banner team, OVR, grade, Career Legacy, value change for every player named)
  and `latestUpdateAt` (last applied upload).
  **Widget sprites** (`scripts/widget_sprites.py`, called by the builder; `public/data/widget-sprites/`, committed:
  about 30 PNGs, 45 KB): Scriptable scales images smoothly, which blurs pixel art, so the players the widget draws
  (spotlights with a white silhouette each for the lock screen, the photo, the takes' players) get the site's own
  Retro Bowl sprite pre-scaled 4× with nearest-neighbour pixels, normalised to one anchor (centre line 31.5, feet on
  row 58 of the 64 frame). Same source and rules as GameSprite: `scripts/widget_sprite_picks.ts` runs the site's
  `nflSpriteFor` (club kit, else the neutral kit painted, stand-ins, assigned looks, his role's pose; celebrate for the
  photo's star), `bodyFor` and `gameKitPaint.ts` `paletteFor` on `public/private-sprites/nfl/index.json`; the pixel
  paint and reshape are ports of gameKitPaint.ts. Files no longer named are deleted; output is byte-identical between
  rebuilds. widget.json names each by a path relative to the site (`data/widget-sprites/<pos-name-club>.png`); the
  widget fetches it from raw GitHub's `public/`, then Pages, then its cache (a copy younger than a day skips the
  network), and draws it in a DrawContext at whole device pixels per game pixel (`drawSprite`, `spriteK`). A missing
  sprite (field left out, fetch failed) draws the same layout without him. The audit errors when a named sprite isn't
  a file or a named player has no card. Widget text never says "you" or
  "your": history cards name the coach ("Skura's Ravens won it", "Set on Skura's Ravens in Y46") and storylines are
  rewritten to the third person (`third_person()`); headlines are title-cased with OVR/MVP/II kept (`title_case()`).
  **One script, every size** (`config.widgetFamily`): **large** in three days (owner-approved mockups, 2026-11-14):
  A *front page* (the story over the champions' photo with BREAKING, a spotlight strip with his bust, name in club ink,
  stat line and value change, MARKET beside RECORD CHASE or THE WIRE in turn), B *spotlight* (a hero card: his sprite
  on a club-colour pedestal with a shadow and a faint position watermark, beside OVR · grade, Career Legacy and rank,
  his headline career number, card value; DID YOU KNOW; a countdown with bars: MILESTONES, or FINAL SEASON / ROOM TO
  GROW from the live save), C *hot take* (tightened: heat flames and the headline on top, the two players it names
  squared up on the right as large as fits under the headline, the evidence line bottom-left; one player under a
  spotlight, none = the club's logo; HALL OF FAME WATCH with three bars; FROM THE VAULT); every day ends with the pixel
  footer "Y94 · ED 154" / "UPDATED NOV 14". **medium** (story beside the spotlight) and **small** (spotlight only) as
  before. Lock screen, white-only so it tints: inline glances ("Y94 · Eagles won CLIII, 4 in a row", "Atwell · 126
  tackles to the record", "Maxwell · final season Y95", "Maxwell · ran the Gauntlet, 5/5", milestones, "Skura · 68
  Super Bowl titles"), circular (the record-chase gauge, the Gauntlet as five ring segments, the coach's titles, or the
  spotlight player's white silhouette) and rectangular (the story headline, the record chase with a bar, the spotlight
  with his silhouette, or From the Vault). **Rotation** (owner: "a little bit more than only twice a day"): one turn
  every 3 hours (`SLOT`: 00, 03, 06 … 21 local, 8 a day). Each turn moves the large day to the next of A / B / C
  (offset by `edition.seed`), and the spotlight player, Did you know / From the Vault, the take, the countdown and the
  bottom panels move on, each pool shuffled by `edition.seed` (nothing repeats until the pool is spent); the lock
  screen options turn with it. One story a day; in the 2 days after an update the lead is pinned and tagged BREAKING
  and the front page takes every other turn (A, B, A, C). `refreshAfterDate` is the sooner of 2 hours from now and the
  next 3-hour turn, so a pushed update reaches the widget within about 2 hours.
  **Harness** (`node scripts/widget_harness.mjs [outDir]`): stubs Scriptable's API, serves Request from `public/`, runs
  the script for every view (large × 3 days, medium, small, inline, circular and rectangular in each rotation, offline,
  no sprites), dumps each tree and renders the script's own output to HTML (DrawContext calls as SVG) for a headless
  Chrome screenshot; any exception fails it. **Look** (the site's tokens from
  `src/index.css`, calm on purpose): the background is a DrawContext image (navy gradient, faint scanlines at the top)
  whose one gold element is the signature gold gradient rim (bright gold top-left to deep amber bottom-right). No header
  banner: the story comes first and the pixel footer carries "Y94 · ED 154" and "UPDATED NOV 14". Content padding (`PAD`) keeps
  everything at least 10 pt inside the rim. Cards and panels are fixed-size stacks with their own background image
  (panel fill clipped to the rounded shape, a quiet `--line` rim, a faint team tint and rim, team stripe and dimmed
  logo watermark on player cards). Kickers are muted pixel text from a 5-row glyph table (after Silkscreen) with 7×7
  pixel icons; body text is chalk. **Team colours carry the identity**: every player name (spotlight, market, HOF
  watch, record chase, milestones, small widget) and its progress bar wear the club colour from `teamInk()`, which
  keeps the hue and raises lightness until it reaches 4.5:1 on `#111627`, `#1a2137` and `#090d1a`, switching dark
  navy/black primaries to a real secondary (Bears orange, Patriots red); a fact that opens with the name drops it under
  the coloured name line; wire bullets wear the headline's club (`team` per headline, rule-built). Pixel ▲/▼ arrows,
  neutral rank badges, a red BREAKING tag; team logos are ESPN's dark-background marks (`500-dark`, 120 px via the
  CDN combiner), cached, replaced by the colour bar offline. Every field
  is optional, so an older cached widget.json still draws. The widget's Parameter field sets the tap: empty = the
  site, a Shortcut's name = `shortcuts://run-shortcut`, a URL = as is. The audit errors if widget.json is missing,
  stale (season or edition differs from content.json), names a player without a card (facts, vault, fallback, HOF
  watch, chases, milestones) or an item without a `team` (or with a club outside the 32), has an incomplete countdown, a champion from another season, or "you/your" outside a
  Hall of Fame speech hook.
- **Season Rewind** (owner approved, 2026-11-14: an Instagram-stories-style recap of each season "in the news page";
  `scripts/season_rewind.py`, called by `build_league_content.py` → `public/data/league/rewind/<Y>.json`, one file per
  coached season, plus `seasonRewindIndex` {season, file, club, champion, record, count, kinds} in content.json). Rules
  only, no AI lane: every card's text is a template filled from the data, and the only written words it carries are the
  season's Season Story lead (headline and dek) and its hottest Hot Take (highest heat, first in order), quoted and
  linked. Cards in story order, each skipped when its data is missing (older seasons get cover, champion, records,
  stint-based farewells and outro only; never invented): **cover** (the coach's club, record, finish, his Nth season,
  point differential from schedule.json), **champion** (the Super Bowl score, the champion's record, its title count,
  the ring holders by stints.json for the team photo in the winner's kit, the star = that season's Super Bowl MVP among
  them by market deltas, else the best Career Legacy), **awards** (MVP, OPOY, DPOY, SB MVP: card players whose award
  count rose between the two season-end snapshots while their games rose, with the season line from the deltas),
  **records** (club board rows dated that season, league season marks set in it; card-player holders only),
  **milestones** (the Gauntlet completed that season, else award counts of 2+ and career totals passing a headline
  `MILESTONES` step), **market** (biggest riser and faller in base value, base 50+, played that season), **hof** (the
  season's class from halloffame.json), **farewells** (final season by the snapshots or a Retired status fact in the
  season's bundles; before the snapshots, retired players whose last dated stint ends that season), **power** (power
  No. 1 and the upset of the year from schedule.json), **tribute** (content.json `tributePlan`'s pick, linked when
  written), **story**, **take**, **outro** ("Next: Y95"; the coach's titles and Super Bowl trips through the season;
  the latest season adds the standing record chases and, only while save_state.json's season is the next one in
  progress, its live record; older seasons link to the next season's rewind). Deterministic (two rebuilds identical).
  The audit errors when an index entry has no file or a file no entry, the kinds or count differ, a card names a player
  without a card or a club outside the 32, or a link points at a story lead, take or tribute that doesn't exist.
  The site: a row of story rings at the top of the Timeline news area (`src/components/rewind/RewindRings.tsx`: one
  per season, newest first, the champion's logo, gold until seen at its current card count; seen-state in
  localStorage, try/catch), opening `RewindViewer.tsx` (lazy): a Radix dialog, so the overlay history takes it (the edge
  swipe and Back close it) and swipe down closes it (useSwipeToDismiss); full screen on a phone, a centred 9:16 frame
  from 768px; progress segments whose CSS fill (a transform) advances each card after 6 s; tap right / left, hold to
  pause, swipe left / right between seasons, the arrow keys (Shift for seasons) and Space on a desktop; reduced motion
  never auto-advances and crossfades. Cards (`RewindCards.tsx`, `rewind.css`): club-colour backgrounds, Barlow
  Condensed display type and Silkscreen kickers, count-ups, the private sprites (GameSprite in the season's club kit,
  Skura's CoachSprite in the club polo, the game's turf and crowd painted to the club via `useFieldArt`) with the club
  logos as the public build's fallback; names are club-colour strips (tap: the player card, hold: the quick look,
  `data-peek-ok`). Links close the viewer and open the story (`openSeasonStory`), take (`openHotTake`) or tribute
  (`openTribute`). The Arcade ticker links to the latest rewind (`openSeasonRewind`). Never on Collection card faces.
- **League records** (`scripts/league_records.py` → `public/data/league/records.json`, run by `npm run rebuild` after the
  weekly scores; owner: "have the record book hold mine and the total as well in the DB"): every record on the in-game
  board (`records.json`, the coach's club only) beside the same record across the whole league. Career marks come from
  every career card; season marks from each player's season, the change in his totals between consecutive end-of-season
  market snapshots (one season = 10-21 games; so they start at the first snapshot season and only cover the players
  tracked then). The club's own record stands in the league list (the league mark is never below it; ties go to the
  club). Single games, long plays, kicking and returns aren't in the data, so those rows keep the club mark only. Real
  NFL legends are left out. Each mark carries its club (the coach's club that year for club records, the player's stint
  club that season, else his banner club) and the holder's full name. The Stats → Players Record Book shows it
  (`src/components/stats/RecordBook.tsx`, `clubRecords.ts`): the Career tab's headline chips get a club line under each
  (gold "Club best" when the club's record still leads the league, red "Club" with its mark when the league has beaten
  it), and the Season tab shows the season records as the same chips (holder in club colours, the gap to #2, the club
  line).
- **Game-mechanics rule facts** (`mechanics()` in `build_league_content.py` → content.json `mechanics` + `ruleFacts`
  `[{id, topic, text, player?, team}]`; the widget adds them to `didYouKnow` as kind `rule`): templates over the data
  and the game's own rules (`docs/SAVE_INVENTORY.md` 7.4, 7.5, 7.9, 7.10). **Defensive credit**: DPOYs by position,
  interceptions and sacks per group, the career tackle leaders without a DPOY. **Injury model**: one new injury a game,
  three out at once, the rehab cap on weeks out, only the coach's club rolls (with the live save's games-played count
  per club). **Draft quality**: the next class's best stars `round(8.5 − 3 × win %)` half-stars from the coach's last
  record, how many seasons capped it at 3 stars, and the live season's course. **Upset index**: each league game's
  favourite chance `1 − 0.5 / (round(gap / 4) + 1)` (gap = offense + defense, +1 home) for games between clubs whose
  ratings the season summary shows (the coach's opponents, `coachOpponents`; Y88–Y89 so far), favourites' wins against
  the expectation and the biggest upsets. **From the live save** (only while `save_state.json`'s season is still in
  progress): the retirement clock (final season at 34, or 39 for a QB, plus delays) and the game's star rating now →
  ceiling (`round(10 × ratings / position max)` half-stars) for players 24 or younger with a star or more of room.
- **Weekly scores** (`scripts/schedule_content.py` → `public/data/league/schedule.json`, run by `npm run rebuild` before the content builder): from `schedules.json` (schedule.set) it builds, per season, the coach's game log (opponent records and O/D stars from the season summary, playoff rounds from the season review), a 32-club table with points for/against, differential, strength of schedule (average final win % of the clubs played) and a power score (100 × win % + 1.5 × differential per game + 40 × (SOS − 0.5), regular season only), the upset (the worst final record beating the best), blowout and shootout; across seasons the coach's head-to-head record with every club and game records (biggest margin, most combined points, most points, longest winning streak). Rivalries carry the head-to-head `games`, and a club met twice or more without a winning record becomes a rivalry; a `schedule.set` brings Wire headlines (power No. 1, upset, best defense, blowout); the widget gets `game` facts; stories may cite `schedule.json <path>` / `schedules.json <path>`. The Season page (`#season`, `src/components/tabs/SeasonTab.tsx`, `src/components/season/`) shows them: a season switcher with the current season live from `save_state.json` (`src/utils/seasonLive.ts`: broadcast header, award race by the game's season rating, league leaders, live standings, game log, injury report) and every past season from schedule.json (scoreboard, one standings table with points, differential, SOS and power, the game log, by the numbers, notable games), plus the all-time head-to-head and game records; the Timeline keeps only a link card to it (`SeasonLink.tsx`); the Games tab blends in each club's latest-season form. The audit errors when a schedule.set season is missing from schedule.json.
- **Rivalry files** (owner: "for the rivalry add it as a story if it comes to that, often rivals don't stay for long but
  if they do we can keep the story"; approved mockup Rivalry.dc.html): `build_rivalry_files()` in
  `build_league_content.py` → content.json `rivalryFiles`, rules only. A **lasting rivalry** (`rivalry_status`) is a club
  the coach has met at least 6 times (`RIVALRY_MIN_GAMES`), twice or more in at least 3 seasons
  (`RIVALRY_SERIES_SEASONS`: a home-and-away series, not a club met now and then), with a meeting in the latest completed
  season or the one before (`RIVALRY_RECENT`); Y94: Giants, Commanders, Cowboys. One that qualified but has no meeting
  in the last two completed seasons is `lapsed`. Each file: both clubs, each side's star (top Career Legacy active on
  the club), the record, meetings, points for and against, the longest streak (with its span and average margin), every
  meeting (the biggest margin marked, playoff rounds flagged), templated "story so far" lines (the longest streak, the
  latest season's meetings and any streak a meeting ended, the biggest margin and ties, playoff and Super Bowl
  meetings) and "In the papers" (up to 3 Season Story articles naming the club, rivalry articles first, and 2 Hot
  Takes). The club's entry in `rivalries` gets `file` and `lasting` (a lasting club is added there if missing). The site
  (`src/utils/rivalryFiles.ts`, `src/components/rivalry/`): the Timeline's **Rivalry files** row under the Season Story
  (lapsed files fold under Past rivalries), the Front Office rivals panel's strip, a strip on a story feed's rivalry
  article, and a Season Rewind `rivalry` card (`season_rewind.py`: one lasting rivalry with a notable season, the rival
  winning a meeting, a playoff meeting or the series' biggest margin) all call `openRivalryFile(id)`, which
  `RivalryHost` (pages/Index.tsx) answers with the file as a phone sheet (lazy-loaded). The audit errors when a file
  names a club outside the 32 or a star without a card, its record or points don't add up, its status disagrees with
  its meetings, a paper doesn't exist, or its rivalry entry doesn't point back at it.
- **Autographs** (`src/config/autographs.ts` rules, `src/components/collection/autograph/` canvas, `autos` in
  `src/utils/collection.ts`): the fifth and rarest art variant, `auto` ("Autograph", `src/config/cardTiers.ts`), in
  the retired Retro Bowl sprite's place with exactly its odds and stacking (owner: "aren't they just a replacement for
  the sprite cards with many more variants and rarities?"; "keep the sprites old odds with the diff rarities within the
  autographs having their own rarities"): base weight Standard 3.5, Premium 4, Elite 5, Holo Showcase / Perfect Season
  6.5 (`VARIANT_ODDS`), × tier {1, .65, .45, .15} and × finish {1, .65, .5, .5} (`VARIANT_STACK`), × 0.15 more for a
  Legendary Holo (`VARIANT_COMBO`). About 1 card in 33 from Standard packs; an Autograph Holo Legendary about 1 in
  120,000 cards from the best packs and 1 in 210 million from Standard (`npm run -s sim:packs`). A pull that rolls it
  is signed: `openPack` freezes his snapshot and rolls the autograph, stored as its own item in `autos` (with the
  finish it was pulled at), while `cards[key].variants.auto` counts the finish like any variant (binder tiles, variant
  badges, the variant count, display choice, Best pulls). Pulled only: no shard claim or finish upgrade
  (`isCraftable`); duplicates still give shards; no kit roll (the signed card is the art). Saved sprite cards still load as Locker stalls; autographs from the
  old separate hit get a Base `variants.auto` on load (`migrateAutos`). The hand is fixed by the name (36 Google
  signature fonts × 6 forms, slant, flourish…; fonts load lazily on the first draw); each pull rolls its parallel
  (`PARALLELS` weights: Sticker /99 50 ×3, On-card /50 27 ×5, Inscribed /25 13 ×6, Patch /10 8 ×10, Cut 1/1 2 ×40 for
  Hall of Famers only; a cut without a Hall of Famer or an Inscribed with nothing to inscribe falls back to On-card),
  pen and ink, an inscription, the serial and a 6% throwback design. Price = the card's market value × its finish ×
  (parallel × ink × inscription × serial × throwback), ×2.7 to ×91 (`autographValue`, `autographPrice`;
  `VARIANT_MULTIPLIER.auto` = 1), each autograph its own portfolio holding; an Autograph card with no roll (not owned,
  galleries) uses `AUTOGRAPH_MEAN_MULT`. `VariantArt` draws the `auto` variant with the autograph canvas: an owned card
  shows his best owned autograph, galleries, the Art lab and preview packs a deterministic sample seeded by player and
  finish (`autograph/sample.ts`). The walkout's AUTOGRAPH beat follows the variant. Timeless (owner: "these stats can
  change all the time therefore the card should be permanent and timeless"): rings, Career Legacy tier, Hall of Fame
  class, nickname, number, banner team and colours and his era are frozen into the stored snapshot at the pull and the
  card renders only from it; no stat line, record ribbon or stat wall on its face. Designs by the era his career
  centres on (Leather Y1–25, Broadcast Y26–50, Prizm Y51–70, Night Game Y71–82, Current Y83+; the midpoint of his
  `playerNotes` era). `AutographPreview` rolls samples without touching the collection.
  **Fit:** every signature (any font, form, slant, flourish, inscription) is measured from its own ink at a fixed
  scale and scaled down and nudged until it sits inside its sticker, patch label, cut or the card's art area with a
  margin (`drawSignature` box; cached, so tile and hero match); card type (name plate, kicker, serial, seal, nickname
  watermark) shrinks to fit (`fitText`) and is ellipsized only at its minimum size.
  **Figure designs** (owner approved, 2026-11-13; private-sprite builds only, the public build keeps the plain art):
  his GameSprite sprite in his snapshot club's home kit (`figure.ts`), per parallel: On-card full figure on the era
  scene's horizon with a floor shadow, signed across him; Sticker the figure with a clear glossy label over his lower
  legs; Inscribed the on-card design plus a gold paint-pen inscription; Patch a big head-and-shoulders portrait with a
  framed jersey swatch at lower left, the signature running from it; Cut the figure in sepia with a framed torn-edge
  aged-paper clipping in broad-nib navy. The foil star sits low in the shield's point (`STAR_AT`).
  **Readability rule:** the luminance under the fitted ink is read from the rendered card; an ink below 1.7:1 against
  it is drawn in a contrasting pen (dark or white; metallic paint pens keep their metal), and one still below 3:1
  (or 2:1 against its darkest / lightest patch) gets a thin keyline in the opposite tone; strokes are never thinner
  than 0.7 device px. Only the drawn colour changes: the rolled pen, ink and value never do.
- **Kits** (per-pull uniforms; owner: "considering throwbacks and diff eras are in it would be nice to be a small but
  substantial chase"): every pulled card but the Autograph rolls its kit after the variant (`rollKit`, `KIT_ODDS` in
  `src/utils/collection.ts`): one of his card club's modern alternates (picked evenly) Standard 8%, Premium 9%, Elite
  10%, Holo Showcase / Perfect Season 12%, Legends Exchange 10%; the club's famous era kit (a throwback, "1985 Bears")
  2.5%, 3%, 3.5%, 4.5%, 4%; else home. A club without an era kit or alternates gives that share to home. The tables
  live in `src/components/collection/art/sprite/uniforms.ts` (`ALTS`, `ERAS`; `kitsOf`, `kitUniform`). Owned cards
  store kits per variant × finish (`VariantCard.kits`: finish → kit id → copies); saves from before per-pull kits load
  as `LEGACY_KIT`, which resolves to the old fixed roll (`uniformFor`), so nothing owned changed look. A pull of an
  owned variant × finish in a kit not owned yet is a "New kit" (no shards); the same kit again is a duplicate (shards
  as before). Claims and crafted finishes wear home. The binder tile and the detail wear the best kit owned there
  (era > alternate > home) unless the display choice (`DisplayChoice.kit`) picks another; the card detail lists the
  kits owned and switches between them. The pack reveal stamps ALT KIT · <label> / THROWBACK · <label>, a throwback
  walks out with a short THROWBACK beat (`walkoutBeats.ts`), and the summary counts them. Galleries and samples keep
  `uniformFor`. `npm run -s sim:packs` prints the kit odds per pack.
- **Prizm parallels** (owner: "add Prizm colour parallels (e.g. Red /199, Blue /99, Green /49, Gold /10, Black 1/1)"):
  every pulled Prizm number card rolls a colour parallel after its kit (`rollPrizm`, `PRIZM_ODDS` in
  `src/utils/collection.ts`; colours and runs in `PRIZM_PARALLELS`, `src/config/cardTiers.ts`): plain most of the time,
  else Red /199, Blue /99, Green /49, Gold /10 or Black 1/1, each rarer than the last (Standard per Prizm 8%, 4%, 1.8%,
  0.45%, 0.02%: a parallel on about 1 Prizm in 7, Black about 1 in 5,000; up to 9.5%, 5.5%, 2.7%, 0.8%, 0.04% in Holo
  Showcase / Perfect Season), with a serial out of its run. Owned Prizm cards keep every parallel copy per finish
  (`VariantCard.prizm`: finish → [{c, n}]); copies beyond it are plain, so older saves load unchanged. A colour not owned
  yet in that finish is a "New parallel" (no shards). The art (`NumberArt`) turns its rays, halftone and outline to the
  colour and stamps the serial ("27/99") in the art's top-right corner. The binder tile and the detail show the rarest
  parallel owned unless `DisplayChoice.parallel` picks another ('plain' or a colour); the detail lists the parallels
  owned with their serials. The reveal stamps PRIZM RED /199 etc., Gold and Black walk out with a short PRIZM beat
  (`walkoutBeats.ts`). `npm run -s sim:packs` prints the parallel odds; the Art lab's Card designs tab shows them.
- **Pack opening, "Out of the tunnel"** (owner approved, 2026-11-16: "love the walkout"; `src/components/collection/tunnel/`,
  `PackOpening.tsx`, `Walkout.tsx` `tunnel` mode): every pack opens in a pixel-art players' tunnel (drawn once to a
  canvas by `drawTunnel.ts`, the stadium at the mouth from the game's crowd and turf painted to the current club), tinted
  by pack type. The tear is kept (drag across the top: the strip lifts with the finger, foil sparks, the pack shakes
  harder for better pack types, paper bits, camera flashes), but **nothing shows the rarity before a card is turned**
  (owner, 2026-11-16: "don't do the beam and the highlight for card rarity"): no light leak, beam, tell or finish hint,
  no tier-coloured tunnel light (the light is always the stadium's warm white), no glow on the best face-down card, the
  rip, flashes and crowd depend on the pack type only, and the pack is rolled when the tear completes. The jumbotron
  names a tier only for cards already flipped. Cards land face down, flat and big on the tunnel floor (owner: "bigger
  similar to previously": the pre-tunnel reveal's 116 px, 120 px at 402 wide, three across then a second row, never
  tilted, so the card and its tap target are what they look like). **Tapping:** the floor (`.tn-floor`) covers the whole
  stage above the actions bar and has the one click handler (`onFloorTap`): a tap on a face-down card flips that one, a
  tap anywhere else the next (the title lets taps through); `openRef` / `walkRef` keep two taps in a frame from
  flipping a card twice. (The first tunnel build only listened for taps landing exactly on the floor element, which the
  card list covered, and its cards were tilted in 3D: about 30% of taps missed in Chromium and all of them in WebKit.)
  Each flip stands one up and the jumbotron counts along. The walkout runs in the same tunnel: the player's sprite in
  the pulled kit runs out of it as a white-rimmed silhouette and celebrates
  on the turf. Odds, ordering, decoys, kit / Prizm / autograph beats, skip keys, reduced motion and lite mode as before.
- **The binder** (owner, 2026-11-17: "the binder itself isn't very immersive its hard to see my own cards without
  scrolling"; `src/components/collection/binder/`): right under the pack shelf, a ring binder of sleeve pages (leather
  cover, steel rings, clear pockets; a milestone skin is the cover), 3 × 3 pockets on a phone, 4 × 3 from 640px, a
  two-page spread from 1100px; pages turn sideways (scroll snap, arrows, a page slider, ← →). "My cards" by default
  (remembered per device, `rv:binder:mine`), "Full set" adds the missing cards locked. Search by name or nickname, a
  sort row always in view (Set #, Newest, Rarity, Finish, OVR, Name, Position, Club, and a reverse button), one
  Filters sheet (tier, best finish, position, club logos) with removable pills; Swipe and Sell duplicates sit
  beside the search. Only the pages near the one on show mount their cards, and only once a swipe settles (a button
  turn mounts first, then slides), so no card mounts mid-swipe; the pages are memoized on that settled page. The leather
  cover is `:where(.bk)` so a milestone skin (turf, gold leaf, marble) is the cover, with clear sleeve pages over it.
  The Exchange sits above the Market (owner, 2026-11-17). **Shard workshop** (`ShardWorkshop.tsx`, `shardWorkshop.css`):
  a forge, the chosen player's card on an anvil in his club's glow, a shard gauge with the packs to go, Claim, and one
  swipeable strip. Any player can be claimed (owner: "shouldn't we be able to trade for anybody"), priced by tier
  (`CLAIM_COST` Common 150, Rare 300, Epic 600, Legendary 1,000): tier chips (Legendary first) and a name search fill the
  strip, best OVR first, 60 at most. The binder's locked pockets stay anonymous (no claim from there).
- **Card back** (the face-down side in packs and the walkout; owner picked design 4 of the card-back canvas, 2026-11-17):
  `CardBackArt.tsx`, white chrome refractor (etched diamond texture, a rainbow sweep, `--pk-chrome`), RETRO VAULT top
  and bottom, a navy diamond with a holographic RV ("18–0" for a Perfect Season pack). The rim is an SVG stroke of the
  shield clipped to itself (a clip-path cuts an inset box-shadow at the corners), always silver; the next card to flip
  (`data-next`, only that card) gets a soft white glow around the shield (owner: a yellow rim clashed with the chrome).
  Identical for every card, so nothing shows a rarity before the flip; the tunnel lays its light over `--pk-chrome`.
- **Collection economy** (owner approved all six parts; `src/utils/economy.ts` rules and writes, UI in
  `src/components/collection/economy/`): coins become the trading currency; shards stay exactly as they were (claims and
  finish upgrades). `CollectionState` gains `coins` (older saves load with 0), `coinLog` (newest first, 40 kept),
  `setsClaimed`, `bounties` ({seed, done}), `unlocks` and `cosmetics`; every write goes through `commitCollection` (the
  one save path, fires CHANGE_EVENT). Copies are enumerated by `copies.ts` (kits and Prizm parallels are stored apart, so
  copies pair best kit with rarest parallel; copy 0 of a variant × finish is the one a binder shows). Six parts:
  **Sell** (`SELL_RATE` 0.4 of the copy's market price: `cardPrice` with the kit worn and its parallel, an autograph by
  `autographPrice`): in the card detail under the value panel the copy on show sells, one tap for a duplicate, a confirm
  for the last copy of a variant × finish and a stronger one for a player's only card (he leaves the binder, the
  detail closes); "Sell duplicates" in the binder header sells every copy beyond the best of each variant × finish,
  total shown first, keeping by default one of each kit and Prizm colour and every autograph. **Pack shop**
  (`SHOP_PRICES` Standard 3,500, Premium 7,500, Elite 20,000, Holo Showcase 35,000; Perfect Season and Legends Exchange
  stay earned): calibrated with `expectedPackPrice` (per-tier mean base value × the pack's tier/finish/art/kit/parallel
  odds × the market multipliers; Y92 means Common 61, Rare 731, Epic 4,645, Legendary 30,506 give a market value per pack
  of 3,502 / 7,397 / 20,290 / 32,963), so a pack sells back for about 40% of its price (38–41%; a 40,000-pack
  simulation agrees, medians far lower, about 8% of packs sell back above their price); the shop shows the live
  average sell-back. **Sets** (`collectionSets`, from the data at runtime): every club's active roster (players with
  cards), every Super Bowl the coach won (that club's ring holders that season from the stints, at least
  `SET_MIN_MEMBERS` 2 with cards) and every Hall of Fame class (content.json `hofClasses`); owning every member's card
  (any art or finish) unlocks a one-time bonus (`setReward`: `SET_COIN_SHARE` 0.15 × the members' base values, at least
  300, plus a pack by size: up to 3 Standard, 6 Premium, 10 Elite, more Holo Showcase; a Hall of Fame class one step
  better); ids `club:<Club>`, `sb:<year>`, `hof:<label>`. **Trade-up** (`TRADE_UP_COUNT` 8 copies of Common, Rare or
  Epic for one random player of the next tier, finish/art/kit/parallel rolled at `TRADE_UP_PACK` Premium odds through
  `applyPull`, the pack pull path; a duplicate still pays shards): spares are picked first, and taking a last copy or
  an only card is spelled out and needs a second tap. **Bounties** (`editionBounties`): 3 or 4 per edition, the templates
  shuffled and their details drawn from the edition seed (never Math.random): a club at Silver/Gold or better, a 5%+
  riser, a Prizm parallel (or Blue or rarer), an art of a position, an alternate or throwback kit, a Rare/Epic-or-better
  player at Gold/Silver or better, an Epic or Legendary at a position; a turned-in copy pays the flat reward plus
  `BOUNTY_PRICE_SHARE` 0.4 of its price (the same as selling, so the flat reward is the premium), once per bounty per edition (`bounties.seed` resets the board on an update).
  **Milestones** (`MILESTONES` in `src/utils/economy.ts`, portfolio value as the Portfolio panel counts it; owner approved the
  rewards mockup 2026-11-27 and asked for the Milestones page to show all of it). Binder covers (`ec-skin--<id>` on `.bk`, the
  scene in `economy/CoverScene.tsx` behind the pages): 50K Turf, 250K Night game, 1M Game ball, 4M Playbook, 12M Locker room
  (three stalls hung with the jerseys, club colour and number, of the three most valuable owned cards, `useTopCards`), 25M
  Championship ring. Card backs (`CardBackArt`, `pk-back--<id>`, identical for every card, each sets `--pk-chrome` so the tunnel's
  light still lays over it; White chrome stays the default): 250K Field holo (sheen sweeps, still under reduced motion / lite),
  1M Jumbotron (LED dot RV that flickers on when the back shows), 4M Wax pack, 12M Black ice. Other rewards: 500K Graded slab
  (`cosmetics.slab` = an owned card key, `setSlab`; a clear case with the red RV GRADING · GEM MINT 10 label over that card in its
  binder pocket and in the card detail), 2M Pyro walkout (`setPyro`, `cosmetics.pyro: 'off'` = off; pixel flame cannons
  `economy/pixel.tsx` `PyroCannon`, four hand-set frames swapped in steps, either side of a Legendary's tunnel walkout, never odds,
  not in reduced motion or lite), 8M Trophy case (`economy/TrophyCase.tsx` at the top of the Collection: the three most valuable
  owned cards and a `PixelCup` per milestone reached). Club pennants are not value-gated: owning every card of a club's `club:<Club>`
  set (any art) hangs its pixel pennant (`Pennant.tsx`) over the binder's first page and lights it on the Milestones page's wall of
  32. Unlock ids: the five originals keep their thresholds so old unlocks carry over (`m-250k` Turf, `m-1m` was gold refractor
  now Field holo, `m-3m` gold leaf now Game ball, `m-10m` black chrome now Wax pack, `m-30m` marble now Locker room); new ids
  `m-night`, `m-slab`, `m-led`, `m-pyro`, `m-book`, `m-case`, `m-ice`, `m-ring`. A saved `cosmetics.binder` / `back` of the old
  ids is mapped on load (`LEGACY_COSMETICS`: gold-leaf to ball, marble to locker, gold to field, black to wax). `checkMilestones`
  records them for good; the Milestones tab (`economy/Milestones.tsx`) shows the value track, every reward as a live preview
  with its state and Use / switch / pick control, and the pennant wall. `setCosmetic` / `setSlab` / `setPyro` write through
  `commitCollection`. (Value scale: every player's card once at Base is about 1M, every art at Base about 13M.) **Balance pass** (2026-11-13, a year of simulated play for casual, regular and grinder profiles): trade-up was
  5 for 1 (a trade-up then a sale paid 2 to 5 times selling the inputs), sets paid 0.5 (1.96M in all, about half a
  regular player's coins), bounties 0.75 and milestones 250K to 30M (the top two out of reach in a year); now 8, 0.15,
  0.4 and 50K to 12M. Packs were already a sink (37–40% back). The Exchange section (Shop, Sets, Trade-up, Bounties, Milestones tabs, recent coins) sits under the Market;
  the coin balance shows in the Collection header beside the shards.
- **Private game sprites** (owner's choice, 2026-11-13: show Retro Bowl's real sprites for immersion, but only on this
  Mac; the art is New Star Games', the NFL edition's carries NFL/NFLPA marks; later: "feel free to take creative liberty
  and use them where u see fit in the games and across the website", then sprites v2: bigger, centred, one style). They
  live in `public/private-sprites/`, **committed and deployed** (owner, 2026-11-14: "i'd rather take the small risk …
  quite literally no connection to the outside world other than just me going through MY OWN data"; the repo and the
  Pages site are public, so the art is publicly reachable and stays in git history). **Source:** the owner's save
  (`scripts/pull_save.py` → `data/saves/`), then `python3 scripts/private_nfl_sprites.py`: it matches players with
  `scripts/save_read.py`'s matcher (a pool uid shared by different-looking players is ambiguous and skipped, an unset skin value such as a draft prospect's `col_skin` -4 doesn't count as a different look; one
  shared by look-alikes, the game's generated templates, is used) and copies every kit and pose of the matched players'
  64 × 64 sprites, the real NFL legends' (arcade games only), and the game's ~100 generated look templates as stand-ins,
  with `nfl/index.json` (players, legends, standins, clubs, and `anchors`: each file's centre line and feet row).
  **Additive: never removes a player's sprites** (the game keeps sprites only for players in its current save): a run
  keeps every entry and file an earlier save gave, refreshes the players this save matches (new kits and poses join
  the old) and adds new ones; an ambiguous uid is skipped but an existing entry stays. **Assigned looks** (owner: every
  league player with a card gets a sprite): a player still without an entry gets a look from the pool (the generic
  templates and the real NFL players' sprites in the save, never a legends.json player), fitting his skin (save
  `skin`/`col_skin`, else his sprites.json skin; the save has no hair fields), FNV-1a seeded by `POS:Name`, preferring
  one nobody at his position or on his club wears; stored as `"assigned": true, "pool": "generic" | "real"`, painted
  into his club kit, kept on later runs, and always replaced by a real match. It prints kept / refreshed / added /
  skipped as ambiguous / assigned. `python3 scripts/private_sprites.py` cuts the regular game's sheets, the last fallback. **Order for a player:** the
  kit the save drew for his banner club (his current club if he has none) → the save's neutral white kit painted into
  that club's home kit (`src/utils/gameKitPaint.ts`: the neutral kit is one fixed body template, `#bfbfbf` cloth,
  `#8f8f8f` shading, `#fbfffd` trim, rows 27-40 jersey, 41-51 pants, 52-55 socks; skin, shoes, gloves and ball kept)
  → for a player the save lacks, a stand-in template (seeded by position:name, matching his skin where known), painted
  the same way → the regular game's sprite recoloured (`gameSpriteArt.ts`) only when the save's sprites are absent →
  nothing. Nobody shows white unless he has no club (a small "Away" tag where `showKit` is on). **One style, one size
  system** (`src/components/GameSprite.tsx`): `figure` (the whole player, a 64-unit box) or `bust` (32 × 36, head and
  shoulders), sizes s / m / l = 1×, 2×, 3× (64, 128, 192 px figures); every sprite is centred on its own centre line and
  stands on a shared baseline (row 59), never on its canvas. s: search rows; m: banners, cards, game cards, list rows,
  the formation and team photo; l: Deep Dive hero, player card stage, Hall of Fame busts and Legends' Row, hero banners,
  the photo's star. **Poses carry meaning** (`action`; the save's poses: 1 standing, 2 ball at his side, 3 arm raised,
  4 ball tucked, 5 spinning the ball): idle (his role's pose: QB 2, RB/WR/TE 4, everyone else 1); celebrate 3 (a
  correct answer, a Hall of Fame induction, the champions' star); stiffarm 4 (a club record the league broke, Record
  Book); run 4 (transitions); nothing cycles at random, reduced motion is static. **Body types** (owner: "a per
  position randomizer with chances on how big they are … small chances that we have a tall RB"):
  `src/config/bodyTypes.ts` rolls height (short/normal/tall) and build (lean/normal/broad) once per `POS:Name` from
  per-position odds (OL/DL tall and broad, RB short and stocky, WR tall and lean, DB lean, ~5–8% outliers), at most
  2 rows and 1 column a side (subtle on purpose); a sprites.json look that sets `height`/`build` (Sherman Brandson) is
  never reshaped: he is drawn exactly as the game has him (owner: "sherm looks nothing like his avatar now … just
  scale him a bit as before"), and his banner `statureScale` is his only size-up. `processSprite` in `gameKitPaint.ts` applies it pixel for pixel to every save
  source (club kits, painted neutrals, stand-ins): whole rows repeated or dropped in the thigh, chest and sock bands,
  one column a side mirrored about the centre line (head untouched, feet row and centre line fixed, so anchors hold),
  cached per file × club × body. **Where:** every `ProPlayerBanner` by default (its `figure`; hero and card sizes stand him in the centre on a club-colour pedestal with the giant number behind, name panel left, the hero's career numbers right (`stats`, `bannerStats()`), switched on by CSS `:has(.game-sprite)` so the public build keeps the classic banner; null for real NFL legends
  outside the games), the player card's own stage (a turf strip in its own column under the Deep Dive and close
  buttons), the Deep Dive hero, the team page roster as a formation (`teams/RosterField.tsx`, Field / List toggle),
  the Season Story lead's champions' team photo (`news/TeamPhoto.tsx`: that season's ring holders with the club, the
  lead story's first-named winner front and centre; the data keeps no per-season Super Bowl MVP), Hall of Fame busts
  and Legends' Row, Record Book chips (stiff arm where the league broke the club record), news article scenes
  (`news/ArticleArt.tsx`, step 6), header search, the Arcade Spotlight, Higher or Lower, Imposter,
  the roster games (`rosterKit.tsx`) and game banners (real NFL legends there too). Never on Collection card faces, with
  one exception (owner, 2026-11-13: "perfect for the topps"): the 70s Topps variant prints the player's portrait from his
  game sprite, head and shoulders in the card's two inks (club deep and cream) with a halftone sheen, in the kit the pull
  rolled (`VintageArt.tsx`, `art/useToppsPortrait.ts`, `src/utils/toppsPortrait.ts`), so the card stays timeless; the
  public build keeps the helmet silhouette.
  **Coach sprites** (`scripts/private_nfl_sprites.py` `coach_sprites`, index.json `coaches`; refresh only them with
  `--coaches`): the head coach (`settings.myface_uid`, Dorren Skura 901081) and every coordinator in `coaches.pool` (the
  club's OC and DC, teamid = his club, and those on the market, teamid -1) are 64 × 64 standing figures in a club polo
  (`<uid>_<club>.png`) plus a white neutral (`<uid>_900.png`), with their own faces, glasses and beards. The game's polo
  is the neutral multiplied by one club colour on his outfit pixels, so the index keeps per club the `polo` colour and per
  coach the outfit `mask`, and a club he has no file for is painted exactly as the game would (`coachSpriteFor` in
  `gameSprites.ts`, `paintPolo` in `gameKitPaint.ts`). `src/components/CoachSprite.tsx` (`who` 'head' or a coordinator's
  name, `team`, figure / bust, s / m / l: GameSprite's size system and gate; `team={null}` = the white neutral, club-
  neutral) draws them; `frontoffice/CoachStand.tsx` stands one on the banners' plinth. Skura's files cover the Bills,
  Dolphins, Broncos (never coached), Ravens, Titans, Giants, Eagles, Commanders, Vikings and Buccaneers; the Chargers,
  Seahawks, Jets and Falcons are painted. **Where:** the Front Office coach header (on a plinth in the current club's
  polo), the Club office coordinators and the counters' bust, every Franchise history stint (his polo for that club),
  the Timeline era cards and era detail (the era's club, and each franchise chip), the Season scoreboard header, and the
  Season Story team photo (on the sideline when the champions were his club that season; not on a phone). Never on
  Collection cards.
  `vite.config.ts` defines `__PRIVATE_SPRITES__` whenever the folder is in the checkout (the Pages build included) and
  drops any copy from a build without it, which then shows the classic art. After regenerating the sprites on the
  Mac, commit the folder with the update (`git add public/private-sprites`). The raw save (`data/saves/`) stays
  private and git-ignored.
- **Card market**: `scripts/market_snapshot.ts` appends a snapshot to `data/y80/market_history.json` (built into
  `public/data/market.json`) whenever any player's OVR, skill or Career Legacy changed. **Both files store changes
  only** (format 2, `src/utils/marketHistory.ts`): the first, the latest and every 10th snapshot are full keyframes
  (`players`), the rest a `delta` on the snapshot before (`set` changed fields, `unset` dropped fields, `removed`
  players, `at` / `order` for the player order). Never read them as plain JSON: TS goes through `expandMarket()`
  (`useMarket`, `market_snapshot.ts`, `audit.ts`), Python through `scripts/market_history.py` `load()` (build_league_data,
  build_league_content, build_widget_data, story_check, update); both give back exactly the full snapshots, and
  `compactMarket()` refuses to write a form that doesn't expand back. Snapshot ids (story citations) are unchanged.
  The audit errors when either file isn't in that format, the latest isn't full, or market.json isn't the history
  minus `s`. The value formula lives in
  `src/utils/cardMarket.ts`. A card's price is value × finish × variant × its kit × its Prizm parallel: an alternate
  `ALT_VALUE_BONUS` ×1.2, an era kit `ERA_VALUE_BONUS` ×1.4 (the kit it wears; the portfolio uses the best kit owned per
  variant); a parallel `PARALLEL_MULTIPLIER` Red ×1.3, Blue ×1.6, Green ×2, Gold ×3.5, Black ×8, serial 1 of a numbered
  run `SERIAL_ONE_BONUS` ×1.15 more (the portfolio uses the best parallel owned at that finish). Never
  hand-edit either file; rebuild and commit both.

## NFL edition deployment (public site)

The NFL edition (branch `nfl-demo`) is public at https://sakisaki-dev.github.io/RetroVault-NFL/, from its own repo
github.com/sakisaki-dev/RetroVault-NFL (owner approved, 2026-11-24: "deployed like Retro Vault"). Its `main` is
`nfl-demo`; every push there runs `.github/workflows/deploy-nfl-pages.yml` (npm ci, `npm run build` with
`VITE_EDITION=nfl BASE_PATH=/RetroVault-NFL/ VITE_STATIC_HOST=1`, Pages source "GitHub Actions").

- **Update the public site only by an explicit push:** from /Users/saketh/RetroVault (or the RetroVault-nfl worktree),
  `git push nfl nfl-demo:main` (remote `nfl` = github.com/sakisaki-dev/RetroVault-NFL; `http.postBuffer` is raised
  for the large public/ tree). Nothing pushes it automatically.
- **Never push `nfl-demo` to the Retro Bowl repo** (`origin`, github.com/sakisaki-dev/RetroVault), and never merge
  it into `retrovault-v2`/`main` there.
- Each workflow is guarded to its own repo (`if: github.repository == ...`): `deploy-pages.yml` runs only in
  sakisaki-dev/RetroVault, `deploy-nfl-pages.yml` only in sakisaki-dev/RetroVault-NFL (concurrency group `nfl-pages`).
- **ESPN full articles:** Pages has no `/espn-content` proxy and ESPN's content API refuses cross-origin reads, so the
  static build (`VITE_STATIC_HOST=1`, `FULL_ARTICLES` in `src/utils/espnArticle.ts`) shows the feed's summary and a
  "Read on ESPN" link without fetching; dev and `vite preview` keep the full reader (fetches time out after 8 s).
- Before a push, scan new commits for anything private (tokens, emails, phone numbers, addresses); raw saves
  (`data/saves/`) and upload images stay git-ignored. The daily widget job commits only to the `widget-data` branch,
  so it never conflicts with this push (see the NFL widget section). The widget's tap (`SITE` in `public/widgets/rv-nfl-widget.js`)
  opens the public site.
- **Finished games update on their own** (owner, 2026-11-29: "finished NFL games updating on their own" → "yes!"):
  `.github/workflows/nfl-games-refresh.yml` runs the whole `npm run nfl:rebuild` on GitHub (daily 11:30 UTC, again 17:30
  UTC Mon/Tue/Fri; or by hand from the Actions tab) with `RV_KEEP_MARKET=1` (prepare.py keeps the market history, so
  in-season snapshots carry on). It never commits: what changed is packed (`scripts/nfl/refresh_pack.py`) into
  `refresh.tar.gz` on the release `nfl-data-refresh` (replaced each run), and the deploy lays it over public/data before
  the build (`scripts/nfl/refresh_apply.py --mode deploy`) only while main's `data/`, `public/data/` and `scripts/` are
  still those of the commit it was built from; otherwise main's own data is served until the next run rebuilds on top.
  Each run starts from the previous pack, and a run that changes nothing uploads nothing and starts no deploy.
  **Before a hand rebuild on the Mac, run `npm run nfl:take-refresh`** (lays the latest pack on, so its market snapshots
  are kept), then `RV_KEEP_MARKET=1 npm run nfl:rebuild`. The rebuild needs numpy, scipy and Pillow; the pre-1999 league
  totals are committed (`data/nfl/league_totals.json`, from scripts/nfl/league_totals.py), the rest comes from nflverse.

## NFL widget (the iPhone widget for the NFL edition)

A Scriptable widget that follows one club (the Vikings; `RV_NFL_CLUB=MIN`, an nflverse abbreviation) through the season.
Owner-approved mockup: every section of `nfl_widget_final.html` (game in progress, score bug, score ticker, Sunday slate,
between games, lock screen). It never touches the Retro Bowl widget (`retro-vault-widget.js`).

- **Data** (`scripts/nfl/widget_data.py`, run by `npm run nfl:rebuild` after `playoff_odds.py`): `public/data/nfl/widget.json`
  (club, record, division place, power rank; the schedule with UTC kickoffs and ESPN event ids; the next game with its win
  chance from `playoff_odds.json`'s model; playoff odds, the clinch tag and scenarios, the previous playoff chance for the
  final's "odds change"; the MVP race by SZN; the club's best player; injuries; the week's slate; players the widget may
  draw with their ESPN athlete ids), `public/data/nfl/widget-sprites/` (the site's own game sprites through
  `scripts/widget_sprites.py`, nearest-neighbour **6x**, one anchor: figure, mirrored `left`, `cheer`, white `sil`) and
  `public/data/nfl/widget-art/` (the game's football, timeout clocks, first-down ref, scoreboard frame, stands/crowd painted to
  each club, turf). Rules only, no network. The audit checks it is current and every named file exists.
- **Script** (`public/widgets/rv-nfl-widget.js`, one script for large, medium, small and the lock screen's inline, circular,
  rectangular). Each run it picks the mode: club game live, else a primetime game live, else Sunday with games on (slate,
  or ticker on medium and small), else within 12 h after the club's game (the final with its stars and the odds change),
  else the day before (preview), else weekdays (club card / playoff race / MVP race, by day), else the offseason. Live
  views read ESPN's public `scoreboard` and `summary?event=ID` (score, clock, down and distance, drive, leaders, team
  stats, win probability); live styles alternate every 15 minutes (widget Parameter `bug` or `classic` pins one). All drawn
  into one DrawContext image (rim, club colours, crowd and turf, sprites, pixel text), so it looks the same on every size.
  Data and ESPN responses are cached: offline still draws.
- **Large rotation** (owner, 2026-12-12: "perf put them live"; mockup: twelve screens): outside live games the large
  widget shows one screen per refresh, index = floor((now - anchor) / 15 min) mod the screens that have data (anchor = the
  final window's start, so Last game comes first there, or the preview window's, so Next game comes first; else 0):
  next game, last game (ESPN `summary` box score: quarters, three game balls), team leaders (`leaders`, NFL rank at the
  position), division (`division` + `teams`: record, streak, point differential), playoff seeds (`odds.seeds`), injury
  report, MVP race, sack race (`sackRace`), road ahead, game of the week + slate (`slate`), milestone watch
  (`milestones`). In the between, preview, final and offseason modes, and on a Sunday before kickoff when the club isn't
  playing; refresh at the next 15-minute step. A screen with no data is skipped (an older widget.json without the new
  fields still draws). Parameter `screen:<name>` pins one (`screen:classic` = the earlier single view). Live, the
  scoreboard view (`liveLargeBoard`) alternates with classic every 15 min (`board` / `classic` / `bug` pin one). Both
  builders (`scripts/nfl/widget_data.py`, `widget/scripts/widget_data.py`) write the new fields with the same `boards()`
  rules. Text sits only on its own surface (header bar, plate, scoreboard cell, step, ticket), 8 pt from every edge.
- **News** (Parameter `news`, large only; owner approved the four "NFL Wire" screens): ESPN's public `news?limit=25`
  (cached 10 min), breaking (HeadlineNews) newest first, then stories; the video board, the wire list, the front page
  (Georgia-Bold for the paper) and the players in the story (only when it names players with sprites in widget.json,
  matched by ESPN athlete id). One screen per 15 minutes, the tap opens the article; headlines shrink to fit, never cut.
  Not in the club rotation.
- **Layout check**: `node scripts/nfl/widget_harness.mjs <out>` writes `<id>.boxes.json` for the `rot-*` and `news-*`
  views; `RV_PLAYWRIGHT=<folder with playwright-core> node scripts/nfl/widget_layout.mjs <out> [pngDir]` measures them in
  WebKit (text inside a surface with padding, never over a sprite, 8 pt from the edges) and writes PNGs + contact.png.
- **Refresh** (`refreshAfterDate`): +5 min while the club plays, +10 min while other games are live, otherwise at the next
  kickoff or 7 am, +60 min in the final window. iOS may run it later (Low Power Mode); 5 minutes is the best a widget gets.
- **Hosting and the daily refresh** (owner, 2026-11-25: fold the widget into the site's repo so one public repo holds everything; earlier "nothing to run on the
  mac, put it on github pages"): the widget lives IN this repo, github.com/sakisaki-dev/RetroVault-NFL. The old
  `github.com/sakisaki-dev/rv-nfl-widget` is archived (read-only, still served; its `rv-nfl-widget.js` is a one-file
  forwarder that loads the code from here, so phones installed before the move keep updating with no action).
  - **Where things are:** `widget/` (outside the Vite build; `widget/scripts/` the daily build, standard library only,
    `widget/inputs/` players with gsis / pfr ids, ESPN ids, art paths, `widget/README.md` the full widget README with
    its screenshots in `widget/docs/`); the widget code `public/widgets/rv-nfl-widget.js` and installer
    `public/widgets/rv-nfl-install.js`; the sprites and art are the site's own `public/data/nfl/widget-sprites/` and
    `widget-art/` (one copy, no duplicate under `widget/`: they are already tracked, served by Pages and read as raw files).
  - **The daily job** `.github/workflows/nfl-widget-daily.yml` (cron `7 14 * * *`: 6:07 am Pacific in winter, 7:07 in
    summer, plus `gh workflow run nfl-widget-daily.yml -R sakisaki-dev/RetroVault-NFL`; guarded to that repo) sparse-checks-out `widget/` and
    the sprite and art folders from `main`, downloads the season's nflverse files, runs `widget/scripts/` and commits
    `widget.json` to the **`widget-data` branch** (one file; an empty-diff day commits nothing), then starts the Pages
    deploy with `gh workflow run deploy-nfl-pages.yml` (a `GITHUB_TOKEN` push starts no workflow by itself, but
    `workflow_dispatch` is allowed). It never draws sprites and never touches `main`.
  - **Why a branch (no conflicts):** `main` is updated only by the owner's `git push nfl nfl-demo:main`; a bot committing
    to `main` every morning would make that push non-fast-forward. `widget-data` is a separate ref only the bot writes;
    `deploy-nfl-pages.yml` copies its `widget.json` into `dist/widget/widget.json` (plus the widget code and installer into
    `dist/widget/`) after the site build, so every deploy, from a push or from the bot, ships the newest data. Never commit
    `widget/widget.json` (git-ignored locally) and never push to `widget-data` by hand.
  - **URLs the widget reads** (raw, then Pages, then the phone's cache; no token): `widget.json` from
    `https://raw.githubusercontent.com/sakisaki-dev/RetroVault-NFL/widget-data/widget.json`, then
    `https://sakisaki-dev.github.io/RetroVault-NFL/widget/widget.json`; sprites and art (named `data/nfl/...` in
    widget.json) from `https://raw.githubusercontent.com/sakisaki-dev/RetroVault-NFL/main/public/data/nfl/...`, then
    `https://sakisaki-dev.github.io/RetroVault-NFL/data/nfl/...`. The installer fetches the code from
    `.../main/public/widgets/rv-nfl-widget.js`, then Pages `/widgets/rv-nfl-widget.js`. `LAN_BASE` (top of the script)
    overrides all with the local preview (`http://<Mac IP>:4174/`).
- **Manual refresh** (new players' sprites; occasional, never daily): after `npm run nfl:rebuild`,
  `bash scripts/nfl/widget_publish.sh [--push]`. It reruns `widget_data.py` with `RV_NFL_SPARE=1` (also draws spare
  sprites: every club's six best skill players and both depth-chart QBs, the MVP race's ten, every Vikings player with a
  game, so the daily build finds a sprite when the week's picks move on), writes `widget/inputs/`
  (`scripts/nfl/widget_inputs.py`), commits those and the sprite and art folders on the current branch, and with `--push`
  pushes to the NFL repo's `main` and starts the daily workflow. A widget code change is an ordinary commit of
  `public/widgets/rv-nfl-widget.js`; the next push to `main` publishes it (phones fetch it on their next run).
- **Install**: Scriptable > new script, paste `public/widgets/rv-nfl-install.js` (it loads the widget code from the public
  repo, cached for offline), add a Scriptable widget. No key.
- **Harness**: `node scripts/nfl/widget_harness.mjs [outDir] [filter]` (`RV_NFL_WIDGET_DATA=<dir>` to run it on another data folder with
  the same layout, e.g. one holding the bot's `widget.json`; `raw-down-large` checks the Pages fallback) stubs Scriptable and renders every mode x size
  (HTML + tree dumps, `contact.html` has all) from `scripts/nfl/widget_fixtures/` (a recorded ESPN scoreboard and summary,
  `fetch_fixtures.py` re-records them; the finished game is turned live for the live views). Pinned to Pacific time.

## NFL edition icons and launch screens

Owner picked "Kickoff, night game" for Retro Vault: NFL Edition. `python3 scripts/nfl/build_nfl_icons.py` (`--icons` /
`--splash` for one half; deterministic, whole art pixels, nearest neighbour, reusing `scripts/build_app_icons.py`'s helpers)
writes `public/nfl-icons/`: apple-touch-icon, icon-192/512, icon-maskable-192/512, favicon-32, favicon.ico, a manifest
("Retro Vault NFL" / "RV NFL", `start_url` `../` because it lives in the folder) and `splash/launch-<w>x<h>.png` for every
size in `build_app_icons.SPLASH` (night stadium with floodlight towers and beams, stands, the red/white/blue NFL EDITION
ribbon, the varsity RETRO VAULT wordmark, a navy end zone with stars; ball and wordmark below `safe_rows`). It is a one-off,
not part of `npm run nfl:rebuild`: run it only when the art changes. `public/`'s Kickoff icons are the Retro Bowl edition's and
stay untouched. `vite.config.ts`'s `nfl-icons` plugin (VITE_EDITION=nfl) rewrites `index.html`'s icon, manifest and
`apple-touch-startup-image` links to the folder with `?v=nightgame` (bump it when the art changes; also in the script's
`VERSION` and `BrandGlyph`); the Retro Bowl build drops `nfl-icons/` from its output. `BrandGlyph` shows the night-game
`icon-192.png` when `IS_NFL`.

## Quick search

The header search (`QuickPlayerSearch.tsx`: the ⌘K dialog on desktop, `search/PlayerSearchSheet.tsx` on a phone)
finds players and, since 2026-11-17 (owner: "allow me to search teams in the quick search"), clubs: `utils/teamSearch.ts`
`searchTeams` (every typed word starts a word of the club's name, city, full name or abbreviation; at most 4) leads the
results as a Teams group, and a pick calls `openTeamPage(name)`: the `#stats/teams?p=<club>` route plus
`OPEN_TEAM_EVENT`, which the Teams page answers with that club's sheet even when the hash is already there.

## Home Screen app and share pictures

Owner (2026-11-15): "a proper icon, a splash screen and stopping the 7-day wipe … and give me the option to share
pictures".

- **Install:** in Safari on the iPhone, Share → Add to Home Screen. It opens standalone (no Safari bars) with the
  launch screen, and Home Screen web apps are exempt from Safari's 7-day wipe of script-writable storage (the card
  collection, coins and settings live in localStorage).
- **Art:** `python3 scripts/build_app_icons.py` draws everything on whole art pixels blown up by whole steps (nearest
  neighbour), deterministic. **Icon** ("Kickoff"; owner: "i like the old icon we had it was simple pixelated and fun",
  then "its a fun football website it doesn't need to be ornate it needs to be colorful memorable and representative"):
  commit 21fcb29's chunky brown pixel football, kept cell for cell (`ICON_GRID`, `ball_mark`), in front of a stadium in
  bands on a 24-cell design (`icon_design`): a golden-hour sky with the sun on the horizon, navy stands dotted with gold,
  the red wall, a chalk sideline and the grass; every size at a whole number of pixels a cell with the bleed cropped,
  the maskable ones on 32 cells (the ball inside the 80% circle), favicon-32 the 32-cell design at one pixel a cell.
  **Launch screens** (owner: "something super similar to the retrobowl splash screen", then "#3 for the sunset is
  great"): a game title screen after the game's own, no small labels. A sunset sky (violet to pink to gold) with pixel
  clouds and a big sun over the bowl; banded stands (pink, orange-gold, blue) dotted with crowd, gold decks with club
  banners hanging from them; the football on a pink plinth; confetti and streamers; a varsity **RETRO** arched over
  **VAULT** in our own rounded block caps (`ROUND`, `varsity_wordmark`), RETRO blue and VAULT gold with an inner and an
  outer line and a shadow (`CONCEPTS`: `gradient` the default, `sky`, `royal`; `--concept`); a painted end zone in the
  foreground (plum with diagonal hatching, the goal line, orange pylons; no words); and nearest the camera Skura seen
  from behind in his current club's cap (`from_behind_cap`), cut at the chest. **The line-up is "my guys"** (owner: "make
  the players on the screen the best in their position that i've played with"; `my_guys`): every league player with a
  career stint (`stints.json`) on a club in a season Skura coached it (`coach.json` seasons, `currentStint` through the
  season in progress), ranked by the site's Career Legacy; the best at each position (QB RB WR TE OL LB DB DL), then the
  next best to 11, the best in the middle of the front row, five in front and six in the gaps behind, long sunset
  shadows toward the camera. Each wears his banner club's kit (`signatureTeams`, where he is best known) when he played for Skura
  there, else the club he played for under Skura with the most seasons (then the latest), stints the record confirms
  first: a stint counts as confirmed unless his `stints.json` record is `ambiguous` (the solver's guess) and no owner fact
  or roster names that club (`known_clubs`); a player who qualifies only through such a guess is flagged in the
  printout (owner: "why is levante hopkins in a vikings jersey?": the Titans, his confirmed club). Drawn through the site's sprite rules (`widget_sprites.site_rules` / `figure`), in the game's own poses only
  (`ROLE_POSES`: QB spinning the ball, RB ball at his side, WR arm raised, TE ball at his side, everyone else standing;
  never edited pixels), mirrored to face in. His number is the one on his player card: `scripts/splash_jerseys.ts`
  loads the league as the site does and runs `withHomeClubs` + `buildJerseyIndexWithAlso`; it is drawn the way the
  game's title screen draws numbers (`NUM_GLYPHS`: one-pixel strokes, 3 × 6, mid-chest, the kit's number colour, the
  top row shaded; only over the jersey, so a ball or arm stays in front). `--splash` prints every pick with the clubs
  and seasons that qualified him. `--preview <dir>` writes each concept at 1179 × 2556 and 750 × 1334 outside `public/`.
  About 300 art pixels across (`int(w / 300 + 0.5)` device pixels each); the wordmark and the sun stay clear of the status
  bar and home indicator (`safe_rows`). It reads the stints, the coach's seasons and the league, so `npm run rebuild` runs `build_app_icons.py
  --splash` after the widget feed and the launch screens follow the data (commit them with the update). It writes
  `public/apple-touch-icon.png`, `icon-192/512.png`, `icon-maskable-192/512.png`, the favicons and the portrait launch
  screens `public/splash/launch-<w>x<h>.png` for the current iPhone sizes (`SPLASH`); `--icons` / `--splash` build one
  half, `--links` prints the `apple-touch-startup-image` tags that sit in `index.html`. A new iPhone size: add it to
  `SPLASH`, rerun, paste the links. iOS caches the icon and the launch screen at Add to Home Screen; re-adding the app
  picks up new ones. The site header's mark (`BrandGlyph`) is `icon-192.png` itself, so header, tab and Home Screen match;
  the icon links carry `?v=kickoff` (bump it when the icon changes) so browsers drop a cached icon.
- **Manifest** (`public/manifest.webmanifest`): a static file, so `start_url`, `scope` and `id` are `./`, which resolve
  against the manifest's own URL (`/RetroVault/` on Pages, `/` locally); never an absolute path.
- **Standalone layout:** the status bar is `black-translucent`, so the page runs under it: `[data-site-header]` pads by
  `env(safe-area-inset-top)` (and the side insets), a fixed `body::before` strip holds the status bar area while the
  header is tucked away, and stuck `.chrome-follow` bars stop under it. The dock, sheets and dialogs already pad by the
  bottom inset. In a Safari tab the insets are 0.
- **Storage:** `src/utils/homeScreen.ts` asks for `navigator.storage.persist()` once per load where no prompt shows
  (the Home Screen app, Safari, Chromium; Firefox only from a tap), and `StorageTag` beside the Collection's coin and
  shard counters shows "Saved on this device" when it is granted (or in the Home Screen app), "Add to Home Screen" in
  an iPhone tab. `AddToHomeScreen` (mounted in `src/pages/Index.tsx`) is the gentle guide card for iPhone tabs, at most
  once a week (`rv:a2hs:shown` in localStorage), dismissible, reopened by the tag.
- **Never tell the owner to delete and re-add the Home Screen app** without a backup first: iOS deletes a web app's
  storage with it, and on 2026-11-16 re-adding it for a new icon wiped the binder (recovered from the iPhone backup of
  2026-11-14: `Library/WebClips/<id>.webclip/Storage/.../LocalStorage/localstorage.sqlite3` in HomeDomain, values UTF-16).
  The Collection header's **Backup** (`src/components/collection/BackupButton.tsx`; `collectionBackupText`, `readBackup`,
  `restoreCollection` in `src/utils/collection.ts`) saves the binder as a file (share sheet / download) and restores one
  after a confirm showing both sides.
- **No service worker:** the site redeploys on every push and a cache-first worker would hide updates. If one is ever
  added: network-first for HTML and `data/`, cache only Vite's hashed `assets/`.
- **Share pictures** (`src/components/share/`, `src/utils/shareImage.ts`): `ShareImageButton` renders a poster (inside
  `SharePosterFrame`: night navy, scanlines, the "RETRO VAULT · Y94" pixel footer with the app icon) in an invisible
  stage, draws it with html-to-image (pinned 1.11.13, loaded on demand) to a 1080-wide PNG and opens the share sheet
  (`navigator.share` with the file; a download where files can't be shared). Posters: the collectible card as shown
  (CardDetail: art, finish, kit, parallel), the player card (`PlayerSharePoster`: banner with sprite, OVR, key numbers,
  rings, awards), the Season Rewind card on screen (9:16, 1080 × 1920) and the Deep Dive career timeline graph
  (`CareerHero`'s `TimelinePoster`). iOS opens the sheet only inside the tap, so the picture is made ahead (after the
  button has been on screen a moment, in an idle slot); a tap before it is ready makes it and, if iOS refuses, the
  button turns gold, "Tap to share". Before drawing, `capturePoster` finishes every animation, inlines every image as a
  data URL (ESPN logos through CORS, a club-colour plate with the abbreviation if that fails), writes SVG text fonts
  inline (html-to-image only copies styles onto HTML elements) and embeds the Latin subsets of the Google Fonts the
  poster uses (cached per set of families). Never pass html-to-image's `preferredFontFormat`: in WebKit it dropped
  `src` from some rules, and the pixel font fell back.

## Screensaver (desktop)

Owner (2026-11-17): "a screensaver option for the desktop site so that I can leave my computer and it'll rifle through
beautiful artwork, players, banners etc with animations … something I can leave on". On a desktop the header's Season lamp
is the screensaver's button (owner: "make the slideshow button the Y86 or whatever button"; a small screen icon in the
lamp, `ScreensaverButton.tsx`; phones and tablets keep the plain lamp) and opens a popover: Start now, and Start by itself
after Never / 2 / 5 / 10 / 15 min (default 5; `rv:saver:idle` in localStorage, `src/utils/screensaver.ts`).
`ScreensaverHost` (pages/Index.tsx) watches for idle time while the tab is visible on a big screen with no touch pointer (`saverSupported`: 900px+ and not `pointer: coarse`, so a desktop or a TV browser; owner: "trying to use the screensaver on my tv with the amazon silk browser"); Start now works on any screen, and the Season lamp is the menu's button from 640px, and
lazy-loads `src/components/screensaver/Screensaver.tsx` (`screensaver.css`): a full-screen show, one scene every 14 s
with a crossfade, dealt in turn from shuffled decks (presentation only): **spotlight** (a top-80 Career Legacy player's
hero banner in a night stadium painted to his club, his rank), **card** (one of the best 40 owned cards turning under a
spotlight, his jersey number huge behind it as a faint outline in his club's colour: owner, concept A, "A is perf"), **line-up** (a club's five best by banner club on its turf, the best celebrating in the middle), **Hall of
Famer** (on a gold pedestal under a light, with his class), **rafters** (a club with two or more retired numbers;
the how-to note hidden, the banners swinging ±3°, the club's colour and logo behind), **duel** (a position's two
greatest by Career Legacy squared up on a split in their club colours, VS), **champions** (a Super Bowl from
content.json: the winner's logo in gold rays, the score, confetti in its colours), **the paper** (The Retro Vault Times:
a season's Story lead, four headlines and its hot takes with heat flames), **record** (a league career or season mark
from records.json on a dot-matrix board, the holder stiff-arming the field). Stadium scenes are the club's own ground
from the save's stadium figures (`lookFor`): a covered stadium is a dome (a steel roof with lights), one with snowfall
50+ is sometimes a snow game, the rest day, dusk or night (each scene's roll); every stadium carries the club's name
across the sky, pennants on the stand front and its logo at midfield; a Hall of Famer gets his club's drapes, swinging.
**Minimal** (NFL edition; owner, 2026-12-27: "push this as a minimal toggle", after liking the card showcase's
"minimalistic look" and asking for "more team theming and gradients … the numbers being in team colors with the logo in
the background darkly with the patterned background we saw for the card reveal"): a checkbox in the menu's Timing tab
(`rv:saver:min`, `useSaverMinimal`). Only the scenes with a quiet version play (`MINIMAL_KINDS`), each drawn by
`scenes/MinimalScenes.tsx` (`minimalScenes.css`): black, the club's colours as a glow, its logo dark behind, the
pack-reveal pixel pattern, a huge number in club colours, a pixel sprite and one caption, sized in cqw; split scenes
(duel, game of the week, then and now) give each half its own club. The card scene plays as it is. Owner, same
day: "only minimal screens can be shown … the game screens for current games also need to be updated", so every NFL
deck scene has a quiet version (rows, market, did you know, chase, gauntlet, take, standings, ring of honor, rivalry
night, two-minute drill, the long one, weather game, hometown, the Spotify PA) and the live games get theirs
(`scenes/MinimalLive.tsx`: Game Day as two club halves with the live score, quarter, clock and down; the Red Zone wall
as a newspaper grid; `LiveShow minimal`). A scene with no quiet version never plays in Minimal. Owner: "too static … no shine or like effects like the card turn", then "push" after the before/after
clips: every minimal screen moves (`HalfFx`, `Sheen`): numbers turn like the card with a shine across them, figures
sway, logos turn like a coin, a swaying spotlight and rising motes in the club's colours per half, a foil glint on
names, a sheen across the screen and a slow camera push; reduced motion holds them still. Smooth everywhere (owner: "numbers snap in the beginning and then start to move … this should always be smooth
across all assets", "the number shine is kinda choppy"): a delayed animation holds its first frame (`both`), a scene
fading out keeps `sv-slide--in` next to `sv-slide--out` so its motion runs on through the crossfade, and the number's
shine is `Glint`, a window and a copy of the number sliding opposite ways by transform (no per-frame repaint). **Weather corner** (owner: "add in a bit of weather, time and location"): top right, the time, the date and, once
"Use my location" in the menu is pressed (the browser asks once; rounded to 2 decimals, kept on the device as
`rv:saver:place`, the town from BigDataCloud's reverse geocode), the current weather from Open-Meteo (no key, cached 10
min as `rv:saver:wx`; the menu's Weather tab shows the last reading, °F for a US locale), and the real rain, snow, fog or storm laid lightly over every scene. Rain is CSS streaks moved by transform (`Rain`; owner:
"keep the rain that we had previously … the rain is making everything super slow": no canvas, no splashes). Snow is
particles with physics on one canvas (`WeatherCanvas`; owner: "make it more realistic … look online for snow effects and physics", "do the same particle
physics for rain … let it bounce off of the cards, trophies"): each drop or flake has a depth (near: bigger, faster,
brighter), real fall speeds set the scale (snow 0.5–2 m/s, rain 5–9 m/s), wind leans the rain and pushes the snow in
gusts with a flutter. Rain bursts into droplets that bounce off the top of each scene's surfaces and the turf and never
collects. Snow lands and builds up: a height profile along each surface and the ground grows from the flakes that land
plus fine snowfall, uneven by each surface's own grain, rounded at the ends, slumping into mounds, shaded white over a
cool blue shadow with a few glinting crystals; when a surface fades out or the scene changes its snow breaks into clumps
that fall, and the drift sinks away. The surfaces (`SNOW_SURFACES`) meet the weather at their real contact line
(`contactLedge`; owner: "the transparent border for their assets isn't the actual point at which they contact"): a pixel
cup at its rim, a trophy shelf at its wooden board, a card or banner at its top edge. The wind counts too (owner: "if it's windy they sway more"): Open-Meteo's wind and gusts become `--sv-wind` 0–1
(`windForce`, calm under 8 km/h), so the Hall of Fame drapes and the rafters swing wider and faster in an uneven, gusty
rhythm, the stand-front pennants flutter (open-air grounds only), the rain (single drops moved by transform) leans with
it, and the corner names it from Breezy (20 km/h) up to Gale.
Twenty scene kinds (owner: "get us to 20 total scenes"; 24 since the four below; 32 in the NFL edition with the eight real-data scenes), dealt in turn: spotlight, card, duel, did you know (a
widget.json fact on a broadcast lower third), line-up, champions, **the coach** (Skura's game sprite in the current
club's polo, his titles from widget.json, seasons and every club's logo), Hall of Famer, **hot take** (a widget.json
take as a pull quote with heat flames and its players), record, **rising stars** (widget.json ceilings), the paper,
**record chase** (widget.json chases, the bar filling), rivalry file (content.json `rivalryFiles`, lasting ones),
**market** (widget.json movers on an LED stock board with a ticker), **Hall of Fame class** (on gold steps),
**dynasty** (a content.json era: years, Super Bowls, the first line of its notes, the coach and its key players),
**the Gauntlet** (holders with five rings lighting up, the closest active player), **final season** (widget.json
retirements, at dusk), rafters. Every kind rotates (owner: "all of them yes"): the coach is his career or one club he coached (its seasons as spans,
regular-season record and titles there, in its polo and stadium); rising stars and final season show a different five
each run; the market has biggest risers, biggest fallers and most valuable cards from the last two market.json
snapshots (base value 50+); the Gauntlet is computed from every player's awards (full set: ring, MVP, OPOY/DPOY,
Rookie of the Year, Super Bowl MVP) plus "One short" groups of five with the missing award. About 470 distinct
screens. The playlist is dealt once its data is in (widget.json, content, the Hall of Fame,
records, the card pool; 4 s at most), so it never reshuffles mid-show. Confetti and snowflakes are single elements with their own place, size, speed and drift (`Particles`). Slow camera push, sweeping floodlights, gold dust, text that rises in line by line; the clock
and wordmark drift and the whole show dims by a fifth over half an hour, so it can be left on. **Four more scenes** (owner, 2026-11-18: "4, 5, 6, 8"), 24 kinds in all: **stadium tour** (every club's own ground
from the save's stadium figures under one of three slow aerial camera moves, its weather odds from `stadiumWeather`,
rain falling on a wet ground's rolls), **Season Rewind** (a season's Rewind cards three at a time in a phone frame,
`RewindCardView` from the Rewind files, every card of every season in turn), **the trophy room** (each club Skura won
with: a shelf of pixel cups (`PixelCup`, `src/components/frontoffice/PixelCup.tsx`: the cabinet cup redrawn on an 18 × 28 grid in its exact colours, owner's concept A; the Front Office trophy cabinet draws the same cup), a club-colour band and a sparkle blinking on each rim, each engraved with the season, `coach.json` finishes) and **card stunt** (the home
end of each club he coached: one canvas of seats whose cards turn column by column to print the club's banner, owner:
"imagine these cards are printed off the official banner": its colour, trim stripes, the real logo on a white roundel
and its name in block type, drawn once and sampled to one colour a card (`bannerColors`), then a wave rolls across;
reduced motion draws the finished stunt). **Eight real-data scenes** (NFL edition; `scenes/EightScenes.tsx`, `eightScenes.css`, picks in `scenes/eightData.ts`; nothing invented, a scene whose data is missing just drops out of the deal). `useSaverExtras` loads only when the saver runs: `saver_picks.json` (`scripts/nfl/saver_picks.py`, in `nfl:rebuild` after game_detail: the 12 coldest outdoor games, each season's longest made field goal, one-score playoff/overtime finishes), the one to four game seasons those picks sit in, three draft boards and three school files (6 s cap). **Draft night**: a first-round pick of a random 2002-2022 board walks to a podium under the club's seal, card with pick, school (`CollegeMark`) and career since (career OVR, Pro Bowls, All-Pro, games). **Two-minute drill**: the game files have no plays or quarter scores, so it is a playoff or overtime game decided by 3 or less: the clock runs 2:00 to 0:00 on the board, the real final and both QBs' real lines; it claims no drive. **The long one**: the latest season's longest made field goal (`fg_long` in the game rows) or another season's from the all-time top 14, flying end over end past the dot-matrix distance board. **Locker room**: a club's top five by Career Legacy in stalls with jerseys in club colours and the real number lit (`useJerseyNumbers`; no number, none shown). **Milestone watch**: an active player's next round career mark (yards 1,000/5,000 steps, counts 10/50/100/500) within 34 games at his career per-game pace; a stat the player row lacks is skipped. **Old vs new**: a retired and an active player of one position, each in his era's kit (`GameSprite season` = the middle of his career span from career_seasons.json), career lines split. **Weather game**: one of the coldest games with the real temperature, wind, score and a box-score ticker; the files carry no precipitation, so a sub-freezing game gets the saver's snow look (own `fx`/wind override while it is shown). **Hometown**: a school with 12+ league players, its five best by career OVR in club kits under the school's colours, pennants and mark. `?saverScene=<kind>` (draftnight, twominute, longone, locker, milestone, oldnew, wxgame, hometown, plus the older kinds) plays one kind at once in the dev server, or in a build made with `VITE_SAVER_DEBUG=1` (`saverDebug()`, never the public build). **Now playing** (owner, 2026-11-18): with Spotify connected from the same menu, the end-zone scoreboard tower in the bottom-right
corner (owner: concept A, "a bit more subtle and on theme"; `.sv-tower`): two steel legs on the bottom edge, cut off by
the right edge, the cover on the replay panel, HOME the song, AWAY the artist, the time into the track on a dim red
game clock, muted colours shows the song
playing, and a **Stadium PA** scene puts it on the big screen over the current club's ground (dealt three times a run
while connected, skipped at once when nothing plays). The site shows it too (owner: "I like the phone strip and the
pill"; `src/components/nowplaying/`): a pill beside the Season lamp from 640px (spinning cover, equalizer, the song; only the cover below 1600px so
the tabs always fit; a click opens a card with the cover, times, Open in Spotify, Hide) and a strip above the phone's tab bar that tucks away
with it; Hide lasts for the current song. One poller serves them all (`useNowPlaying`: every 8 s while any reader is
mounted and the tab is visible; `src/utils/spotify.ts`). Browser only: Spotify's PKCE sign-in with the public Client ID `SPOTIFY_CLIENT_ID` (the menu
hides the option while it is empty), tokens kept in this browser (`rv:spotify`), scopes to read what is playing only;
`ScreensaverHost` finishes a sign-in when Spotify sends the browser back (?code=…) and restores the hash route. The
Spotify app's Redirect URIs must list https://sakisaki-dev.github.io/RetroVault/ and the local addresses used
(http://127.0.0.1:<port>/; Spotify refuses "localhost"). **Where the stadium meets the sky** (owner: "pick whichever one per city that you feel"; `Rim`, `RIMS`, `.sv-stadium__rim`):
downtown grounds see their city's skyline with lit windows through fog beyond the rim (`city`), the great old bowls their
far side curving round (`bowl`), Washington and the 49ers a second deck receding (`deck`), the rest a floodlight haze
rising off the rim with two light towers (`haze`); a dome keeps its roof; by day the city is a blue haze without lights.
**Lite mode on a TV** (owner: the screensaver on a Fire TV's Silk was "super choppy"): `suggestLite` turns the site's
Lite mode on by itself for TV and console browsers (Silk, Fire TV `AFT…`, Android TV, Tizen, webOS…) and devices with 2
cores or less; in the screensaver Lite draws the snow canvas at half a CSS pixel with a third of the flakes, drops every
filter, blur and blend, the camera moves on the stadium layers, the floodlight sweep, gold dust and grain, half the rain
and a third of the confetti. A cap's ledge starts where an element's rounded top corner ends (no snow hanging off it).
**Weather effects** (owner: "add snow and rain as toggles … even if the weather isn't"): the menu's Real (the local
weather, default) / Rain / Snow / Storm / None (`rv:saver:fx`, `useSaverFx`); a forced effect blows with at least a light
wind (a storm a strong one). **The bus line** (owner, 2026-11-18: "the 11 that i consistently take … give me a small alert saying leave now and the next
bus option", style A "one line, like the weather … a bit more subtle"): under the weather, the route's small badge and one
quiet line: "Leave now · bus 8:24 · next 8:54" (soft amber), "Leave in 6 min …" within 20 minutes, else "Next bus 9:24 ·
leave 9:19" (`BusLine`, `src/utils/bus.ts`: leave = bus − walk − 1 min; a bus counts while the walk still makes it). The
timetable is public data, the whole route: `python3 scripts/transit_route.py 11` (not in `npm run rebuild`) writes
`public/data/transit/route-11.json` from Santa Cruz METRO's GTFS (every boarding point, a loop's stop twice, told apart
by the next stop; each service pattern's dates and departure minutes); rerun it when METRO publishes a new timetable (the
file's `ends`, 2026-12-16 now; the line hides after it). Which stop, where to ("Going to": the line adds "→ Science Hill 8:42", when that same bus gets there; the file keeps each
trip whole, its minute at every point) and how long the walk (default 7 min) are set in the
Season menu ("Bus · Route 11") and kept in the browser only (`rv:saver:bus`), never in the repo. METRO's live feed
(rt.scmetro.org GTFS-RT) can't be read from a web page (no cross-origin access), so it is the scheduled time. **Letting the display sleep** (owner, 2026-11-18): the same menu sets "Let the display sleep after" Never / 30 min / 1 h
(default) / 2 h / 4 h (`rv:saver:sleep`) and "Rest overnight" (`rv:saver:night`, 11 pm to 7 am: it never starts by
itself then). Resting fades the show to black over 3 s, then draws nothing and gives up the Wake Lock, so the computer's
own display sleep takes over; any key or mouse move still ends it. Full screen and a Wake
Lock when the browser allows; any key, click, wheel or mouse move past 24 px ends it (the click never reaches the page).
Reduced motion: still scenes, crossfades only; lite mode drops the dust and grain.

## Stats › Players staging

The page opens in a night stadium (`stats/visual/StatsStadium.tsx`, `statsStadium.css`; owner: "change this part to be
more immersive", the old header and headline cards): floodlights over a jumbotron with the title and LED counts
(players, Hall of Famers, 90+ OVR, records), the closest record chase on a side scoreboard, and the headline record
holders standing on the turf in their kits, each under a plate with his record (+N when he holds more; tap: his card).
The stand front, crowd and turf are the game's art painted to the current club (`useFieldArt`, night); the public build
draws them in CSS and shows club logos for the players. The section links sit under it.
  The same night carries down the page (`.stats-arena` on the Players page, `stats/visual/statsArena.css`; owner: "the
  rest feels bland"): section headers are marquee boards (gold flag, a row of bulbs), panels sit under a floodlit edge, crowd strips (`CrowdDivider`, the game's
  crowd painted to the club) part the big sections, and Hidden Gems rows show each gem in his kit on a club-tinted card.
  The stadium's turf stands the league's nine greatest by Career Legacy (the best in the middle, in gold), each plate his
  headline record or his Career Legacy. The Record Book is plaques on trophy shelves (`Shelves` / `Plaque` in
  RecordBook.tsx, `recordShelves.css`): one fixed plaque for career, season and game records (the holder's sprite in a
  club-tinted plaque, the mark, his name, one line of context, the club's own mark), shelves per unit sitting side by
  side. Efficiency leader tiles stand their leader the same way; Value / Game puts a compact podium beside its table;
  League Shape's spread draws every player in his club colour on turf bands, Hall of Famers glowing gold, each
  position's leader named. The sections' leads (the one-line takeaway and the "How to read this" toggle, SectionIntro `.si`) are hidden on this
  page (owner: "remove the subtext", "remove the toggles"). Below it:
`src/components/stats/visual/ClubStage.tsx` (`StageFigure`, `RankMedal`), `clubTone.ts` (`clubStyle`, `MEDAL`) and
`clubStage.css` (owner, 2026-11-17: "the stats players page now feels really dry"): the headline cards (StatsPulse:
position bars in `POSITION_COLORS`, the Hall's top Career Legacy, the best OVR and the record chaser standing in their
cards), the Analytics Lab leader tiles and a top-three podium over Value / Game wear the player's banner-club colours
(`cs-card`) with his game sprite on a club-colour floor glow (doubled from 1024px), gold / silver / bronze medals and a
club stripe per table row; Legacy Composition names get a club swatch. The public build shows the club logo for the
sprite. The leaderboard's and + index grid's blue / red stay: they mean better / worse than average.

## Club colours

`src/utils/nflTeams.ts` (`primaryColor`, `secondaryColor`, HSL) and the widget's `TEAMS` table
(`public/widgets/retro-vault-widget.js`, hex) carry each club's **official** colours (owner, 2026-11-17: "move every team
to their official color if two are similar they really shouldn't be"). Where two clubs' official primaries look alike, a
club leads with another colour from its own official palette (CIEDE2000 check over every pair): Seahawks action green
(deepened to #4C8C2B, owner: "a little bit too bright"),
Titans light blue, Rams sol, Raiders silver, Cowboys silver, Panthers black, Bengals black (their orange is the accent);
everyone else wears his official primary. Keep the two tables in step; `npm run rebuild` redraws the launch screens.

## Code notes

- How the game itself works (read from its code: player record, aging, retirement ages, season ratings and awards,
  assets and mods): `docs/GAME_MECHANICS.md`. Stories and takes may use it to explain; site rules stay our own.
- Formulas and metric definitions: `docs/STATS_REFERENCE.md`, `src/config/stats.ts`, `src/config/advanced.ts`
  (similarity), `src/config/skillGrades.ts` (S–F grades), `src/config/ovr.ts` (official OVR).
- Fetch data with `${import.meta.env.BASE_URL}data/...`, never `/data/...`, because Pages serves the site under `/RetroVault/`.
- Routing is hash-based (`#stats/deepdive?p=QB:Name`); see `src/components/stats/hub/hashRoute.ts`.
- Keep every save compiling; the owner often has the dev server open.

## Game page: live view

While ESPN says a game is in progress, `GamePage` shows `src/components/game/live/LiveGameView.tsx` in place of the stadium header (PreGame stays below). Data is `src/utils/liveGames.ts` (scoreboard poll + the game's summary: drives, scoring plays with score, last play with its yard lines, win chance, leaders); `useLiveForGame` polls from 15 min before kickoff to 8 h after and pairs the ESPN game with the site's by both clubs' abbreviations + kickoff within 36 h (`src/utils/liveMatch.ts`, also used by Next up). Hero = `PodiumStage` art + sky/towers/pennants + the jumbotron (`LedDigits` matrix, club colours via `lampOf`); the field (`liveField.ts` geometry in yards from the away goal line; sprites, or a pixel man where there are none) draws the ball on its real spot, line of scrimmage, first-down line, drive arrow, and the latest play (`playFx.ts`: pass/run lane parsed from the play text, sack/kick/INT/fumble, else the ball moving old spot to new; `PixelBall`, aria-hidden, the text sits under the field). Panels with no data (spotlight with no resolvable site player, win chance, drives, scoring, leaders) are omitted, never invented. Reduced motion shows end states and stops loops; Lite drops all animation. Dev only: `?liveFixture=1` (`&liveAdvance=1` scores after 8 s), `liveViewFixture.ts`.

## Season page: live ticker

`season/NextUp.tsx` + `nextUp.css`: a live ticket (ESPN score available) is a mini jumbotron (club-lit halves, dot-matrix scores, red clock, quarter, down and distance, possession lamp) that opens the game's live view; other tickets are unchanged. `?liveFixture=1` (dev) makes the game nearest its kickoff live.

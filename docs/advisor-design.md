# AI trade advisor: design

Status: designed, not built. Test cases and scoring rules are in [evals/](../evals/README.md).

The advisor answers "should I make this trade?" by calling our value model and explaining the result in plain English. The model decides the verdict and the advisor explains it.

## 1. The data

Row counts were taken on 2026-12-31, after that day's crawl. The tables are defined in `api/app/db/models.py`.

**`players`** (4,268 rows). One NFL player, or one team defense, at QB, RB, WR, TE, K or DEF. The key is `player_id`, Sleeper's id; defenses use their team code, such as `DEN`. It joins to projections and trade assets on `player_id`.
*Missing or messy:* 3,338 rows have no team, mostly retired or unsigned players. 34 full names are shared by more than one player. The table is overwritten on each ingest, so it has no history.

**`projection_snapshots`** (13,561 rows; 3,025 in the 2026-12-31 snapshot, covering 515 players). One player's projected points for one week, as fetched on one day. The key is `snapshot_date` + `season` + `week` + `player_id`. It joins to `players` on `player_id`.
*Missing or messy:* a player with nothing projected in a week has no row rather than a 0. Five players in each snapshot aren't in `players`, so they get no value. Kickers and defenses have no projections. There are only three snapshot dates: October 15, October 16 and December 31.

**`crawl_users`** (11,805 rows). One Sleeper user the crawler has found, stored as an id only. The key is `user_id`. It joins to nothing, because we don't store who is in which league.
*Missing or messy:* 10,090 users are still waiting to be crawled. The sample spreads outward from a few starting users, so it isn't a random sample of Sleeper.

**`leagues`** (10,742 rows, 6,126 of them redraft). One league in one season, with its scoring settings. The key is `league_id`. Trades join to it on `league_id`.
*Missing or messy:* 6,686 leagues have no `roster_positions`. Among redraft leagues, 498 have 32 teams, 576 have 6 or fewer, and 44 give more than 1 point per reception. A `trade_deadline` of 99 means no deadline.

**`trades`** (2,380 rows). One completed trade, including Sleeper's original data in `raw`. The key is `transaction_id`. It joins to `leagues` on `league_id`.
*Missing or messy:* 331 trades are from dynasty leagues, so filter on league type. 38 have more than two teams. Only 607 of the 3,871 redraft leagues for 2026 have had their trades fetched. The newest trade is from December 20.

**`trade_assets`** (9,233 rows: 7,029 players, 2,027 draft picks, 177 waiver-budget payments). One thing that changed hands in a trade. The key is `id`. It joins to `trades` on `transaction_id` and to `players` on `player_id`, which is empty for picks and budget.
*Missing or messy:* 56 player rows point to someone not in `players`. 130 are kickers or defenses. In 64 trades everything went to one team, so there's no second side to compare.

### How the trade tables connect

`leagues` → `trades` (on `league_id`) → `trade_assets` (on `transaction_id`) → `players` (on `player_id`).

A 2-for-1 is one `trades` row and three `trade_assets` rows. `to_roster_id` says which team received each asset. The link from `trade_assets` to `players` isn't a foreign key, which is how a traded player can be missing from `players`.

The advisor uses only `players` and `projection_snapshots` for verdicts. Trades feed `get_trending` and nothing else, because value model v0 doesn't learn from trades yet.

### What "rest of season" means in this snapshot

The snapshot holds weeks 10 to 17 but was fetched on 2026-12-31, after most of those games. Sleeper had revised the earlier weeks by then. Lamar Jackson, for example, was projected for 163 points over these weeks in the October 16 snapshot and has no rows in this one.

This is fine for testing whether the advisor reports the model correctly. It isn't what anyone could have known in week 10, so it can't be used to judge how well the model predicts.

## 2. How a verdict is computed

1. **Format** (`valuation/formats.py`). Team count, points per reception and superflex become a count of starting slots per team. The default lineup is 1 QB, 2 RB, 2 WR, 1 TE and 1 FLEX. Superflex adds one slot that a QB can fill.
2. **Projected points** (`ros_points` in `valuation/projection_values.py`). Add up each player's weekly projections from the snapshot's first week through week 17, using `standard + ppr × (full PPR − standard)`.
3. **Replacement level** (`replacement_levels`). Pretend every team fills its starting lineup from one pool, single-position slots first, then FLEX, then superflex. The best player left at each position is replacement level: roughly what you could get for free.
4. **Value** (`player_values`). Projected points minus replacement level, never below 0.
5. **Side totals** (`valuation/trade.py`). Sort each side from most to least valuable. The first player counts in full, the second at 85%, the third at 72.25% (0.85²), and so on. This is `DEPTH_DECAY`. Extra players compete for the same starting spots, so they're worth less than their plain sum.
6. **Verdict.** Divide the gap by the larger side. At 5% or less (`EVEN_THRESHOLD`) the trade is even. Otherwise the larger side wins.
7. **Drivers** (`services/explain.py`). Turn the gap and any depth discount into sentences. The website and the advisor use the same list.

Both 0.85 and 5% were picked by hand and haven't been fitted to real trades.

### Worked example: a 2-for-1

12 teams, full PPR, 1QB. Team A gets CeeDee Lamb and Malik Nabers. Team B gets Jahmyr Gibbs.

| Player | Projected | Replacement | Value |
|---|---|---|---|
| CeeDee Lamb (WR) | 137.39 | 74.57 | 62.82 |
| Malik Nabers (WR) | 123.35 | 74.57 | 48.78 |
| Jahmyr Gibbs (RB) | 176.79 | 74.62 | 102.17 |

- Plain sum for A: 62.82 + 48.78 = 111.60. The gap to Gibbs is 8.4% of A's total, which would be a win for A.
- With the depth discount: 62.82 + 0.85 × 48.78 = 104.28.
- Gap: 104.28 − 102.17 = 2.11. As a share of the larger side: 2.11 / 104.28 = 2.0%.
- Verdict: **even**. `POST /api/v1/trades/evaluate` returned the same totals, margin and verdict.

The discount decided this one. It has a ceiling, though. It's largest when the players are equal, where it takes 7.5% off two players and 14.25% off three. So in a 2-for-1 it can turn a small win into an even trade, or an even trade into a small loss. A 3-for-1 can go from ahead on the plain sum to clearly behind (case `three-for-one-flip`).

### Why superflex raises QB values

In a 12-team 1QB league, 12 QBs start. The best one left is QB13, Jordan Love, at 134.07 points. Joe Burrow projects for 184.44, so he's worth 50.37.

In superflex all 12 extra slots go to QBs in this snapshot, so 24 start and replacement level falls to 77.01. Burrow's projection hasn't changed, but he's now worth 107.43. RB, WR and TE replacement levels stay the same.

That's enough to reverse a trade. Burrow for Jaxon Smith-Njigba (92.26) is a clear loss in 1QB and a 14% win in superflex.

## 3. What the advisor does and doesn't do

It does:

- Give the model's verdict from the user's side: good for you, good for them, or too close to call.
- Explain it with the drivers, and say which day's projections it used.
- Say so when a player has no projection or can't be valued.

It doesn't:

- **Invent values.** Every number in an answer comes from a tool result. The advisor doesn't do its own arithmetic either. If it needs a difference or a percentage, the tool returns it.
- **Answer dynasty or keeper questions.** Values stop at week 17 of this season, so they say nothing about future years or draft picks.
- **Know the user's roster.** It judges the market value of a trade, not whether the user needs a running back.
- **Override the model.** It can point out a limit, such as an injury the projections may not reflect, but the verdict it reports is the model's.

**Sides:** the user is always team A. `receives_a` is what the user gets. The advisor says "you" and "they", never "Team A".

## 4. Tools

Four read-only MCP tools. Each wraps an existing service, so the advisor and the website share the same calculations.

Errors use the API's existing shape, `{"error": {"code", "message"}}`. Every tool that takes a format requires all three fields (`teams` 2 to 32, `ppr` 0 to 1, `superflex`) and returns them, so an assumed format is always visible.

### `search_players`

Turns a name into a Sleeper id. The other tools take ids only.

- **Input:** `query` (2 to 50 characters), optional `position` (QB, RB, WR, TE, K, DEF), `limit` (default 10).
- **Output:** `match` (`exact`, `partial`, `fuzzy` or `none`), `players` (id, name, position, team, `is_modeled`) and `truncated`.
- **Errors:** `VALIDATION_ERROR`. Finding nobody isn't an error; it returns `match: "none"`.
- **Wraps:** `search_players` in `services/players.py`, which needs the changes in section 5.

### `get_values`

Looks up what players are worth, for questions with no trade in them.

- **Input:** format, plus either `player_ids` (up to 20) or `position` and `limit` (up to 50).
- **Output:** for each player, projected points, value, overall and position rank, and `value_status`. Also the snapshot date and weeks covered.
- **Errors:** `PLAYER_NOT_FOUND`, `VALUES_UNAVAILABLE`, `VALIDATION_ERROR`.
- **Wraps:** `compute_values` in `services/values.py`. That returns only players with projections, so the tool also looks up the rest in `players`, the way `players_for_trade` does. Otherwise it couldn't tell an unknown id from a player with no projection.

### `evaluate_trade`

Compares both sides and returns the verdict with its reasons.

- **Input:** format, `receives_a`, `receives_b` (1 to 10 ids each). The API accepts an empty side today; the tool must reject it.
- **Output:** both sides (players, plain total, adjusted total), `verdict`, margin, margin share, drivers, `value_status` per player and snapshot date. `verdict` is `null` when the trade can't be evaluated (section 5).
- **Errors:** `PLAYER_NOT_FOUND`, `VALUES_UNAVAILABLE`, `VALIDATION_ERROR` (empty side, or a player listed twice).
- **Wraps:** `players_for_trade`, `evaluate_trade` and `build_drivers`.

### `get_trending`

Shows who is being traded most and whose projection moved.

- **Input:** format, `days` (1 to 30, default 7), `limit` (default 10).
- **Output:** most traded players, risers, fallers, snapshot date, `compared_to`, and a separate `status` (`ok` or `not_enough_data`) for trades and for projection changes.
- **Errors:** `VALIDATION_ERROR`. Too little data is a status, not an error.
- **Wraps:** `trade_volume` and `value_moves` in `services/trending.py`.

## 5. Handling the awkward cases

### Names

Today's search is a plain "contains" match. "Jamarr Chase", "Amon Ra" and "AJ Brown" all return nothing because of the punctuation. It also skips kickers, defenses and players without a team. Aaron Rodgers has projections in this snapshot but no team, so he can't be found.

**Decision:** the tool searches all six positions and includes players without a team, listing players on a team first. The website's search stays as it is. The tool tries three steps in order:

1. Exact match, ignoring case, punctuation and suffixes such as "Jr." and "III".
2. Partial match, such as a surname.
3. Fuzzy match for misspellings.

| Result | What the advisor does |
|---|---|
| One exact match | Uses it |
| One partial or one clear fuzzy match | Uses it and says who it took the name to be |
| Several matches | Lists them and asks; it never picks the most famous one |
| Nothing | Says it couldn't find the player and asks for the spelling |

If several players share an exact name and only one is on a team, that one is used. No two QBs, RBs, WRs or TEs on a team share a full name right now. Surnames are the real problem: "Williams" matches 12 players on NFL teams.

### Players worth 0

A 0 can mean three different things, and today's API doesn't label them. The tools add `value_status`:

| `value_status` | How to tell | What the advisor says |
|---|---|---|
| `valued` | Has a rank. The value can still be 0 | If 0: no better than a free agent |
| `no_projection` | QB, RB, WR or TE with `overall_rank` null | There's no projection, so the model counts this player as 0. Adds the injury status if known |
| `position_not_modeled` | Kicker or defense | The model doesn't value kickers or defenses |

Puka Nacua is a real `no_projection` case: he's on injured reserve and has no rows in this snapshot. The verdict still stands, but the answer has to say why he counts as 0.

`verdict` is `null` when either side has only kickers and defenses, or when both sides total 0. Without this rule, a kicker for a defense comes back as "even", because 0 equals 0. If a kicker is an extra piece in a bigger trade, the verdict stands and the advisor says the kicker wasn't counted.

### Missing league format

- **No QB in the trade:** assume 12-team, full PPR, 1QB, and say so. Full PPR with 1QB is the most common setup among the redraft leagues we crawled (4,539 of 6,126). 12 teams matches the default the API already uses, although 10-team leagues are more common in the crawl (2,269 against 1,576).
- **A QB in the trade and the user didn't say 1QB or superflex:** ask. The Burrow example shows the answer can reverse.
- **Unsupported format:** the tools cover 0 to 1 point per reception. For anything else the advisor says it isn't supported and doesn't round to the nearest one. Custom lineups and TE bonuses aren't covered either.

### Trending with thin data

- With no trades in the window and no older snapshot, the advisor says there isn't enough data. It doesn't fill the gap from memory.
- `most_traded` can be non-empty with no recent trades, because it includes players traded only in the window before. On 2026-12-31 it listed Puka Nacua with 0 trades in the last 7 days. The trade status is `not_enough_data` unless someone was traded inside the window.
- `days` is a minimum gap between snapshots, not the real one. Asking for 7 days on 2026-12-31 compares against 2026-10-16, which is 76 days. The advisor must quote the `compared_to` date and never call that "this week".
- Trade counts depend on the current time, so they can't be reproduced later. The eval database has no trades and one snapshot, which makes `not_enough_data` the expected answer.

## 6. Still to decide

- **Rate limit.** The config caps the advisor at 20 requests an hour. The evals need 25 questions in each of two runs.
- **Pinning the snapshot.** The service uses the newest snapshot by default. `compute_values` already accepts a date, but the tools need a setting that passes it.

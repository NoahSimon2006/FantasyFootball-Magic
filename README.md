# Fantasy Magic

[![CI](https://github.com/NoahSimon2006/FantasyFootball-Magic/actions/workflows/ci.yml/badge.svg)](https://github.com/NoahSimon2006/FantasyFootball-Magic/actions/workflows/ci.yml)

Should I make this trade? A redraft fantasy football calculator tested on real trades.

Add what each side gives and an arrow shows who's winning, with how sure it is. Sync a Sleeper league and it also says yes or no for your roster, with your lineup before and after. On 2,920 real trades from 2026 the model picked the side that came out ahead **62.1%** of the time, against 58.7% for comparing season averages.

**Status:** working end to end on a local machine, not deployed. The AI trade advisor is next. See the [roadmap](#roadmap).

## How a trade is answered

In weeks 2 to 16 a trained model decides (scikit-learn, five NFL seasons of weekly stats). It estimates each side's points above a free agent through week 16 and turns the gap into a percentage. In weeks 1 and 17, or when a player has no model prediction, projections decide and no percentage is shown, because we haven't tested one.

Tested on 2,920 decided redraft trades made from mid-October 2026 on, using only what was known on the day:

| Method | Picked the side that came out ahead |
| --- | --- |
| Trained model | 62.1% (95% interval 58.6 to 65.4) |
| Comparing season averages | 58.7% |
| Projections (the backup) | 57.7% |

| The model said | It happened |
| --- | --- |
| 53% | 54% |
| 57% | 60% |
| 62% | 60% |
| 67% | 68% |
| 78% | 76% |

The full test was less kind. On all 5,325 trades the first version was tried on, across the whole 2026 season, it was right 60.3% of the time against 56.9% for season averages, and it failed one of its two pre-set checks: its percentages were too cautious. They were rescaled afterwards. The 2,920 above are the trades made once projections had been saved, so all three methods could be compared.

Limits: the percentages were scaled on trades that include these, so 2027 is their first fully fair test; projections were only saved in mid-October, which may undersell the backup; weeks 1 and 17 are untested. `uv run python -m outcome_model evaluate` scores the model on every stored trade.

## Ranking teams: one win, one loss

On 398 of 400 randomly drawn leagues, each team's week-6 roster was ranked and compared with the best lineup points it could have scored in weeks 7 to 14 (average rank correlation within a league, 95% interval for the difference):

| Ranking | Correlation | Ours minus this |
| --- | --- | --- |
| Ours (best projected lineup) | 0.431 | |
| Total trade value on the roster | 0.417 | +0.015 (+0.003 to +0.027) |
| Points scored in weeks 1 to 6 | **0.487** | −0.056 (−0.080 to −0.032) |

So it beats adding up trade value, and loses to simply looking at who has scored most so far. The comparison was planned in October, but the rosters were rebuilt afterwards from Sleeper's records, and our projections were saved on October 16, before most of week 6 was played, while the points include all of week 6.

## How values work

A player's value is how many more fantasy points they should score over the rest of the season than a replacement-level player in your league format (teams, PPR, superflex). Replacement level comes from simulating every team's lineup against one shared player pool, so superflex raises quarterback values for the right reason. The backup answer sums each side's values with a discount for extra pieces, and every adjustment is returned as a visible "driver" rather than hidden in a total.

Expected points mix Sleeper's projections with what a player has really scored: the projection counts as 20 games, each game this season as one, and last season as at most four. The current week comes from the NFL schedule, so the same code works in week 1 (projections plus last season) and week 17. This week's plain projection and opponent are shown beside the value.

Backtest on the rest of the 2026 season, from a snapshot saved in mid-October (average miss in points per game, full PPR):

| Players | Projections only | With results mixed in |
| --- | --- | --- |
| Projected for 5 or more (196) | 2.89 | 2.86 (a tie: the 95% interval for the change is −0.10 to +0.04) |
| Projected for less (199) | 1.80 | 1.68 (better: −0.18 to −0.05) |

The 20-game weight was chosen with those numbers in view, so the 2027 season is its first fair test.

## Stack

| Layer | Tech |
| --- | --- |
| Database | PostgreSQL 18 (Docker) |
| API and data pipeline | Python 3.13, FastAPI, SQLAlchemy 2, Alembic, uv |
| Website | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Quality | pytest, mypy (strict), ruff · Vitest, Testing Library, ESLint, Prettier · GitHub Actions CI |

## API

Interactive docs at `/docs` when the API is running. The website calls it through TypeScript types generated from the API's OpenAPI schema, and a test fails if they drift apart.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/values` | Players ranked by value for a league format |
| `POST /api/v1/trades/evaluate` | Who wins a trade, by how much, and why |
| `GET /api/v1/trades/replay` | Whether a past week can be replayed, and which one (send `"replay": true` to evaluate) |
| `GET /api/v1/trending` | Most-traded players, plus risers and fallers in value |
| `GET /api/v1/players?q=` | Find players by name (ignores accents, spaces and punctuation) |
| `GET /api/v1/sleeper/users/{username}/leagues` | A user's current-season leagues |
| `GET /api/v1/sleeper/leagues/{id}/analysis` | Every team's power score and per-position rank in the league |
| `GET /api/v1/sleeper/leagues/{id}/teams/{roster_id}/targets` | Trades that raise this team's best lineup at a fair market price |
| `GET /api/v1/sleeper/leagues/{id}/teams/{roster_id}/waivers` | Free agents who would raise the lineup, and who to drop |
| `POST /api/v1/sleeper/leagues/{id}/trades/evaluate` | A trade between two teams in a league: market verdict plus both lineup changes |
| `GET /api/v1/health` | Liveness check |
| `GET /api/v1/health/ready` | Readiness check: the API can reach its database |

## Security

- **Bots:** trade evaluation allows 60 requests a minute per visitor and 600 in total. Over that, the API answers 429 with a `Retry-After` header. Both numbers are settings (`api/example.env`). Counts are kept in memory, so they cover one API process.
- **Secrets:** settings come from environment variables or `api/.env`, which is never committed, and passwords and keys are masked if the settings are ever printed. No key reaches the browser.
- **HTTPS:** the website refuses to build or start if `API_BASE_URL` is plain http, unless the API is on the same machine. Every page sends HSTS and a few other security headers.

The site isn't deployed yet. Whatever hosts it must redirect http to https and replace the `X-Forwarded-For` header visitors send (otherwise a bot can fake its address and only the total limit applies), and a hosted database needs `sslmode=require`.

## Run it locally

Prerequisites: [Docker Desktop](https://www.docker.com/products/docker-desktop/), [uv](https://docs.astral.sh/uv/), and Node.js 24.

```bash
# 1. Database (Postgres on 127.0.0.1:5432)
docker compose up -d --wait

# 2. API: http://127.0.0.1:8000/docs
cd api
uv sync
uv run alembic upgrade head
uv run fastapi dev app/main.py

# 3. Website: http://localhost:3000 (in a second terminal)
cd web
npm install
npm run dev
```

### Load data

The website shows "no data yet" states until you load some. From `api/`:

```bash
uv run python -m weekly
```

That one command refreshes everything: players, projections, results, injuries, usage, the trained model, then leagues and trades. Run it on Tuesdays during the season. It's safe to run twice, a job that fails is reported without stopping the others, and it stops on its own after the season. The jobs also run one at a time:

```bash
uv run python -m app.ingest players       # NFL players (one ~15 MB download per day at most)
uv run python -m app.ingest projections   # weekly projections, snapshotted under today's date

uv run python -m app.ingest results       # points really scored: this season, and last season once
uv run python -m app.ingest injuries      # weekly injury reports and practice status (nflverse)
uv run python -m app.ingest usage         # weekly passes, carries and targets (nflverse)

# Outcome model: train on earlier seasons, store this season's predictions
uv run python -m outcome_model publish

# First time only: pick the Sleeper usernames the league crawl starts from.
# Crawl public leagues outward from them, then collect their trades.
# Both commands stop at a request budget and resume where they left off.
SLEEPER_SEED_USERNAMES=some_username uv run python -m app.ingest seed
uv run python -m app.ingest crawl --max-requests 1500
uv run python -m app.ingest trades --max-requests 3000
uv run python -m app.ingest stats         # row counts, plus a check that "redraft" leagues behave like redraft
```

Settings can also live in `api/.env` (copy `api/example.env`); it is never committed.

## Checks

```bash
cd api && uv run pytest -q && uv run mypy app && uv run ruff check
cd web && npm test && npm run typecheck && npm run lint
```

The API tests run against a real Postgres (a separate `fantasy_magic_test` database, created and migrated automatically, with every test rolled back). CI runs the same checks on every push.

## Roadmap

Done:

- [x] Skeleton: Postgres in Docker, FastAPI with migrations, Next.js site, tests and CI
- [x] Data: rate-limited Sleeper client, league crawler, trade and projection ingest
- [x] Value model v0 (projections over replacement) with trade calculator, rankings, and trending
- [x] League import: enter a Sleeper username, see every team ranked within its league (1st of 12) by position group, with a power chart and rank heatmap
- [x] Lineup-aware trades inside a league: trade targets, waiver pickups, and a trade builder that shows how both teams' best weekly lineups change
- [x] Facts beside every verdict: injury report, practice status, target and carry share, and the teammates that matter, kept apart from the value so nothing is counted twice
- [x] Trained outcome model (scikit-learn): learns from five NFL seasons which side of a trade comes out ahead. On 5,325 real 2026 trades it had never seen, it picked the better side 60.3% of the time against 56.9% for season averages, but its percentages were too cautious, so it missed one of two pre-set targets. The version in the app drops the tested one's adjustment for earlier trade prices (60.7% without it on the same trades) and has recalibrated percentages (`uv run python -m outcome_model evaluate`), and now decides the calculator's answer after beating the projections verdict on the same trades
- [x] Values that mix projections with real results in any week of any season, with this week's projection and opponent shown beside them
- [x] One trade page: a live arrow with a confidence, a yes or no for your roster, lineups before and after, league sync, share links, and a midseason week to replay
- [x] One weekly update command
- [x] Site redesign: one design system across home, league, calculator, rankings, trending, and methodology

Next:

- [ ] Validate the team grades: a pre-registered test on 400 sampled public leagues. Snapshot rosters at week 6, then check whether the rank-based power score predicts weeks 7-14 results better than simple baselines (published with the methodology, whatever the result)
- [ ] Robustness sweep: how much do the rankings move if the projections, replacement level, or bench weight change?
- [ ] Measured latency and a short demo recording
- [ ] Accessibility pass with a screen reader

Later, by theme:

AI engineering

- [ ] AI trade advisor and a league assistant ("who should I trade for?") that calls the league, targets, and waiver endpoints as tools, with cost and latency tracked per request
- [ ] Evaluation suite and dashboard: scored cases per prompt and model version, with regressions flagged
- [ ] MCP server exposing valuation and league analysis to any MCP client

Data and modeling

- [ ] Value model learned from real trades, backtested against today's, with calibrated uncertainty shown for every value
- [ ] Monte Carlo playoff and title odds for every team, checked against real outcomes
- [ ] Public methodology notebook: data, baselines, the pre-registered validation result, and failure cases

Engineering

- [ ] Deploy with CI/CD (respecting the data source's non-commercial terms)
- [ ] Browser end-to-end tests (Playwright) and automated accessibility checks in CI
- [ ] Run the weekly update on a schedule
- [ ] Structured logs, request tracing, and a load test with the latency numbers published

Product

- [ ] Weekly start/sit assistant built on the existing lineup optimizer
- [ ] Shareable read-only league report
- [ ] Trade-deadline alerts when a target's value moves
- [ ] Keeper and dynasty support (multi-year values; dynasty leagues are refused today on purpose)

## Data

Player, league, and trade data comes from the [Sleeper API](https://docs.sleeper.com/), which is free for non-commercial use. Fantasy Magic is a non-commercial project and is not affiliated with Sleeper. Only Sleeper ids, league settings, and trade contents are stored; no usernames, display names, avatars, or league names.

Injury reports, weekly usage, and the outcome model's training data (schedules, rosters, player stats) come from [nflverse](https://github.com/nflverse/nflverse-data), published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes made: rows are matched to Sleeper's player and team ids, and only the fields the site shows are kept. Trimmed samples of the same files are in `api/tests/fixtures/nflverse/`.

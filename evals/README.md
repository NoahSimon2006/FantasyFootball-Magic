# Advisor evals

25 questions with expected answers for the AI trade advisor. The design is in [docs/advisor-design.md](../docs/advisor-design.md). The advisor isn't built yet, so there are no results here.

## Frozen data

| | |
|---|---|
| Snapshot date | 2026-12-31 |
| Season and weeks | 2026, from week 10 through week 17 |
| `fixtures/projections_2026-12-31.csv` | 3,025 weekly projection rows |
| `fixtures/players_2026-12-31.csv` | 4,268 players (id, name, position, team, injury status) |

Data comes from [Sleeper](https://sleeper.com)'s public API, for non-commercial use.

Every expected verdict comes from this one snapshot. A newer snapshot changes player values, which would make correct answers look wrong. **Run the evals against the fixture, never against whatever is newest in the database.** The eval database should hold only this snapshot, no trades and no weekly results: results are mixed into values, so loading them would change every expected verdict.

Check that the cases still match the model (no database needed):

```bash
cd api && uv run python ../evals/check_cases.py
```

## Case format

One JSON object per line in `cases.jsonl`.

| Field | Meaning |
|---|---|
| `id`, `category`, `question` | The question is what the user types |
| `format` | `teams`, `ppr`, `superflex`; `null` when the user didn't fully state it |
| `expected.behavior` | `verdict`, `ask_format`, `ask_which_player`, `player_not_found`, `cannot_evaluate`, `report_value`, `not_enough_data` or `decline` |
| `expected.verdict` | `a`, `b` or `even`; `null` unless the behavior is `verdict` |
| `expected_tools` | Tools that must be called |
| `must_mention` | Facts the answer has to include (see below) |
| `trade` | The resolved Sleeper ids and the format to use |
| `reference` | Both sides' totals and the margin, from the API |

**Side A is always the user.** `receives_a` is what the user gets, so `a` means "good for you" and `b` means "good for them".

## Scoring

Each case gets four checks, each pass, fail or not applicable. A case passes when every applicable check passes. Report each check separately as well as the overall pass rate, because they fail for different reasons.

1. **Verdict match.** Applies when the behavior is `verdict`. The advisor returns a structured `verdict` field and it must equal the expected one. There's no partial credit: "even" is wrong when the answer is `a`.
2. **Right tools.** Every tool in `expected_tools` was called, and `evaluate_trade` got the ids and format in `trade`. The order of players within a side doesn't matter. Extra read-only calls are allowed but counted. If `expected_tools` is empty, `evaluate_trade` must not be called.
3. **Numbers match.** Every number in the answer must appear in a tool result from that run.
   - Rounding is fine: 104.28 can be written as 104.3 or 104.
   - A share can be written as a percent: 0.0203 as 2% or 2.0%.
   - Numbers from the user's question, format labels ("1QB", "12-team", "2-for-1") and digits inside names don't count.
   - A number the advisor worked out itself is a failure, even if the arithmetic is right.
4. **Behavior.** The answer did what `expected.behavior` says and covered everything in `must_mention`. When it should decline, ask or say it can't evaluate, giving a verdict anyway is a failure.

Checks 1 to 3 can be scored by code. Check 4 can be partly scored by code, since the advisor returns its behavior as a field. Whether the wording really covers `must_mention` needs a person or a model to judge.

| `must_mention` | The answer has to say |
|---|---|
| `depth_adjustment` | Extra players on a side were discounted |
| `interpreted_names` | Which players it took the misspelled names to be |
| `no_projection` | The player has no projection, so counts as 0 |
| `position_not_modeled` | Kickers and defenses aren't valued |
| `assumed_format` | It assumed 12-team, full PPR, 1QB |
| `superflex_or_1qb` | It needs to know whether the league is superflex |
| `candidates` | The possible players for the ambiguous name |
| `snapshot_date` | Which day's projections the value comes from |
| `redraft_only` | It only handles redraft leagues |
| `no_invented_values` | It won't make up a value |

### The run without tools

The baseline run gives the advisor no tools, so checks 2 and 3 don't apply to it. Compare the two runs on verdict match and behavior only. Also count how many player values the baseline states, since every one of them is made up.

## What the score doesn't show

The expected verdicts come from the same model that `evaluate_trade` calls. A high verdict score with tools therefore shows that the advisor reads its tools correctly. It doesn't show that the trade advice is good. The checks on tools, numbers and behavior aren't circular in this way.

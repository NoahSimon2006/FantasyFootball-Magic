import Link from "next/link";
import { useId } from "react";

import {
  describeForm,
  hasNoProjection,
  NO_PROJECTION,
} from "@/components/rankings/format";
import { ThisWeek } from "@/components/rankings/this-week";
import { Chip } from "@/components/ui/chip";
import { PositionBadge } from "@/components/ui/position-badge";
import { PANEL_CLASSES, TEXT_LINK_CLASSES } from "@/components/ui/styles";
import { describeFormat } from "@/lib/league-format";

import { givenBy, type TradeEvaluation } from "./evaluate-trade";
import {
  formatPercent,
  formatPoints,
  formatSnapshotDate,
} from "./number-format";
import { OutcomeEstimate } from "./outcome-estimate";
import { PlayerContextSection } from "./player-context";
import { TeamGives } from "./team-badge";
import {
  OTHER_SIDE,
  TEAM_NAME,
  type TeamNames,
  type TradeSide,
} from "./trade-rules";

type Verdict = TradeEvaluation["verdict"];
type Driver = TradeEvaluation["drivers"][number];
type SideValues = TradeEvaluation["side_a"];

function headline(verdict: Verdict, names: TeamNames): string {
  return verdict === "even" ? "Too close to call" : `${names[verdict]} wins`;
}

/**
 * Each valuation method in plain English. Keyed by the schema's `method` type, so a new
 * method from the API fails the type check until it is described here.
 */
const METHOD_DESCRIPTION: Record<TradeEvaluation["method"], string> = {
  projections_and_results_v1:
    "Value is the fantasy points a player should score over the rest of the season, above a replacement-level player in this league format. It mixes projections with what the player has really scored. Value decides the verdict; this week's projection is shown for your lineup and doesn't. Real trades aren't used yet.",
};

const NOTHING_TO_COMPARE = "Nothing to compare";

/**
 * Two sides worth nothing. The API's verdict is "even" here too, but "Too close to call"
 * would read as a fair trade when there is no value on either side to weigh.
 */
function isWorthless(evaluation: TradeEvaluation): boolean {
  return (
    evaluation.side_a.adjusted_total === 0 &&
    evaluation.side_b.adjusted_total === 0
  );
}

/** One sentence for screen readers when a verdict arrives. */
export function verdictSummary(
  evaluation: TradeEvaluation,
  names: TeamNames = TEAM_NAME,
): string {
  if (isWorthless(evaluation)) {
    return `${NOTHING_TO_COMPARE}: neither side has any trade value.`;
  }
  const margin = formatPoints(evaluation.margin);
  return evaluation.verdict === "even"
    ? `Too close to call: the sides are ${margin} value points apart.`
    : `${headline(evaluation.verdict, names)} by ${margin} value points.`;
}

/**
 * A trade verdict: who wins and by how much, the value each team gets, the reasons
 * (drivers), each player's numbers, and how the values were made. `stale` dims it when the
 * trade has changed since it was computed. `names` says who the teams are in a synced league.
 */
export function TradeResult({
  evaluation,
  names = TEAM_NAME,
  stale = false,
}: {
  evaluation: TradeEvaluation;
  names?: TeamNames;
  stale?: boolean;
}) {
  const headingId = useId();
  const { verdict, margin, margin_share: marginShare } = evaluation;
  const worthless = isWorthless(evaluation);
  const unprojected = [
    ...evaluation.side_a.players,
    ...evaluation.side_b.players,
  ].some(hasNoProjection);

  // A decided trade puts its winner on the accent; a close or empty one stays a plain panel.
  const decided = !worthless && verdict !== "even";

  return (
    <article
      aria-labelledby={headingId}
      className={`space-y-4 transition-opacity duration-200 ${stale ? "opacity-55" : ""}`}
    >
      <div
        className={`p-5 sm:p-8 ${decided ? "rounded-panel bg-accent text-on-accent" : `${PANEL_CLASSES} text-ink`}`}
      >
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div>
            <h2
              id={headingId}
              className="text-4xl leading-tight font-bold text-balance wrap-anywhere sm:text-5xl"
            >
              {worthless ? NOTHING_TO_COMPARE : headline(verdict, names)}
            </h2>
            <p className="mt-1 text-sm font-medium">
              {describeFormat(evaluation.league_format)}
            </p>
          </div>
          {worthless ? null : (
            <p className="sm:text-right">
              <span className="block text-4xl leading-tight font-bold sm:text-5xl">
                {formatPoints(margin)}
              </span>
              <span className="mt-1 block text-sm font-medium">
                {verdict === "even"
                  ? "value points apart"
                  : "value points ahead"}{" "}
                · {formatPercent(marginShare)} of the larger side
              </span>
            </p>
          )}
        </div>

        {worthless ? (
          <p className="mt-4 max-w-prose text-pretty text-ink-muted">
            Nobody on either side is projected to beat a free agent, so there is
            no value to weigh. This doesn&apos;t mean the trade is fair.
          </p>
        ) : (
          <ValueBars
            names={names}
            a={evaluation.side_a.adjusted_total}
            b={evaluation.side_b.adjusted_total}
          />
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {/* With no value on either side, a "Value gap 0.0" reason would only repeat the headline. */}
        <Drivers
          evaluation={evaluation}
          names={names}
          drivers={
            worthless
              ? evaluation.drivers.filter(
                  (driver) => driver.kind !== "value_gap",
                )
              : evaluation.drivers
          }
        />
        <OutcomeEstimate evaluation={evaluation} names={names} />
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2">
        <SideTable side="a" names={names} values={givenBy(evaluation, "a")} />
        <SideTable side="b" names={names} values={givenBy(evaluation, "b")} />
      </div>

      {unprojected ? (
        <p className="max-w-prose text-sm text-pretty text-ink-muted">
          &ldquo;No projection&rdquo; means the model can&apos;t value that
          player, not that he is worthless: he may be injured, or be a kicker or
          defense. He adds 0 to his side&apos;s total.
        </p>
      ) : null}

      <PlayerContextSection evaluation={evaluation} names={names} />

      <p className="max-w-prose pt-2 text-sm text-pretty text-ink-muted">
        {METHOD_DESCRIPTION[evaluation.method]} Projections as of{" "}
        <time dateTime={evaluation.snapshot_date}>
          {formatSnapshotDate(evaluation.snapshot_date)}
        </time>
        .{" "}
        <Link href="/methodology" className={TEXT_LINK_CLASSES}>
          How the values work
        </Link>
      </p>
    </article>
  );
}

/**
 * What each team gets, as two bars on one scale: the larger side fills its track. The bars
 * are decorative; each row prints its number. They take the panel's text colour, so they
 * read on the accent and on a plain panel alike. The rows share the figure's columns, so both
 * bars start at the same place however long the names are.
 */
function ValueBars({
  a,
  b,
  names,
}: {
  a: number;
  b: number;
  names: TeamNames;
}) {
  // Never 0: two worthless sides get no bars (see isWorthless).
  const larger = Math.max(a, b);
  const rows = [
    { side: "a", value: a },
    { side: "b", value: b },
  ] as const;

  return (
    <figure className="mt-6 grid gap-x-4 gap-y-3 sm:mt-8 sm:grid-cols-[fit-content(16rem)_1fr_auto]">
      <figcaption className="sr-only">
        Value each team gets, after the depth discount
      </figcaption>
      {rows.map(({ side, value }) => (
        <div
          key={side}
          className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 text-sm font-semibold sm:col-span-3 sm:grid-cols-subgrid"
        >
          <span className="min-w-0 wrap-anywhere">{names[side]} gets</span>
          <span className="text-right sm:order-last">
            {formatPoints(value)} points
          </span>
          <span
            aria-hidden="true"
            className="col-span-2 h-3 overflow-hidden rounded-full bg-current/15 sm:col-span-1"
          >
            <span
              className={`block h-full rounded-full bg-current ${value === larger ? "" : "opacity-60"}`}
              style={{ width: `${(value / larger) * 100}%` }}
            />
          </span>
        </div>
      ))}
    </figure>
  );
}

/**
 * A driver in words. The API doesn't know who the teams are and writes "Team A", so the two
 * market reasons that name a team are written here, from the same numbers.
 */
function driverText(
  driver: Driver,
  evaluation: TradeEvaluation,
  names: TeamNames,
): string {
  const { kind, side, amount, label } = driver;
  if (side === null) return label;
  if (kind === "value_gap") {
    return `${names[side]} gets ${formatPoints(amount)} more value points (${formatPercent(evaluation.margin_share)} of the larger side)`;
  }
  if (kind === "depth_adjustment") {
    const { players } = side === "a" ? evaluation.side_a : evaluation.side_b;
    return `The ${players.length} players ${names[side]} gets are discounted by ${formatPoints(amount)} points because extra players compete for starting spots`;
  }
  return label;
}

function Drivers({
  drivers,
  evaluation,
  names,
}: {
  drivers: Driver[];
  evaluation: TradeEvaluation;
  names: TeamNames;
}) {
  const headingId = useId();
  if (drivers.length === 0) return null;

  return (
    <section
      aria-labelledby={headingId}
      className={`${PANEL_CLASSES} p-5 sm:p-6`}
    >
      <h3 id={headingId} className="text-lg font-semibold text-ink">
        Why
      </h3>
      <ul className="mt-4 space-y-4">
        {drivers.map((driver, index) => (
          <li
            // Drivers have no id; kind + side is unique within one verdict.
            key={`${driver.kind}-${driver.side ?? "none"}-${index}`}
            className="flex flex-col items-start gap-1.5"
          >
            <DriverChip driver={driver} names={names} />
            <span className="text-sm text-pretty wrap-anywhere text-ink">
              {driverText(driver, evaluation, names)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Value gaps (who comes out ahead), depth discounts (an adjustment), and, for a trade inside
 * a league, lineup changes and forced roster drops each get their own chip.
 */
function DriverChip({ driver, names }: { driver: Driver; names: TeamNames }) {
  if (driver.kind === "value_gap") {
    return (
      <Chip tone="info">
        <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3">
          <rect
            x="1.5"
            y="1.5"
            width="3.5"
            height="9"
            rx="1"
            fill="currentColor"
          />
          <rect
            x="7"
            y="5"
            width="3.5"
            height="5.5"
            rx="1"
            fill="currentColor"
          />
        </svg>
        Value gap {formatPoints(driver.amount)}
      </Chip>
    );
  }
  const team = driver.side !== null ? ` · ${names[driver.side]}` : "";
  if (driver.kind === "lineup_change") {
    // A lineup can get worse, so the sign is printed either way (never colour alone).
    const sign = driver.amount > 0 ? "+" : driver.amount < 0 ? "−" : "";
    return (
      <Chip
        tone={
          driver.amount > 0 ? "rise" : driver.amount < 0 ? "fall" : "neutral"
        }
      >
        {`Lineup${team} ${sign}${formatPoints(Math.abs(driver.amount))} pts/wk`}
      </Chip>
    );
  }
  if (driver.kind === "roster_drop") {
    return <Chip tone="neutral">{`Roster drop${team}`}</Chip>;
  }
  return (
    <Chip tone="neutral">
      <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3">
        <path
          d="M2 3h8M2 6h5.5M2 9h3"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.5"
        />
      </svg>
      {`Depth discount −${formatPoints(driver.amount)}`}
    </Chip>
  );
}

function SideTable({
  side,
  names,
  values,
}: {
  side: TradeSide;
  names: TeamNames;
  values: SideValues;
}) {
  const week = values.players[0]?.this_week.week;
  return (
    <div className={`${PANEL_CLASSES} p-5 sm:p-6`}>
      <table className="w-full text-sm">
        <caption className="mb-3 text-left text-lg font-semibold text-ink">
          <TeamGives side={side} names={names} />
        </caption>
        <thead>
          <tr className="border-b border-rule text-xs text-ink-muted">
            <th scope="col" className="py-2 text-left font-medium">
              Player
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-medium">
              {week === undefined ? "This week" : `Week ${week}`}
              <span className="sr-only"> projected points</span>
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-medium">
              Rest of season
              <span className="sr-only"> expected points</span>
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-medium">
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {/* A league trade can be one-sided: this team gives nobody. */}
          {values.players.length === 0 ? (
            <tr className="border-b border-rule">
              <td colSpan={4} className="py-3 text-ink-muted">
                No players
              </td>
            </tr>
          ) : null}
          {values.players.map((player) => (
            <tr key={player.player_id} className="border-b border-rule">
              <th scope="row" className="py-3 text-left font-normal">
                <span className="flex items-center gap-3">
                  <PositionBadge position={player.position} />
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">
                      {player.name}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {player.team ?? "Free agent"}
                      {player.position_rank !== null
                        ? ` · ${player.position}${player.position_rank}`
                        : ""}
                      {player.overall_rank !== null
                        ? ` · #${player.overall_rank} overall`
                        : ""}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {describeForm(player.form)}
                    </span>
                  </span>
                </span>
              </th>
              {hasNoProjection(player) ? (
                <td colSpan={3} className="py-3 pl-2 text-right text-ink-muted">
                  {NO_PROJECTION}
                </td>
              ) : (
                <>
                  <td className="py-3 pl-2 text-right text-ink">
                    <ThisWeek week={player.this_week} />
                  </td>
                  <td className="py-3 pl-2 text-right text-ink-muted">
                    {formatPoints(player.ros_points)}
                  </td>
                  <td className="py-3 pl-2 text-right font-semibold text-ink">
                    {formatPoints(player.value)}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th
              scope="row"
              colSpan={3}
              className="pt-3 text-left font-normal text-ink-muted"
            >
              Added up
            </th>
            <td className="pt-3 pl-2 text-right text-ink-muted">
              {formatPoints(values.raw_total)}
            </td>
          </tr>
          <tr>
            <th
              scope="row"
              colSpan={3}
              className="pt-1 text-left font-semibold wrap-anywhere"
            >
              Worth to {names[OTHER_SIDE[side]]}
            </th>
            <td className="pt-1 pl-2 text-right font-semibold">
              {formatPoints(values.adjusted_total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

import Link from "next/link";
import { useId, type ReactNode } from "react";

import { impactScale, LineupImpact } from "@/components/league/lineup-impact";
import {
  describeForm,
  hasNoProjection,
  NO_PROJECTION,
  formatWeeks,
} from "@/components/rankings/format";
import { ThisWeek } from "@/components/rankings/this-week";
import { PositionBadge } from "@/components/ui/position-badge";
import { PANEL_CLASSES, TEXT_LINK_CLASSES } from "@/components/ui/styles";

import {
  adviceFor,
  decidingFacts,
  type TradeAnswer,
  type Voice,
} from "./answer-words";
import { givenBy } from "./evaluate-trade";
import type { Answered } from "./live-answer";
import { formatPoints, formatSnapshotDate } from "./number-format";
import { PlayerContextSection, sleeperStatus } from "./player-context";
import { TeamGives } from "./team-badge";
import { OTHER_SIDE, type TeamNames, type TradeSide } from "./trade-rules";

type SideValues = Answered["evaluation"]["side_a"];

/** How each method gets its values, in plain English. */
const METHOD_DESCRIPTION: Record<TradeAnswer["method"], string> = {
  model:
    "Value is the fantasy points our trained model expects from a player over the weeks shown, above a free agent in this format. It learned from past seasons, and we check it against real trades.",
  backup:
    "Value is the fantasy points a player should score over the rest of the season, above a free agent in this format. It mixes projections with what the player has really scored.",
};

/**
 * The full answer behind the arrow: should you do it, what it does to each lineup, what
 * decides it, and every number that went in. It reads the same live answer as the arrow, so
 * the two can't disagree. `syncOffer` stands in for the lineups while no league is synced.
 */
export function TradeDetails({
  answered: { evaluation, impacts },
  answer,
  voice,
  stale = false,
  syncOffer,
}: {
  answered: Answered;
  answer: TradeAnswer;
  voice: Voice;
  stale?: boolean;
  syncOffer?: ReactNode;
}) {
  const headingId = useId();
  const { names } = voice;
  const advice = adviceFor(answer, impacts?.a ?? null, voice);
  const facts = [
    ...decidingFacts(answer, evaluation, voice),
    ...injuryFlags(evaluation),
  ];
  const traded = [
    ...evaluation.side_a.players,
    ...evaluation.side_b.players,
  ].map((player) => player.player_id);
  const unprojected = [
    ...evaluation.side_a.players,
    ...evaluation.side_b.players,
  ].some(hasNoProjection);

  return (
    <article
      aria-labelledby={headingId}
      className={`space-y-4 transition-opacity duration-200 ${stale ? "opacity-55" : ""}`}
    >
      <div className={`${PANEL_CLASSES} p-5 sm:p-8`}>
        <h2
          id={headingId}
          className="text-3xl leading-tight font-bold text-balance wrap-anywhere text-ink sm:text-4xl"
        >
          {advice.headline}
        </h2>
        <p className="mt-2 max-w-prose text-lg text-pretty text-ink">
          {advice.reason}
        </p>
        {syncOffer}
        {facts.length > 0 ? (
          <>
            <h3 className="mt-6 font-semibold text-ink">What decides it</h3>
            <ul className="mt-2 max-w-prose list-disc space-y-1.5 pl-5 text-pretty text-ink marker:text-ink-faint">
              {facts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          </>
        ) : null}
      </div>

      {impacts !== null ? (
        <div className="grid items-start gap-4 md:grid-cols-2">
          {(["a", "b"] as const).map((side) => (
            <LineupImpact
              key={side}
              impact={impacts[side]}
              teamName={
                voice.yours && side === "a"
                  ? "Your lineup"
                  : `${names[side]}’s lineup`
              }
              traded={traded}
              scale={impactScale(impacts.a, impacts.b)}
            />
          ))}
        </div>
      ) : null}

      <div className="grid items-start gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((side) => (
          <SideTable
            key={side}
            side={side}
            names={names}
            values={givenBy(evaluation, side)}
            answer={answer}
          />
        ))}
      </div>

      {unprojected ? (
        <p className="max-w-prose text-sm text-pretty text-ink-muted">
          &ldquo;No projection&rdquo; means nobody has projected that player,
          not that they are worthless: they may be injured, or be a kicker or
          defense.
        </p>
      ) : null}

      <PlayerContextSection evaluation={evaluation} names={names} />

      <p className="max-w-prose pt-2 text-sm text-pretty text-ink-muted">
        {METHOD_DESCRIPTION[answer.method]} Covers{" "}
        {formatWeeks(answer.from_week, answer.through_week)} of {answer.season}.
        Projections as of{" "}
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

/** Anyone in the trade with an injury tag: the first thing to check before saying yes. */
function injuryFlags(evaluation: Answered["evaluation"]): string[] {
  const players = [...evaluation.side_a.players, ...evaluation.side_b.players];
  return evaluation.player_context.flatMap((entry) => {
    const status = sleeperStatus(entry.availability);
    const player = players.find((p) => p.player_id === entry.player_id);
    return status === null || player === undefined
      ? []
      : [`${player.name} is listed as: ${status}.`];
  });
}

/**
 * What one team gives, player by player. The value column is the answer's own value, so it
 * adds up to the number beside the arrow.
 */
function SideTable({
  side,
  names,
  values,
  answer,
}: {
  side: TradeSide;
  names: TeamNames;
  values: SideValues;
  answer: TradeAnswer;
}) {
  const week = values.players[0]?.this_week.week;
  const worth = new Map(answer.players.map((p) => [p.player_id, p.value]));
  const sum = values.players.reduce(
    (total, player) => total + (worth.get(player.player_id) ?? 0),
    0,
  );
  const receiver = OTHER_SIDE[side];
  const counted = receiver === "a" ? answer.value_a : answer.value_b;
  // The projections' method marks extra players down, so there the two totals differ.
  const discounted = Math.abs(sum - counted) >= 0.05;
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
              <span className="sr-only"> projected points</span>
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-medium">
              Value
            </th>
          </tr>
        </thead>
        <tbody>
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
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {describeForm(player.form)}
                    </span>
                  </span>
                </span>
              </th>
              {hasNoProjection(player) ? (
                <td colSpan={2} className="py-3 pl-2 text-right text-ink-muted">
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
                </>
              )}
              <td className="py-3 pl-2 text-right font-semibold text-ink">
                {formatPoints(worth.get(player.player_id) ?? 0)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {discounted ? (
            <tr>
              <th
                scope="row"
                colSpan={3}
                className="pt-3 text-left font-normal text-ink-muted"
              >
                Added up
              </th>
              <td className="pt-3 pl-2 text-right text-ink-muted">
                {formatPoints(sum)}
              </td>
            </tr>
          ) : null}
          <tr>
            <th
              scope="row"
              colSpan={3}
              className="pt-3 text-left font-semibold wrap-anywhere"
            >
              Worth to {names[receiver]}
            </th>
            <td className="pt-3 pl-2 text-right font-semibold">
              {formatPoints(counted)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

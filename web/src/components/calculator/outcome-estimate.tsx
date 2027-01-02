import Link from "next/link";
import { useId } from "react";

import { hasNoProjection } from "@/components/rankings/format";
import { Chip } from "@/components/ui/chip";
import { PANEL_CLASSES, TEXT_LINK_CLASSES } from "@/components/ui/styles";

import type { TradeEvaluation } from "./evaluate-trade";
import { formatPoints } from "./number-format";
import { TEAM_NAME, type TeamNames, type TradeSide } from "./trade-rules";

type Outcome = TradeEvaluation["outcome_estimate"];

/** Below this the model barely prefers a side, so no side is named as the likely winner. */
const COIN_FLIP_BELOW = 0.55;

/** Whole percents: the model isn't precise to a decimal, and it is never certain. */
function formatChance(chance: number): string {
  return `${Math.min(99, Math.round(chance * 100))}%`;
}

/**
 * The trained model's second opinion on a trade, next to the formula's verdict and labelled
 * experimental. It says so when the two disagree, and says why when there is no estimate.
 */
export function OutcomeEstimate({
  evaluation,
  names = TEAM_NAME,
}: {
  evaluation: TradeEvaluation;
  names?: TeamNames;
}) {
  const headingId = useId();
  const outcome = evaluation.outcome_estimate;

  return (
    <section
      aria-labelledby={headingId}
      className={`${PANEL_CLASSES} p-5 sm:p-6`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 id={headingId} className="text-lg font-semibold text-ink">
          What the trained model thinks
        </h3>
        <Chip tone="info">Experimental</Chip>
      </div>
      <Estimate evaluation={evaluation} outcome={outcome} names={names} />
    </section>
  );
}

function Estimate({
  evaluation,
  outcome,
  names,
}: {
  evaluation: TradeEvaluation;
  outcome: Outcome;
  names: TeamNames;
}) {
  const {
    win_probability_a: chanceA,
    expected_a: expectedA,
    expected_b: expectedB,
  } = outcome;
  if (chanceA == null || expectedA == null || expectedB == null) {
    return (
      <p className="mt-3 max-w-prose text-sm text-pretty text-ink-muted">
        {whyNoEstimate(evaluation, outcome)}
      </p>
    );
  }

  const favorite: TradeSide = chanceA >= 0.5 ? "a" : "b";
  const chance = Math.max(chanceA, 1 - chanceA);
  const coinFlip = chance < COIN_FLIP_BELOW;
  const disagrees =
    !coinFlip &&
    evaluation.verdict !== "even" &&
    evaluation.verdict !== favorite;
  const unprojected = [
    ...evaluation.side_a.players,
    ...evaluation.side_b.players,
  ]
    .filter(hasNoProjection)
    .map((player) => player.name);

  return (
    <>
      <p className="mt-3 text-xl font-semibold text-balance wrap-anywhere text-ink">
        {coinFlip
          ? "Close to a coin flip"
          : `${names[favorite]} is ${formatChance(chance)} likely to come out ahead`}
      </p>
      <p className="mt-2 max-w-prose text-sm text-pretty text-ink-muted">
        {coinFlip
          ? `It gives ${names[favorite]} a ${formatChance(chance)} chance. `
          : null}
        Expected points above a free agent, weeks {outcome.from_week} to{" "}
        {outcome.through_week}: {names.a} gets{" "}
        <span className="font-semibold text-ink">
          {formatPoints(expectedA)}
        </span>
        , {names.b} gets{" "}
        <span className="font-semibold text-ink">
          {formatPoints(expectedB)}
        </span>
        .
      </p>
      {disagrees ? (
        <p className="mt-2 max-w-prose text-sm font-medium text-pretty text-ink">
          This disagrees with the verdict above.
          {unprojected.length === 0
            ? " The verdict mixes projections with points scored; this model ignores projections and uses what players have done so far and the games they tend to miss."
            : null}
        </p>
      ) : null}
      {unprojected.length > 0 ? (
        <p className="mt-2 max-w-prose text-sm text-pretty text-ink">
          Be careful with this one: there&apos;s no projection for{" "}
          {listNames(unprojected)}, often because of an injury. The verdict
          counts that as 0, but this model goes by past games and may not know
          about it.
        </p>
      ) : null}
      <p className="mt-2 max-w-prose text-sm text-pretty text-ink-muted">
        On 2026 trades it hadn&apos;t seen, this kind of model picked the better
        side about 60% of the time; comparing season averages got 57%. It
        doesn&apos;t change the verdict.{" "}
        <Link href="/methodology#trained-model" className={TEXT_LINK_CLASSES}>
          How it was tested
        </Link>
      </p>
    </>
  );
}

function listNames(names: string[]): string {
  return new Intl.ListFormat("en").format(names);
}

function whyNoEstimate(evaluation: TradeEvaluation, outcome: Outcome): string {
  if (outcome.state === "no_data") {
    return `No estimate: the model has no predictions for week ${outcome.from_week}.`;
  }
  const missing = new Set(outcome.missing_player_ids);
  const names = [...evaluation.side_a.players, ...evaluation.side_b.players]
    .filter((player) => missing.has(player.player_id))
    .map((player) => player.name);
  return `No estimate: the model doesn't cover ${listNames(names)}. It leaves out kickers, defenses and players with no stats or roster entry to learn from.`;
}

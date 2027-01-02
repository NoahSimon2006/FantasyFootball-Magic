// The trade answer in words and as an arrow position. Pure, so every sentence the page can
// say is tested without rendering.
import type { LineupImpactOut } from "@/components/league/types";

import type { TradeEvaluation } from "./evaluate-trade";
import type { TeamNames, TradeSide } from "./trade-rules";

export type TradeAnswer = NonNullable<TradeEvaluation["answer"]>;

/** Who the words are for. `yours`: Team A is the visitor's own team, so the page says "you". */
export interface Voice {
  names: TeamNames;
  yours: boolean;
}

const LIST = new Intl.ListFormat("en-US", {
  style: "long",
  type: "conjunction",
});
export const listOf = (names: readonly string[]): string => LIST.format(names);

/** The model's best 2026 calls were about 85% sure, so that fills the arrow's track. */
const FULL_SWING_CONFIDENCE = 0.85;
/** Without a percentage, one side being worth half the other fills it. */
const FULL_SWING_SHARE = 0.5;
/** The smallest lean that still reads as pointing somewhere. */
const MIN_SWING = 0.08;
/** Keeps the marker inside the track. */
const MAX_SWING = 0.92;

/**
 * Where the arrow sits: -1 (Team A is winning, far left) to 1 (Team B, far right). It follows
 * the confidence when there is one, so the arrow can't swing hard on a coin flip; that
 * percentage is itself worked out from the gap in value.
 */
export function arrowPosition(answer: TradeAnswer): number {
  if (answer.winner === null) return 0;
  const larger = Math.max(answer.value_a, answer.value_b);
  const strength =
    answer.confidence !== null
      ? (answer.confidence - 0.5) / (FULL_SWING_CONFIDENCE - 0.5)
      : larger > 0
        ? Math.abs(answer.value_a - answer.value_b) / larger / FULL_SWING_SHARE
        : 0;
  const swing = Math.max(MIN_SWING, Math.min(1, strength) * MAX_SWING);
  return answer.winner === "a" ? -swing : swing;
}

export function answerHeadline(
  answer: TradeAnswer,
  { names, yours }: Voice,
): string {
  if (answer.winner === null) {
    return answer.value_a === 0 && answer.value_b === 0
      ? "Nothing to compare"
      : "Dead even";
  }
  if (yours) {
    return answer.winner === "a" ? "You’re winning" : "They’re winning";
  }
  return `${names[answer.winner]} is winning`;
}

const percentOf = (confidence: number) => Math.round(confidence * 100);

/** Under this many percent the page says plainly that it is close to a guess. */
const COIN_FLIP_BELOW = 55;

export function isCoinFlip(answer: TradeAnswer): boolean {
  return (
    answer.confidence !== null && percentOf(answer.confidence) < COIN_FLIP_BELOW
  );
}

/** Sides closer than this share of the larger one are close; the projections verdict's band. */
const CLOSE_SHARE = 0.05;

/** "62% sure". Without a tested percentage: null, or that it is close when it is. */
export function confidenceText(answer: TradeAnswer): string | null {
  if (answer.winner === null) return null;
  if (answer.confidence === null) {
    const larger = Math.max(answer.value_a, answer.value_b);
    return Math.abs(answer.value_a - answer.value_b) < larger * CLOSE_SHARE
      ? "But only just: it’s nearly even"
      : null;
  }
  const percent = percentOf(answer.confidence);
  return isCoinFlip(answer)
    ? `Basically a coin flip (${percent}%)`
    : `${percent}% sure`;
}

/** Player names by id, from the players in the evaluation. */
export function playerNames(evaluation: TradeEvaluation): Map<string, string> {
  return new Map(
    [...evaluation.side_a.players, ...evaluation.side_b.players].map(
      (player) => [player.player_id, player.name],
    ),
  );
}

function namesOf(ids: readonly string[], evaluation: TradeEvaluation): string {
  const names = playerNames(evaluation);
  return listOf(ids.map((id) => names.get(id) ?? "a player"));
}

/** Why there is no percentage, when the projections answered instead of the trained model. */
export function backupText(
  answer: TradeAnswer,
  evaluation: TradeEvaluation,
): string | null {
  switch (answer.backup_reason) {
    case null:
      return null;
    case "week_not_covered":
      return `No percentage for week ${answer.from_week}: we’ve only tested ours for weeks 2 to 16. This answer comes from projections alone.`;
    case "player_not_covered":
      return `No percentage: our tested model doesn’t know ${namesOf(answer.backup_player_ids, evaluation)} yet. This answer comes from projections alone.`;
    case "injured_since":
      return `No percentage: ${namesOf(answer.backup_player_ids, evaluation)} got hurt after our tested model last ran. This answer comes from projections alone.`;
  }
}

export function notCountedText(
  answer: TradeAnswer,
  evaluation: TradeEvaluation,
): string | null {
  const { not_counted: ids } = answer;
  if (ids.length === 0) return null;
  return `${namesOf(ids, evaluation)} ${ids.length === 1 ? "counts" : "count"} as 0. We only value quarterbacks, running backs, receivers and tight ends.`;
}

/** One sentence for screen readers when an answer arrives. */
export function answerSentence(answer: TradeAnswer, voice: Voice): string {
  const confidence = confidenceText(answer);
  const headline = answerHeadline(answer, voice);
  return confidence === null ? `${headline}.` : `${headline}. ${confidence}.`;
}

export interface Advice {
  headline: string;
  reason: string;
}

/** Lineup changes smaller than this print as 0.0, so they count as no change. */
const LINEUP_NOISE = 0.05;

const points = (change: number) =>
  `${Math.abs(change).toFixed(1)} points a week`;

/**
 * Should the visitor make this trade? Value decides, because that is the part tested on real
 * trades. Their lineup is the other half of the first sentence, and when the two disagree
 * the sentence leads with the disagreement.
 */
export function adviceFor(
  answer: TradeAnswer,
  impact: LineupImpactOut | null,
  { names, yours }: Voice,
): Advice {
  const { winner } = answer;
  const who = yours ? "You" : names.a;
  const verb = (you: string, they: string) => (yours ? you : they);
  const lineup = yours ? "your starting lineup" : "their starting lineup";
  const change = impact?.change ?? null;

  const headline =
    winner === null
      ? "No reason to do it"
      : winner === "a"
        ? verb("Yes, make this trade", `Yes for ${names.a}`)
        : verb("No, pass on this one", `No for ${names.a}`);

  const value =
    winner === null
      ? "Both sides are worth the same"
      : winner === "a"
        ? `${who} ${verb("win", "wins")} on value`
        : `${who} ${verb("lose", "loses")} on value`;

  if (change === null) return { headline, reason: `${value}.` };
  if (Math.abs(change) < LINEUP_NOISE) {
    return {
      headline,
      reason: `${value}, and ${lineup} scores the same as before.`,
    };
  }
  const better = change > 0;
  const disagrees = winner !== null && better !== (winner === "a");
  return {
    headline,
    reason: `${value}, ${disagrees || winner === null ? "but" : "and"} ${lineup} gets ${points(change)} ${better ? "better" : "worse"}.`,
  };
}

/** The side whose players matter most to the answer: what the winner receives. */
export function playersReceivedBy(
  side: TradeSide,
  evaluation: TradeEvaluation,
): TradeEvaluation["side_a"]["players"] {
  return side === "a" ? evaluation.side_a.players : evaluation.side_b.players;
}

/** The one or two things the answer rests on, in plain sentences. */
export function decidingFacts(
  answer: TradeAnswer,
  evaluation: TradeEvaluation,
  { names, yours }: Voice,
): string[] {
  const facts: string[] = [];
  const name = playerNames(evaluation);
  const [best] = [...answer.players].sort((a, b) => b.value - a.value);
  if (best !== undefined && best.value > 0) {
    const toA = evaluation.side_a.players.some(
      (player) => player.player_id === best.player_id,
    );
    const receiver = toA
      ? yours
        ? "you get"
        : `${names.a} gets`
      : yours
        ? "they get"
        : `${names.b} gets`;
    facts.push(
      `${receiver[0]?.toUpperCase()}${receiver.slice(1)} the most valuable player in the trade, ${name.get(best.player_id) ?? "a player"}.`,
    );
  }

  const { winner } = answer;
  // With one player on the winning side the answer always hinges on him: not worth saying.
  if (
    winner !== null &&
    playersReceivedBy(winner, evaluation).length > 1 &&
    !isCoinFlip(answer)
  ) {
    const hinges = answer.hinges_on.map((id) => name.get(id) ?? "a player");
    facts.push(
      hinges.length === 0
        ? "No single player going bust would flip the answer."
        : hinges.length === 1
          ? `It hinges on ${hinges[0]}. If that player gets hurt and doesn’t score again, the other side wins.`
          : `It hinges on ${listOf(hinges)}. If any one of them gets hurt and doesn’t score again, the other side wins.`,
    );
  }

  const depth = evaluation.drivers.filter(
    (driver) => driver.kind === "depth_adjustment" && driver.side !== null,
  );
  // The discount belongs to the projections' method, so it only explains the backup answer.
  if (answer.method === "backup") {
    for (const { side, amount } of depth) {
      if (side === null) continue;
      const count = playersReceivedBy(side, evaluation).length;
      facts.push(
        `The ${count} players ${yours && side === "a" ? "you get" : `${names[side]} gets`} are marked down ${amount.toFixed(1)} points together, because extra players compete for starting spots.`,
      );
    }
  }
  return facts;
}

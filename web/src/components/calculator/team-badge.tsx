import { TEAM_NAME, type TeamNames, type TradeSide } from "./trade-rules";

const LETTER: Record<TradeSide, string> = { a: "A", b: "B" };

/** The team's letter in a small square. Decorative: the team's name is always beside it. */
export function TeamBadge({ side }: { side: TradeSide }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-7 shrink-0 place-items-center rounded-lg bg-ink text-sm font-bold text-paper"
    >
      {LETTER[side]}
    </span>
  );
}

/**
 * "Team A gives", after its letter. A real name gets no letter: nothing else on that page
 * calls the team A or B.
 */
export function TeamGives({
  side,
  names,
}: {
  side: TradeSide;
  names: TeamNames;
}) {
  return (
    <span className="flex items-center gap-2.5">
      {names[side] === TEAM_NAME[side] ? <TeamBadge side={side} /> : null}
      <span className="min-w-0 wrap-anywhere">{names[side]} gives</span>
    </span>
  );
}

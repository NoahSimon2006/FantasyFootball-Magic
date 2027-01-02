import type { components } from "@/lib/api/schema";

import { formatPoints } from "./format";

type ThisWeek = components["schemas"]["ThisWeekOut"];

/**
 * One player's projection for the current week, with the opponent underneath. The opponent is
 * only named: nothing here measures whether the matchup is easy or hard.
 */
export function ThisWeek({ week }: { week: ThisWeek }) {
  if (week.status === "bye") return <>Bye</>;
  if (week.status === "not_projected") {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">No projection this week</span>
      </>
    );
  }
  return (
    <>
      {formatPoints(week.points)}
      {week.opponent ? (
        <span className="block text-xs whitespace-nowrap text-ink-muted">
          <span aria-hidden="true">opp. </span>
          <span className="sr-only"> against </span>
          {week.opponent}
        </span>
      ) : null}
    </>
  );
}

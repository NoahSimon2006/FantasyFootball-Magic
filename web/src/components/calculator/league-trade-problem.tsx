import type { LeagueTradeProblem } from "@/components/league/evaluate-league-trade";
import { ACTION_CLASSES, PANEL_CLASSES } from "@/components/ui/styles";

const ROSTERS_MOVED = new Set(["PLAYER_NOT_ON_ROSTER", "ROSTER_NOT_FOUND"]);

/** Why a trade between two synced rosters has no answer, and what to do about it. */
export function LeagueTradeProblemPanel({
  problem,
  onRetry,
  onRefreshLeague,
}: {
  problem: LeagueTradeProblem;
  onRetry: () => void;
  onRefreshLeague?: () => void;
}) {
  // Here the rosters can be read again in place, so the trade doesn't have to be rebuilt.
  const canRefresh =
    onRefreshLeague !== undefined && ROSTERS_MOVED.has(problem.code ?? "");
  return (
    <div role="alert" className={`${PANEL_CLASSES} p-6`}>
      <p className="text-xl font-semibold text-ink">{problem.title}</p>
      <p className="mt-2 max-w-prose text-pretty text-ink-muted">
        {canRefresh
          ? "A player in this trade has moved since the rosters loaded, probably through waivers or another trade. Refresh the rosters to carry on."
          : problem.body}
      </p>
      {canRefresh || problem.retry ? (
        <button
          type="button"
          onClick={canRefresh ? onRefreshLeague : onRetry}
          className={`${ACTION_CLASSES} mt-6`}
        >
          {canRefresh ? "Refresh rosters" : "Try again"}
        </button>
      ) : null}
      {problem.code !== undefined && !canRefresh ? (
        <p className="mt-3 text-xs text-ink-faint">Error code {problem.code}</p>
      ) : null}
    </div>
  );
}

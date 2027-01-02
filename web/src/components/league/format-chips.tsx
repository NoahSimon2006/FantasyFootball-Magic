import type { LeagueFormat } from "./types";

/** "PPR", "Half PPR", "Standard"; an unusual value is shown as the number it is. */
function scoringLabel(ppr: number): string {
  if (ppr === 1) return "PPR";
  if (ppr === 0.5) return "Half PPR";
  if (ppr === 0) return "Standard";
  return `${ppr} PPR`;
}

/** A league's format as short labels: ["12 teams", "PPR", "Superflex"]. */
export function formatLabels(format: LeagueFormat): string[] {
  return [
    `${format.teams} teams`,
    scoringLabel(format.ppr),
    format.superflex ? "Superflex" : "1QB",
  ];
}

/** The format as a row of small flat tags, read as a list. */
export function FormatChips({ format }: { format: LeagueFormat }) {
  return (
    <ul aria-label="Format" className="flex flex-wrap gap-1.5">
      {formatLabels(format).map((label) => (
        <li
          key={label}
          className="rounded-md bg-well px-2 py-1 text-xs font-medium whitespace-nowrap text-ink-muted"
        >
          {label}
        </li>
      ))}
    </ul>
  );
}

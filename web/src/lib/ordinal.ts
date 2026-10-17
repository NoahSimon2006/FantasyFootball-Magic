// League ranks are shown as ordinals ("3rd of 12"), with a "T-" prefix when teams tie.

/**
 * `ordinal(3) === "3rd"`, `ordinal(3, true) === "T-3rd"`. English suffixes, including the
 * teens (11th, 12th, 13th, 111th). A value that isn't a non-negative integer can't be a
 * rank, so it comes back as plain text rather than a misleading suffix.
 */
export function ordinal(rank: number, tied = false): string {
  if (!Number.isInteger(rank) || rank < 0) return String(rank);
  return `${tied ? "T-" : ""}${rank}${suffix(rank)}`;
}

function suffix(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return "th";
  switch (n % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

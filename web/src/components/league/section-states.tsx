// Loading and failure states for the sections that stream in under a loaded team page
// (trade targets, waivers). Each stays inside its section so one slow or failed list never
// takes the rest of the page with it.
import type { SectionProblem } from "./section-problem";

import { TEXT_LINK_CLASSES } from "./styles";

const BLOCK = "rounded-xs bg-well motion-safe:animate-pulse";

/** Row-shaped placeholders for a ruled list, announced once as a status. */
export function ListSkeleton({
  label,
  rows = 3,
}: {
  label: string;
  rows?: number;
}) {
  return (
    <div role="status" className="mt-4">
      <span className="sr-only">{label}</span>
      <ul aria-hidden="true" className="border-y border-rule">
        {Array.from({ length: rows }, (_, row) => (
          <li key={row} className="border-t border-rule py-4 first:border-t-0">
            <div className={`${BLOCK} h-5 w-56 max-w-full`} />
            <div className={`${BLOCK} mt-2 h-4 w-72 max-w-full`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A section's failure: the cause, a retry link when it can help, and any code. */
export function SectionProblemView({
  problem,
  retryHref,
}: {
  problem: SectionProblem;
  retryHref: string;
}) {
  return (
    <div className="mt-4 border-y border-rule py-5">
      <p className="font-semibold text-ink">{problem.title}</p>
      <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
        {problem.body}
      </p>
      {problem.retry ? (
        // A full page load, so nothing cached in the browser is reused.
        <a
          href={retryHref}
          className={`mt-3 inline-block text-sm font-semibold ${TEXT_LINK_CLASSES}`}
        >
          Try again
        </a>
      ) : null}
      {problem.code ? (
        <p className="mt-3 font-mono text-xs text-ink-faint">
          Error code {problem.code}
        </p>
      ) : null}
    </div>
  );
}

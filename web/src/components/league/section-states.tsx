// Loading and failure states for the sections that stream in under a loaded team page
// (trade targets, waivers). Each stays inside its section so one slow or failed list never
// takes the rest of the page with it.
import type { SectionProblem } from "./section-problem";

import {
  MESSAGE_CLASSES,
  PANEL_LIST_CLASSES,
  PANEL_ROW_CLASSES,
  SKELETON_CLASSES,
  TEXT_LINK_CLASSES,
} from "@/components/ui/styles";

/** Row-shaped placeholders for a list, announced once as a status. */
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
      <ul aria-hidden="true" className={PANEL_LIST_CLASSES}>
        {Array.from({ length: rows }, (_, row) => (
          <li key={row} className={PANEL_ROW_CLASSES}>
            <div className={`${SKELETON_CLASSES} h-5 w-56 max-w-full`} />
            <div className={`${SKELETON_CLASSES} mt-2 h-4 w-72 max-w-full`} />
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
    <div className={`${MESSAGE_CLASSES} mt-4`}>
      <p className="font-semibold text-ink">{problem.title}</p>
      <p className="mt-1 max-w-prose">{problem.body}</p>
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
        <p className="mt-3 text-xs text-ink-faint">Error code {problem.code}</p>
      ) : null}
    </div>
  );
}

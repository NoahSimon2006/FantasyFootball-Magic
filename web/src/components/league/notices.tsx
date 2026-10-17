import { LABEL_CLASSES } from "./styles";
import type { Notice } from "./types";

/**
 * What the analysis can't account for in this league (custom scoring, unvalued kickers, a
 * keeper league...), as a ruled list above the charts. Never a modal: the numbers below
 * are still useful, and the caveats stay visible next to them. Renders nothing when empty.
 */
export function Notices({ notices }: { notices: readonly Notice[] }) {
  if (notices.length === 0) return null;
  return (
    <section aria-labelledby="league-notices-title">
      <h2 id="league-notices-title" className={LABEL_CLASSES}>
        Notes on this league
      </h2>
      <ul className="mt-2 border-y border-rule">
        {notices.map((notice) => (
          <li
            key={`${notice.code}:${notice.message}`}
            className="border-t border-rule py-2.5 text-sm text-pretty text-ink first:border-t-0"
          >
            {notice.message}
          </li>
        ))}
      </ul>
    </section>
  );
}

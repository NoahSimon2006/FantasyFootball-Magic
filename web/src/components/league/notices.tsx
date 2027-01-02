import { Callout } from "@/components/ui/callout";
import { LABEL_CLASSES } from "@/components/ui/styles";
import type { Notice } from "./types";

/**
 * What the analysis can't account for in this league (custom scoring, unvalued kickers, a
 * keeper league...), as notes above the charts. Never a modal: the numbers below
 * are still useful, and the caveats stay visible next to them. Renders nothing when empty.
 */
export function Notices({ notices }: { notices: readonly Notice[] }) {
  if (notices.length === 0) return null;
  return (
    <section aria-labelledby="league-notices-title">
      <h2 id="league-notices-title" className={LABEL_CLASSES}>
        Notes on this league
      </h2>
      <div className="mt-2">
        <Callout>
          <ul className="space-y-1">
            {notices.map((notice) => (
              <li key={`${notice.code}:${notice.message}`}>{notice.message}</li>
            ))}
          </ul>
        </Callout>
      </div>
    </section>
  );
}

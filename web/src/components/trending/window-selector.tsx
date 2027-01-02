import Link from "next/link";

import { hrefWith, type SearchParams } from "@/components/rankings/href";
import {
  LABEL_CLASSES,
  SEGMENT_CLASSES,
  SEGMENT_CURRENT_CLASSES,
  SEGMENT_IDLE_CLASSES,
  SEGMENTED_CLASSES,
} from "@/components/ui/styles";

import { DEFAULT_WINDOW, TRENDING_WINDOWS, type TrendingWindow } from "./types";

/** "7 days / 14 days" as links that keep the league format and any other params. */
export function WindowSelector({
  search,
  current,
}: {
  search: SearchParams;
  current: TrendingWindow;
}) {
  return (
    <nav aria-labelledby="window-selector-label">
      <p id="window-selector-label" className={`${LABEL_CLASSES} mb-1`}>
        Window
      </p>
      <ul className={SEGMENTED_CLASSES}>
        {TRENDING_WINDOWS.map((days) => {
          const isCurrent = days === current;
          return (
            <li key={days}>
              <Link
                href={hrefWith("/trending", search, {
                  days: days === DEFAULT_WINDOW ? null : String(days),
                })}
                aria-current={isCurrent ? "true" : undefined}
                className={`${SEGMENT_CLASSES} ${isCurrent ? SEGMENT_CURRENT_CLASSES : SEGMENT_IDLE_CLASSES}`}
              >
                {days} days
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

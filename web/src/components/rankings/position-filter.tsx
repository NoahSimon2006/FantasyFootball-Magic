import Link from "next/link";

import { hrefWith, type SearchParams } from "./href";
import {
  LABEL_CLASSES,
  SEGMENT_CLASSES,
  SEGMENT_CURRENT_CLASSES,
  SEGMENT_IDLE_CLASSES,
  SEGMENTED_CLASSES,
} from "@/components/ui/styles";
import { POSITIONS, type Position } from "./types";

const OPTIONS: readonly { label: string; position: Position | undefined }[] = [
  { label: "All", position: undefined },
  ...POSITIONS.map((position) => ({ label: position, position })),
];

/**
 * All / QB / RB / WR / TE as links, so each filtered view has its own URL. A link keeps the
 * league format and any other params, and drops `offset`: page 3 of everyone is not page 3
 * of the quarterbacks.
 */
export function PositionFilter({
  search,
  current,
}: {
  search: SearchParams;
  current: Position | undefined;
}) {
  return (
    <nav aria-labelledby="position-filter-label">
      <p id="position-filter-label" className={`${LABEL_CLASSES} mb-1`}>
        Position
      </p>
      <ul className={SEGMENTED_CLASSES}>
        {OPTIONS.map(({ label, position }) => {
          const isCurrent = position === current;
          return (
            <li key={label}>
              <Link
                href={hrefWith("/rankings", search, {
                  position: position ?? null,
                  offset: null,
                })}
                aria-current={isCurrent ? "true" : undefined}
                className={`${SEGMENT_CLASSES} ${isCurrent ? SEGMENT_CURRENT_CLASSES : SEGMENT_IDLE_CLASSES}`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

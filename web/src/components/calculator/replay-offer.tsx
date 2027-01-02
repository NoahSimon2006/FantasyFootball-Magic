"use client";

import { useEffect, useState } from "react";

import { Callout } from "@/components/ui/callout";
import { TEXT_LINK_CLASSES } from "@/components/ui/styles";
import type { ApiClient } from "@/lib/api/client";

/** The past week the calculator is answering for. */
export interface ReplayWeek {
  season: number;
  week: number;
}

/**
 * Offered when the trained model doesn't cover this week (before week 2 and after week 16):
 * the same trade, answered as of a midseason week it does cover. Shows nothing until the API
 * says there is such a week.
 */
export function ReplayOffer({
  client,
  onStart,
}: {
  client: ApiClient;
  onStart: (week: ReplayWeek) => void;
}) {
  const [week, setWeek] = useState<ReplayWeek | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    client
      .GET("/api/v1/trades/replay", { signal: controller.signal })
      .then(({ data }) => {
        if (data?.available && data.season != null && data.week != null) {
          setWeek({ season: data.season, week: data.week });
        }
      })
      // An extra, so if it can't load, the page simply goes without it.
      .catch(() => undefined);
    return () => controller.abort();
  }, [client]);

  if (week === null) return null;
  return (
    <Callout>
      Want to see the full model at work?{" "}
      <button
        type="button"
        onClick={() => onStart(week)}
        className={TEXT_LINK_CLASSES}
      >
        See this trade as of week {week.week} of {week.season}
      </button>
      , using only what was known then.
    </Callout>
  );
}

export function ReplayBanner({
  week: { season, week },
  onStop,
}: {
  week: ReplayWeek;
  onStop: () => void;
}) {
  return (
    <Callout>
      <span className="font-semibold">
        Replaying week {week} of {season}.
      </span>{" "}
      Answers use only what was known then, so they aren’t advice for today.{" "}
      <button type="button" onClick={onStop} className={TEXT_LINK_CLASSES}>
        Back to today
      </button>
    </Callout>
  );
}

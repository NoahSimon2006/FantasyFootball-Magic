"use client";

import { useState } from "react";

import { FormatPicker } from "@/components/format-picker";
import type { TradeQuery } from "@/components/league/trade-href";
import { browserApi, type ApiClient } from "@/lib/api/client";
import type { LeagueFormatParams } from "@/lib/league-format";

import { useLeagueSync } from "./league-sync";
import { LeagueSyncBar } from "./league-sync-bar";
import { TradeCalculator } from "./trade-calculator";

/**
 * The calculator page below its header: the league setup, then the trade. The synced league
 * is held here, above the trade, so syncing or disconnecting never resets what was picked.
 */
export function TradeWorkspace({
  format,
  link = null,
  client = browserApi,
}: {
  /** From the URL. Ignored while a league is synced, which has its own format. */
  format: LeagueFormatParams;
  /** The trade in the URL, if there is one. */
  link?: TradeQuery | null;
  client?: ApiClient;
}) {
  const sync = useLeagueSync(client, link);
  // Held in state so the same object reaches the calculator on every render.
  const [shared] = useState(
    link !== null && link.league === undefined
      ? { give: link.give, get: link.get }
      : null,
  );
  return (
    <div className="space-y-6">
      <LeagueSyncBar sync={sync}>
        <FormatPicker format={format} />
      </LeagueSyncBar>
      <TradeCalculator
        format={format}
        league={sync.league}
        shared={shared}
        onSync={sync.open}
        onRefreshLeague={sync.refresh}
        client={client}
      />
    </div>
  );
}

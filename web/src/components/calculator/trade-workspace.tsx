"use client";

import { FormatPicker } from "@/components/format-picker";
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
  client = browserApi,
}: {
  /** From the URL. Ignored while a league is synced, which has its own format. */
  format: LeagueFormatParams;
  client?: ApiClient;
}) {
  const sync = useLeagueSync(client);
  return (
    <div className="space-y-6">
      <LeagueSyncBar sync={sync}>
        <FormatPicker format={format} />
      </LeagueSyncBar>
      <TradeCalculator
        format={format}
        league={sync.league}
        onRefreshLeague={sync.refresh}
        client={client}
      />
    </div>
  );
}

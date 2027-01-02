import { PositionBadge } from "@/components/ui/position-badge";
import type { components } from "@/lib/api/schema";

type PlayerLabel = Pick<
  components["schemas"]["PlayerRef"],
  "name" | "position" | "team"
>;

/**
 * A player as every list shows them: position badge, name, and team underneath. A player
 * with a position but no team is a free agent. An unknown player (no position) is a name only.
 */
export function PlayerName({ player }: { player: PlayerLabel }) {
  if (!player.position) {
    return <span className="block font-semibold text-ink">{player.name}</span>;
  }
  return (
    <span className="flex items-center gap-3">
      <PositionBadge position={player.position} />
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{player.name}</span>
        <span className="block text-xs font-normal text-ink-muted">
          {player.team ?? "Free agent"}
        </span>
      </span>
    </span>
  );
}

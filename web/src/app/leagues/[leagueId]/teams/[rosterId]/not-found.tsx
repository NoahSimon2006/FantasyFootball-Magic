import Link from "next/link";

import { TEXT_LINK_CLASSES } from "@/components/league/team-header";

// Shown when the league in the link doesn't exist on Sleeper or has no team with that roster
// id (a stale or mistyped link). Not-found pages get no params, so the way out is the picker.
export default function TeamNotFound() {
  return (
    <div className="pt-8 sm:pt-12">
      <h1 className="font-display text-3xl leading-tight font-bold text-balance sm:text-4xl">
        No such team
      </h1>
      <p className="mt-3 max-w-prose text-pretty text-ink-muted">
        Sleeper has no league with that id, or the league has no team with that
        roster number. Open the league from your username to get a working link.
      </p>
      <p className="mt-6 text-sm font-semibold">
        <Link href="/leagues" className={TEXT_LINK_CLASSES}>
          Find your league
        </Link>
      </p>
    </div>
  );
}

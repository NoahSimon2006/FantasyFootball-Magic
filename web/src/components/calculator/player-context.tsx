import { useId, type ReactNode } from "react";

import { PANEL_CLASSES, TEXT_LINK_CLASSES } from "@/components/ui/styles";

import { givenBy, type TradeEvaluation } from "./evaluate-trade";
import { formatPercent, formatSnapshotDate } from "./number-format";
import { TeamGives } from "./team-badge";
import { TEAM_NAME, type TeamNames, type TradeSide } from "./trade-rules";

type PlayerValue = TradeEvaluation["side_a"]["players"][number];
type PlayerContext = TradeEvaluation["player_context"][number];
type Availability = PlayerContext["availability"];
type Usage = NonNullable<PlayerContext["usage"]>;
type Teammate = PlayerContext["supporting_cast"][number];

/** Sleeper's abbreviations in words. Anything else ("Out", "Questionable") is shown as sent. */
const SLEEPER_STATUS: Record<string, string> = {
  IR: "Injured reserve",
  PUP: "Physically unable to perform list",
  Sus: "Suspended",
  NA: "Not available (NA)",
};

const PRACTICE: Record<
  NonNullable<Availability["report"]["practice_status"]>,
  string
> = {
  full: "practiced in full",
  limited: "limited in practice",
  did_not_participate: "did not practice",
};

const ROLE: Record<Teammate["role"], { label: string; unit: string }> = {
  starting_qb: { label: "Starting QB", unit: "passes" },
  most_pass_attempts: { label: "Most passes", unit: "passes" },
  target_leader: { label: "Top targets", unit: "targets" },
  next_rusher: { label: "Next in carries", unit: "carries" },
};

export function sleeperStatus(availability: Availability): string | null {
  const status = availability.sleeper_status;
  if (status === null) return null;
  const words = SLEEPER_STATUS[status] ?? status;
  return availability.sleeper_body_part
    ? `${words} (${availability.sleeper_body_part})`
    : words;
}

/** What a listing says: "Hamstring, did not practice, Out for the game". */
function listing(report: Availability["report"]): string {
  const reason =
    report.injury ??
    (report.non_injury_reason === "rest"
      ? "rest, not an injury"
      : report.non_injury_reason === "other"
        ? "a non-injury reason"
        : "no reason given");
  return [
    reason,
    report.practice_status ? PRACTICE[report.practice_status] : null,
    report.game_status ? `${report.game_status} for the game` : null,
  ]
    .filter((part) => part !== null)
    .join(", ");
}

/** The weekly report in words. Every kind of silence says which kind it is. */
export function describeReport(
  availability: Availability,
  team: string | null,
): string {
  const { report } = availability;
  const week = `week ${report.week}`;
  switch (report.state) {
    case "listed":
      return `Listed in ${week}: ${listing(report)}`;
    case "not_listed":
      return availability.sleeper_status === "IR"
        ? `Not on ${team}'s ${week} report. Players on injured reserve usually aren't.`
        : `Not on ${team}'s ${week} report`;
    case "no_report":
      return `Nothing from ${team} for ${week}: not posted yet, or a bye`;
    case "no_team":
      return "No team, so no report";
    case "no_data":
      return "No injury report for this season yet";
  }
}

function shareText(
  season: number,
  recent: number | null,
  usage: Usage,
): string {
  const games = `${usage.games} ${usage.games === 1 ? "game" : "games"}`;
  const moved =
    usage.teams.length > 1 ? ` (${usage.teams.join(", then ")})` : "";
  const last =
    recent === null ? "" : `, ${formatPercent(recent)} in the last 4`;
  return `${formatPercent(season)} over ${games}${moved}${last}`;
}

function teammateNote(teammate: Teammate): string | null {
  const { availability } = teammate;
  const parts = [
    sleeperStatus(availability),
    availability.report.state === "listed"
      ? `listed: ${listing(availability.report)}`
      : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join("; ") : null;
}

/**
 * Checked facts about each player, apart from the reasons because none of them moved the
 * answer. They are stated, never judged: no "weak supporting cast", and never "healthy".
 */
export function PlayerContextSection({
  evaluation,
  names = TEAM_NAME,
}: {
  evaluation: TradeEvaluation;
  names?: TeamNames;
}) {
  const headingId = useId();
  const facts = new Map(
    evaluation.player_context.map((entry) => [entry.player_id, entry]),
  );
  const [first] = evaluation.player_context;
  if (!first) return null;
  const { report, sleeper_as_of: sleeperAsOf } = first.availability;

  return (
    <section
      aria-labelledby={headingId}
      className={`${PANEL_CLASSES} p-5 sm:p-6`}
    >
      <h3 id={headingId} className="text-lg font-semibold text-ink">
        What to know about these players
      </h3>
      <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
        These facts aren&apos;t added to the score on top. It may or may not
        already reflect them.
      </p>

      <div className="mt-5 grid gap-8 md:grid-cols-2 md:gap-12">
        <SideFacts
          side="a"
          names={names}
          players={givenBy(evaluation, "a").players}
          facts={facts}
        />
        <SideFacts
          side="b"
          names={names}
          players={givenBy(evaluation, "b").players}
          facts={facts}
        />
      </div>

      <p className="mt-6 text-sm text-pretty text-ink-muted">
        No note beside a teammate means none is listed, not that they are
        healthy. Injury reports and usage from{" "}
        <a
          href="https://github.com/nflverse/nflverse-data"
          className={TEXT_LINK_CLASSES}
        >
          nflverse
        </a>{" "}
        (CC BY 4.0)
        {report.published_at
          ? `, published ${formatSnapshotDate(report.published_at.slice(0, 10))}`
          : ""}
        .
        {sleeperAsOf !== null
          ? ` Roster status from Sleeper, as of ${formatSnapshotDate(sleeperAsOf.slice(0, 10))}.`
          : ""}
      </p>
    </section>
  );
}

function SideFacts({
  side,
  names,
  players,
  facts,
}: {
  side: TradeSide;
  names: TeamNames;
  players: readonly PlayerValue[];
  facts: ReadonlyMap<string, PlayerContext>;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <h4 id={headingId} className="font-semibold text-ink">
        <TeamGives side={side} names={names} />
      </h4>
      <ul className="mt-2 divide-y divide-rule">
        {players.length === 0 ? (
          <li className="py-4 text-sm text-ink-muted">No players</li>
        ) : null}
        {players.map((player) => {
          const entry = facts.get(player.player_id);
          return (
            <li key={player.player_id} className="py-4">
              <p className="font-semibold text-ink">
                {player.name}{" "}
                <span className="text-xs font-normal text-ink-muted">
                  {player.position} · {player.team ?? "FA"}
                </span>
              </p>
              {entry ? (
                <Facts player={player} entry={entry} />
              ) : (
                <p className="mt-1 text-sm text-ink-muted">
                  No injury or usage facts for this player.
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Facts({
  player,
  entry,
}: {
  player: PlayerValue;
  entry: PlayerContext;
}) {
  const { availability, usage, supporting_cast: cast } = entry;
  const roles = [...new Set(cast.map((teammate) => teammate.role))];
  return (
    <dl className="mt-2 space-y-1.5 text-sm">
      {availability.sleeper_as_of !== null ? (
        <Fact label="Roster status">
          {sleeperStatus(availability) ?? "No injury designation on Sleeper"}
        </Fact>
      ) : null}
      <Fact label="Injury report">
        {describeReport(availability, player.team)}
      </Fact>
      {usage && usage.carry_share != null ? (
        <Fact label="Team carries">
          {shareText(usage.carry_share, usage.carry_share_last_4, usage)}
        </Fact>
      ) : null}
      {usage ? (
        <Fact label="Team targets">
          {shareText(usage.target_share, usage.target_share_last_4, usage)}
        </Fact>
      ) : null}
      {roles.map((role) => (
        <Fact key={role} label={ROLE[role].label}>
          <ul className="space-y-1">
            {cast
              .filter((teammate) => teammate.role === role)
              .map((teammate) => {
                const note = teammateNote(teammate);
                return (
                  <li key={teammate.player_id}>
                    {teammate.name}{" "}
                    <span className="text-ink-muted">
                      {/* Before a new season's first game there is nothing to count yet. */}
                      {[
                        teammate.amount > 0
                          ? `${teammate.amount} ${ROLE[role].unit}`
                          : null,
                        note,
                      ]
                        .filter((part) => part !== null)
                        .join(" · ")}
                    </span>
                  </li>
                );
              })}
          </ul>
        </Fact>
      ))}
    </dl>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-pretty text-ink">{children}</dd>
    </div>
  );
}

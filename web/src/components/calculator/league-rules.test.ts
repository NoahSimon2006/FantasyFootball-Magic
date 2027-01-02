import { describe, expect, it } from "vitest";

import { makeAnalysis } from "@/components/league/fixtures";

import {
  findOffRoster,
  marketFormat,
  ownerOf,
  partnerFromPicks,
  splitByRoster,
} from "./league-rules";
import { makePlayer } from "./test-factories";

const { teams } = makeAnalysis(4);
const [mine, second, third] = teams;

/** Player `slot` on team `team` in the fixture league. */
function rostered(team: number, slot: number) {
  return makePlayer({
    player_id: `test-player-${team}-${slot}`,
    name: `Test Player ${team}-${slot}`,
  });
}
const FREE_AGENT = makePlayer({ player_id: "free", name: "Free Agent" });

describe("league rules", () => {
  it("finds a player's team, and nobody for a free agent", () => {
    expect(ownerOf("test-player-3-2", teams)?.roster_id).toBe(3);
    expect(ownerOf("free", teams)).toBeNull();
  });

  it("names the partner from the first pick on another team's roster", () => {
    const given = [FREE_AGENT, rostered(1, 1), rostered(3, 1), rostered(2, 1)];
    expect(partnerFromPicks(given, teams, mine)?.roster_id).toBe(3);
    expect(partnerFromPicks([FREE_AGENT], teams, mine)).toBeNull();
  });

  it("keeps only the picks on the new partner's roster", () => {
    const keep = rostered(2, 1);
    const drop = rostered(3, 1);
    expect(splitByRoster([keep, drop], second)).toEqual({
      kept: [keep],
      removed: [drop],
    });
  });

  it("reports the pick that isn't on the roster of the team giving him", () => {
    const fine = { a: [rostered(1, 1)], b: [rostered(2, 1)] };
    expect(findOffRoster(fine, mine, second)).toBeNull();
    expect(findOffRoster(fine, mine, third)).toEqual({
      player: fine.b[0],
      team: third,
    });
    expect(
      findOffRoster({ ...fine, a: [FREE_AGENT] }, mine, second)?.team,
    ).toBe(mine);
  });

  it("rounds a league's points per catch to one the market endpoint accepts", () => {
    const base = { teams: 10, superflex: true };
    expect(marketFormat({ ...base, ppr: 0.6 })).toEqual({ ...base, ppr: 0.5 });
    expect(marketFormat({ ...base, ppr: 1.5 }).ppr).toBe(1);
  });
});

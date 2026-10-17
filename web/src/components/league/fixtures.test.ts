import { describe, expect, it } from "vitest";

import { makeAnalysis } from "./fixtures";
import { GRADE_POSITIONS } from "./types";

describe("makeAnalysis", () => {
  it.each([10, 12, 14])(
    "builds %i teams with power ranks 1..N in falling lineup points",
    (teamCount) => {
      const { teams, league } = makeAnalysis(teamCount);
      expect(league.league_format.teams).toBe(teamCount);
      expect(teams.map((team) => team.power_rank)).toEqual(
        Array.from({ length: teamCount }, (_, i) => i + 1),
      );
      for (let i = 1; i < teams.length; i++) {
        expect(teams[i].lineup_points_per_week).toBeLessThan(
          teams[i - 1].lineup_points_per_week,
        );
      }
    },
  );

  it("gives every group grades whose ranks agree with their scores and z", () => {
    const { teams } = makeAnalysis(12);
    for (const position of GRADE_POSITIONS) {
      const grades = teams.map((team) =>
        team.grades.find((grade) => grade.position === position)!,
      );
      expect(new Set(grades.map((grade) => grade.rank)).size).toBe(12);
      for (const a of grades) {
        expect(a.of).toBe(12);
        for (const b of grades) {
          if (a.score > b.score) {
            expect(a.rank).toBeLessThan(b.rank);
            expect(a.z).toBeGreaterThan(b.z);
          }
        }
      }
    }
  });

  it("orders position groups differently from the power ranking", () => {
    const { teams } = makeAnalysis(12);
    const rbRanks = teams.map(
      (team) => team.grades.find((grade) => grade.position === "RB")?.rank,
    );
    expect(rbRanks).not.toEqual(teams.map((team) => team.power_rank));
  });
});

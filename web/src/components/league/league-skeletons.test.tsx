import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LeagueAnalysisSkeleton, LeagueListSkeleton } from "./league-skeletons";

describe("league skeletons", () => {
  it("announce the league list loading once", () => {
    render(<LeagueListSkeleton />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading leagues…");
  });

  it("announce the league analysis loading once", () => {
    render(<LeagueAnalysisSkeleton />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading league analysis…",
    );
  });

  it("only pulse for visitors who allow motion", () => {
    const { container } = render(<LeagueAnalysisSkeleton />);

    const blocks = container.querySelectorAll(".bg-well");
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.className).toContain("motion-safe:animate-pulse");
    }
  });
});

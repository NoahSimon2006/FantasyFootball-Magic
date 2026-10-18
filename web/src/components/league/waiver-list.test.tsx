import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makePickup, makeWaivers } from "./trade-fixtures";
import { WaiverList } from "./waiver-list";

describe("WaiverList", () => {
  it("names the pickup, the weekly lineup gain and who to drop", () => {
    render(<WaiverList waivers={makeWaivers()} />);

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Add Test Free Agent 1");
    expect(row).toHaveTextContent("Drop Test Player 1-7 (WR)");
    expect(row).toHaveTextContent("Lineup gain +1.8 pts/wk");
  });

  it("says no one has to go when there's an open spot", () => {
    render(
      <WaiverList
        waivers={makeWaivers({ pickups: [makePickup({ drop: null })] })}
      />,
    );

    expect(screen.getByText(/open roster spot/)).toBeVisible();
  });

  it("explains an empty list and what to do next", () => {
    render(<WaiverList waivers={makeWaivers({ pickups: [] })} />);

    expect(screen.getByText(/No free agent would start/)).toBeVisible();
  });
});

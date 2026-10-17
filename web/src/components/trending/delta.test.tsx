import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Delta } from "./delta";

describe("Delta", () => {
  it("shows a gain with an up arrow, a plus sign, and the rise direction", () => {
    render(<Delta change={6.24} unit="points" />);

    const chip = screen.getByText("+6.2");
    expect([chip.textContent, chip.dataset.direction]).toEqual([
      "▲+6.2",
      "rise",
    ]);
  });

  it("shows a drop with a down arrow, a minus sign, and the fall direction", () => {
    render(<Delta change={-3} unit="points" />);

    const chip = screen.getByText("−3.0");
    expect([chip.textContent, chip.dataset.direction]).toEqual([
      "▼−3.0",
      "fall",
    ]);
  });

  it("hides the arrow from screen readers, since the sign already says it", () => {
    render(<Delta change={2} unit="trades" />);

    expect(screen.getByText("▲")).toHaveAttribute("aria-hidden", "true");
  });

  it("counts trades in whole numbers", () => {
    render(<Delta change={4} unit="trades" />);

    expect(screen.getByText("+4")).toBeInTheDocument();
  });

  it("says 'No change' with no arrow when nothing moved", () => {
    render(<Delta change={0} unit="trades" />);

    expect(screen.getByText("No change").textContent).toBe("No change");
  });

  it("treats a change too small to show as no change", () => {
    render(<Delta change={0.04} unit="points" />);

    expect(screen.getByText("No change")).toBeInTheDocument();
  });
});

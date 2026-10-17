import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeNotice } from "./fixtures";
import { Notices } from "./notices";

describe("Notices", () => {
  it("lists each notice's message under one heading", () => {
    render(
      <Notices
        notices={[
          makeNotice(),
          makeNotice({
            code: "CUSTOM_SCORING",
            message: "This league scores some stats its own way.",
          }),
        ]}
      />,
    );

    const section = screen.getByRole("region", {
      name: "Notes on this league",
    });
    expect(
      within(section)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Kickers and team defenses aren't valued; their slots are skipped.",
      "This league scores some stats its own way.",
    ]);
  });

  it("renders nothing when there are no notices", () => {
    const { container } = render(<Notices notices={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});

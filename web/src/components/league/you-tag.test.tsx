import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { YouTag } from "./you-tag";

describe("YouTag", () => {
  it("says You in words, so color is never the only marker", () => {
    render(<YouTag />);

    expect(screen.getByText("You")).toBeInTheDocument();
  });
});

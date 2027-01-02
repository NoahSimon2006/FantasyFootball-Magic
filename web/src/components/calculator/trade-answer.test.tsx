import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnswer, makeEvaluation } from "./test-factories";
import { TradeAnswerPanel } from "./trade-answer";
import { TEAM_NAME } from "./trade-rules";

type Answer = Parameters<typeof makeAnswer>[0];

function renderPanel(answer: Answer | null, emptyText: string | null = null) {
  render(
    <TradeAnswerPanel
      evaluation={
        answer === null ? null : makeEvaluation({ answer: makeAnswer(answer) })
      }
      voice={{ names: TEAM_NAME, yours: true }}
      emptyText={emptyText}
      actions={null}
    />,
  );
}

const arrow = () => screen.getByTestId("arrow");

describe("TradeAnswerPanel", () => {
  it("swings left and green when you are winning", () => {
    renderPanel({ winner: "a", confidence: 0.99 });
    expect(arrow().style.transform).toBe("translateX(-46%)");
    expect(arrow().firstChild).toHaveClass("bg-win");
    expect(screen.getByRole("heading", { name: "You’re winning" })).toHaveClass(
      "text-win",
    );
  });

  it("swings right and red when they are winning", () => {
    renderPanel({ winner: "b", confidence: 0.99 });
    expect(arrow().style.transform).toBe("translateX(46%)");
    expect(arrow().firstChild).toHaveClass("bg-lose");
    expect(
      screen.getByRole("heading", { name: "They’re winning" }),
    ).toHaveClass("text-lose");
  });

  it("puts how sure it is, and what each side gets, in words", () => {
    renderPanel({});
    expect(screen.getByText("62% sure")).toBeInTheDocument();
    expect(screen.getByText("Team A").closest("p")).toHaveTextContent(
      "gets 52.4 in value",
    );
  });

  it("shows no arrow or score without a trade to weigh", () => {
    renderPanel(null, "Add a player to each side.");
    expect(screen.queryByTestId("arrow")).toBeNull();
    expect(screen.getByText("Add a player to each side.")).toBeInTheDocument();
  });

  it("says it is working while the first answer loads", () => {
    renderPanel(null);
    expect(screen.getByText("Weighing the trade…")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Who is winning" }),
    ).toHaveAttribute("aria-busy", "true");
  });
});

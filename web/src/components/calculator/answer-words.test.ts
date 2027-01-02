import { describe, expect, it } from "vitest";

import { makeLineupImpact } from "@/components/league/trade-fixtures";

import {
  adviceFor,
  answerHeadline,
  answerSentence,
  arrowPosition,
  backupText,
  confidenceText,
  decidingFacts,
  notCountedText,
  type Voice,
} from "./answer-words";
import { makeAnswer, makeEvaluation, makePlayerValue } from "./test-factories";

const YOU: Voice = {
  names: { a: "Test User 1", b: "Test User 2" },
  yours: true,
};
const NEUTRAL: Voice = { names: { a: "Team A", b: "Team B" }, yours: false };

const backup = (overrides: Parameters<typeof makeAnswer>[0] = {}) =>
  makeAnswer({
    method: "backup",
    confidence: null,
    backup_reason: "week_not_covered",
    from_week: 17,
    ...overrides,
  });

describe("arrowPosition", () => {
  it("swings left when Team A is winning and right when Team B is", () => {
    expect(arrowPosition(makeAnswer({ winner: "a" }))).toBeLessThan(0);
    expect(arrowPosition(makeAnswer({ winner: "b" }))).toBeGreaterThan(0);
  });

  it("stays in the middle when the sides are level", () => {
    expect(arrowPosition(makeAnswer({ winner: null }))).toBe(0);
  });

  it("swings further the surer the answer is, and never off the track", () => {
    const at = (confidence: number) =>
      arrowPosition(makeAnswer({ winner: "b", confidence }));
    // A quarter of the way from a coin flip to the 85% that fills the track.
    expect(at(0.5875)).toBeCloseTo(0.23);
    expect(at(0.5)).toBe(0.08);
    expect(at(0.99)).toBe(0.92);
  });

  it("follows the gap in value when there is no percentage", () => {
    // 20 against 15 is a quarter apart; half apart fills the track.
    expect(
      arrowPosition(backup({ winner: "b", value_a: 15, value_b: 20 })),
    ).toBeCloseTo(0.46);
  });
});

describe("a close answer without a percentage", () => {
  it("says so under 5% apart, and stays quiet otherwise", () => {
    expect(
      confidenceText(backup({ winner: "b", value_a: 9.6, value_b: 10 })),
    ).toBe("But only just: it’s nearly even");
    expect(
      confidenceText(backup({ winner: "b", value_a: 9.5, value_b: 10 })),
    ).toBeNull();
  });
});

describe("the headline", () => {
  it.each([
    [YOU, "a", "You’re winning"],
    [YOU, "b", "They’re winning"],
    [NEUTRAL, "a", "Team A is winning"],
    [NEUTRAL, "b", "Team B is winning"],
  ] as const)(
    "names the winner for whoever is reading",
    (voice, winner, text) => {
      expect(answerHeadline(makeAnswer({ winner }), voice)).toBe(text);
    },
  );

  it("tells a dead heat from a trade with nothing in it", () => {
    expect(
      answerHeadline(
        makeAnswer({ winner: null, value_a: 20, value_b: 20 }),
        NEUTRAL,
      ),
    ).toBe("Dead even");
    expect(
      answerHeadline(
        makeAnswer({ winner: null, value_a: 0, value_b: 0 }),
        NEUTRAL,
      ),
    ).toBe("Nothing to compare");
  });

  it("is read out together with the confidence", () => {
    expect(answerSentence(makeAnswer(), YOU)).toBe("You’re winning. 62% sure.");
    expect(answerSentence(backup(), YOU)).toBe("You’re winning.");
  });
});

describe("confidenceText", () => {
  it("calls anything under 55% a coin flip, with the number", () => {
    expect(confidenceText(makeAnswer({ confidence: 0.544 }))).toBe(
      "Basically a coin flip (54%)",
    );
    expect(confidenceText(makeAnswer({ confidence: 0.55 }))).toBe("55% sure");
  });

  it("gives no number when the answer has none", () => {
    expect(confidenceText(backup())).toBeNull();
  });
});

describe("the notes under the answer", () => {
  it("says why there is no percentage", () => {
    const evaluation = makeEvaluation();
    expect(backupText(makeAnswer(), evaluation)).toBeNull();
    expect(backupText(backup(), evaluation)).toMatch(
      /^No percentage for week 17/,
    );
    expect(
      backupText(
        backup({
          backup_reason: "injured_since",
          backup_player_ids: ["9509"],
        }),
        evaluation,
      ),
    ).toMatch(/Bijan Robinson got hurt/);
  });

  it("names anyone who counts as 0", () => {
    expect(
      notCountedText(makeAnswer({ not_counted: ["9509"] }), makeEvaluation()),
    ).toMatch(/^Bijan Robinson counts as 0/);
  });
});

describe("adviceFor", () => {
  const change = (amount: number) => makeLineupImpact({ change: amount });

  it("says yes when you win on value and your lineup agrees", () => {
    expect(adviceFor(makeAnswer(), change(2), YOU)).toEqual({
      headline: "Yes, make this trade",
      reason:
        "You win on value, and your starting lineup gets 2.0 points a week better.",
    });
  });

  it("puts a disagreement in the first sentence", () => {
    expect(adviceFor(makeAnswer({ winner: "b" }), change(1.5), YOU)).toEqual({
      headline: "No, pass on this one",
      reason:
        "You lose on value, but your starting lineup gets 1.5 points a week better.",
    });
    expect(adviceFor(makeAnswer(), change(-1.5), YOU).reason).toBe(
      "You win on value, but your starting lineup gets 1.5 points a week worse.",
    );
  });

  it("treats a change too small to print as none", () => {
    expect(adviceFor(makeAnswer(), change(0.04), YOU).reason).toBe(
      "You win on value, and your starting lineup scores the same as before.",
    );
  });

  it("answers for the named team, on value alone, without a league", () => {
    expect(adviceFor(makeAnswer({ winner: "b" }), null, NEUTRAL)).toEqual({
      headline: "No for Team A",
      reason: "Team A loses on value.",
    });
  });
});

describe("decidingFacts", () => {
  const twoForOne = makeEvaluation({
    side_a: {
      players: [
        makePlayerValue(),
        makePlayerValue({ player_id: "2", name: "Second Player" }),
      ],
      raw_total: 70,
      adjusted_total: 66,
    },
    drivers: [
      { kind: "depth_adjustment", side: "a", amount: 4, label: "unused" },
    ],
  });

  it("says who gets the most valuable player", () => {
    expect(decidingFacts(makeAnswer(), makeEvaluation(), YOU)).toEqual([
      "You get the most valuable player in the trade, Ja'Marr Chase.",
    ]);
  });

  it("names the player whose injury would flip the answer", () => {
    expect(
      decidingFacts(makeAnswer({ hinges_on: ["7564"] }), twoForOne, YOU)[1],
    ).toMatch(/^It hinges on Ja'Marr Chase\./);
    expect(decidingFacts(makeAnswer(), twoForOne, YOU)[1]).toBe(
      "No single player going bust would flip the answer.",
    );
  });

  it("doesn't talk about flipping a coin flip", () => {
    expect(
      decidingFacts(makeAnswer({ confidence: 0.52 }), twoForOne, YOU),
    ).toHaveLength(1);
  });

  it("explains the discount for extra players only where it was applied", () => {
    const facts = (answer: ReturnType<typeof makeAnswer>) =>
      decidingFacts(answer, twoForOne, NEUTRAL).join(" ");
    expect(facts(backup())).toContain(
      "The 2 players Team A gets are marked down 4.0 points together",
    );
    expect(facts(makeAnswer())).not.toContain("marked down");
  });
});

import { describe, expect, it } from "vitest";

import {
  apiErrorResponse,
  fakeApiClient,
} from "@/components/calculator/test-factories";

import { evaluateLeagueTrade } from "./evaluate-league-trade";
import { makeLeagueTrade } from "./trade-fixtures";

const SELECTION = { a: 1, b: 2, give: ["11"], get: ["21", "22"] };

describe("evaluateLeagueTrade", () => {
  it("posts what each roster receives to the league's endpoint", async () => {
    const { client, requests } = fakeApiClient(() =>
      Response.json(makeLeagueTrade()),
    );

    await evaluateLeagueTrade(
      client,
      "123",
      SELECTION,
      new AbortController().signal,
    );

    expect(new URL(requests[0]?.url ?? "").pathname).toBe(
      "/api/v1/sleeper/leagues/123/trades/evaluate",
    );
    expect(await requests[0]?.json()).toEqual({
      roster_a: 1,
      roster_b: 2,
      receives_a: ["21", "22"],
      receives_b: ["11"],
    });
  });

  it.each([
    ["PLAYER_NOT_ON_ROSTER", 422],
    ["ROSTER_NOT_FOUND", 404],
  ])("asks for a reload on %s", async (code, status) => {
    const { client } = fakeApiClient(() =>
      apiErrorResponse(status, code, "test error"),
    );

    const outcome = await evaluateLeagueTrade(
      client,
      "123",
      SELECTION,
      new AbortController().signal,
    );

    expect(outcome).toMatchObject({
      ok: false,
      problem: { title: "The rosters have changed", retry: false, code },
    });
  });

  it.each([
    ["INTERNAL_ERROR", 500, true],
    ["VALIDATION_ERROR", 422, false],
  ])("offers a retry on %s: %s → %s", async (code, status, retry) => {
    const { client } = fakeApiClient(() =>
      apiErrorResponse(status, code, "test error"),
    );

    const outcome = await evaluateLeagueTrade(
      client,
      "123",
      SELECTION,
      new AbortController().signal,
    );

    expect(outcome).toMatchObject({ ok: false, problem: { retry, code } });
  });

  it("asks for a minute's wait when the evaluation limit is hit", async () => {
    const { client } = fakeApiClient(() =>
      apiErrorResponse(429, "RATE_LIMITED", "test error"),
    );

    const outcome = await evaluateLeagueTrade(
      client,
      "123",
      SELECTION,
      new AbortController().signal,
    );

    expect(outcome).toMatchObject({
      ok: false,
      problem: { title: "Too many evaluations right now", retry: true },
    });
  });

  it("reports an unreachable API as retryable", async () => {
    const { client } = fakeApiClient(() => {
      throw new TypeError("fetch failed");
    });

    const outcome = await evaluateLeagueTrade(
      client,
      "123",
      SELECTION,
      new AbortController().signal,
    );

    expect(outcome).toMatchObject({ ok: false, problem: { retry: true } });
  });
});

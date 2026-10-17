// @vitest-environment node
import { describe, expect, it } from "vitest";

import { readFailureFrom, UncachedReadError } from "./uncached-failure";

describe("UncachedReadError and readFailureFrom", () => {
  it("carry an API failure's status and code across a throw", () => {
    const error = new UncachedReadError("GET /test", {
      kind: "error",
      status: 404,
      code: "LEAGUE_NOT_FOUND",
    });

    expect(readFailureFrom(error)).toEqual({
      kind: "error",
      status: 404,
      code: "LEAGUE_NOT_FOUND",
    });
  });

  it("survive production's stripped copy, which keeps only the digest", () => {
    const { digest } = new UncachedReadError("GET /test", {
      kind: "error",
      status: 503,
      code: "SLEEPER_UNAVAILABLE",
    });

    expect(readFailureFrom({ digest })).toEqual({
      kind: "error",
      status: 503,
      code: "SLEEPER_UNAVAILABLE",
    });
  });

  it("keep an unreachable API as a bare error, with no status or code", () => {
    const error = new UncachedReadError("GET /test", { kind: "error" });

    expect(readFailureFrom(error)).toEqual({ kind: "error" });
  });

  it("never put the label (or anything from a URL) in the digest", () => {
    const error = new UncachedReadError("GET /users/test_user_1/leagues", {
      kind: "error",
      status: 404,
      code: "SLEEPER_USER_NOT_FOUND",
    });

    expect(error.digest).toBe("FM_UNCACHED_READ;404;SLEEPER_USER_NOT_FOUND");
  });

  it.each([
    ["a plain Error", new Error("boom")],
    [
      "another digest (e.g. notFound())",
      { digest: "NEXT_HTTP_ERROR_FALLBACK;404" },
    ],
    ["a non-string digest", { digest: 42 }],
    ["a thrown string", "boom"],
    ["null", null],
  ])("return undefined for %s, so the caller rethrows it", (_, thrown) => {
    expect(readFailureFrom(thrown)).toBeUndefined();
  });
});

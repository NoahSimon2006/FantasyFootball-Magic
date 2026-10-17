import { describe, expect, it } from "vitest";

import { parseOwner, parseUsername, USERNAME_INPUT_PATTERN } from "./query";

describe("parseUsername", () => {
  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["only spaces", "   "],
  ])("reads %s as no username", (_, raw) => {
    expect(parseUsername(raw)).toEqual({ kind: "none" });
  });

  it("trims a valid username", () => {
    expect(parseUsername("  test_user_1 ")).toEqual({
      kind: "valid",
      username: "test_user_1",
    });
  });

  it("uses the first of a repeated param", () => {
    expect(parseUsername(["test_user_1", "test_user_2"])).toEqual({
      kind: "valid",
      username: "test_user_1",
    });
  });

  it.each(["test user", "test-user", "a".repeat(41), "../etc", "名前"])(
    "marks %s invalid, so it is never sent to the API",
    (raw) => {
      expect(parseUsername(raw)).toEqual({ kind: "invalid", username: raw });
    },
  );

  it("accepts the longest valid username", () => {
    expect(parseUsername("a".repeat(40)).kind).toBe("valid");
  });

  it("has an HTML pattern that agrees with the server-side check", () => {
    const html = new RegExp(`^(?:${USERNAME_INPUT_PATTERN})$`);
    for (const sample of ["test_user_1", "A9_", "a".repeat(40)]) {
      expect(html.test(sample)).toBe(true);
    }
    for (const sample of ["test user", "a".repeat(41), "x-y"]) {
      expect(html.test(sample)).toBe(false);
    }
  });
});

describe("parseOwner", () => {
  it("accepts a Sleeper user id", () => {
    expect(parseOwner("123456789012345678")).toBe("123456789012345678");
  });

  it.each([undefined, "", "abc", "12a", "1".repeat(21), "-1"])(
    "ignores %s",
    (raw) => {
      expect(parseOwner(raw)).toBeNull();
    },
  );

  it("uses the first of a repeated param", () => {
    expect(parseOwner(["42", "43"])).toBe("42");
  });
});

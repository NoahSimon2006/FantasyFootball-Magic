import { afterEach, describe, expect, it, vi } from "vitest";

import { clearStored, readStored, writeStored } from "./storage";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("with working storage", () => {
  it("writes, reads and clears a value", () => {
    expect(readStored("fm:test")).toBeNull();
    expect(writeStored("fm:test", "hello")).toBe(true);
    expect(readStored("fm:test")).toBe("hello");
    clearStored("fm:test");
    expect(readStored("fm:test")).toBeNull();
  });
});

describe("with storage whose methods throw (a blocked or full store)", () => {
  it("reads null, reports a failed write, and clears without throwing", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(blocked);

    expect(readStored("fm:test")).toBeNull();
    expect(writeStored("fm:test", "hello")).toBe(false);
    expect(() => clearStored("fm:test")).not.toThrow();
  });
});

describe("when reading window.localStorage itself throws (some private windows)", () => {
  it("behaves as if nothing is stored", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });

    expect(readStored("fm:test")).toBeNull();
    expect(writeStored("fm:test", "hello")).toBe(false);
    expect(() => clearStored("fm:test")).not.toThrow();
  });
});

describe("without a window (server rendering)", () => {
  it("behaves as if nothing is stored", () => {
    vi.stubGlobal("window", undefined);

    expect(readStored("fm:test")).toBeNull();
    expect(writeStored("fm:test", "hello")).toBe(false);
    expect(() => clearStored("fm:test")).not.toThrow();
  });
});

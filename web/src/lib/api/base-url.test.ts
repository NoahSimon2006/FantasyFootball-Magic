import { afterEach, describe, expect, it, vi } from "vitest";

import { apiBaseUrl } from "./base-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("apiBaseUrl", () => {
  it.each([
    ["https://api.example", "https://api.example"],
    ["https://api.example/base/", "https://api.example/base"],
    ["http://127.0.0.1:8001", "http://127.0.0.1:8001"],
    ["http://localhost:8000/", "http://localhost:8000"],
    ["http://[::1]:8000", "http://[::1]:8000"],
  ])("accepts %s", (value, expected) => {
    vi.stubEnv("API_BASE_URL", value);

    expect(apiBaseUrl()).toBe(expected);
  });

  it.each([
    "http://api.example",
    "http://127.0.0.1.evil.example",
    "ftp://127.0.0.1",
  ])("refuses %s, which would send requests unencrypted", (value) => {
    vi.stubEnv("API_BASE_URL", value);

    expect(() => apiBaseUrl()).toThrow("must start with https://");
  });
});

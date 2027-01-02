import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { USERNAME_STORAGE_KEY } from "@/lib/remembered";

import { UsernameForm } from "./username-form";

function field(): HTMLInputElement {
  return screen.getByRole("textbox", { name: "Sleeper username" });
}

/** Submits the form without jsdom attempting a navigation it doesn't implement. */
function submit(): void {
  const form = field().form;
  if (!form) throw new Error("the field is outside a form");
  form.addEventListener("submit", (event) => event.preventDefault());
  fireEvent.submit(form);
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("UsernameForm", () => {
  it("is a plain GET form to /leagues, so it works without JavaScript", () => {
    render(<UsernameForm />);

    const form = field().form;
    expect([
      form?.getAttribute("method"),
      form?.getAttribute("action"),
      field().name,
    ]).toEqual(["get", "/leagues", "username"]);
  });

  it("prefills the username remembered in this browser", () => {
    window.localStorage.setItem(USERNAME_STORAGE_KEY, "test_user_1");
    render(<UsernameForm />);

    expect(field()).toHaveValue("test_user_1");
    expect(screen.getByText(/Remembered in this browser as/)).toHaveTextContent(
      "test_user_1",
    );
  });

  it("shows the username from the URL over the remembered one", () => {
    window.localStorage.setItem(USERNAME_STORAGE_KEY, "test_user_1");
    render(<UsernameForm username="test_user_2" />);

    expect(field()).toHaveValue("test_user_2");
  });

  it("remembers the username on submit", () => {
    render(<UsernameForm />);

    fireEvent.change(field(), { target: { value: "  test_user_3 " } });
    submit();

    expect(window.localStorage.getItem(USERNAME_STORAGE_KEY)).toBe(
      "test_user_3",
    );
    expect(screen.getByText(/Remembered in this browser as/)).toHaveTextContent(
      "test_user_3",
    );
  });

  it("forgets the remembered username on Change and empties the field", () => {
    window.localStorage.setItem(USERNAME_STORAGE_KEY, "test_user_1");
    render(<UsernameForm />);

    fireEvent.click(screen.getByRole("button", { name: "Change" }));

    expect([
      window.localStorage.getItem(USERNAME_STORAGE_KEY),
      field().value,
      document.activeElement === field(),
    ]).toEqual([null, "", true]);
    expect(
      screen.queryByRole("button", { name: "Change" }),
    ).not.toBeInTheDocument();
  });

  it("still works when storage is blocked", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    render(<UsernameForm />);

    fireEvent.change(field(), { target: { value: "test_user_1" } });
    submit();

    expect(field()).toHaveValue("test_user_1");
    expect(
      screen.getByText(/remembered in this browser only/),
    ).toBeInTheDocument();
  });

  it("checks the username's characters before submitting", () => {
    render(<UsernameForm />);

    expect([field().required, field().maxLength, field().pattern]).toEqual([
      true,
      40,
      "[A-Za-z0-9_]{1,40}",
    ]);
  });
});

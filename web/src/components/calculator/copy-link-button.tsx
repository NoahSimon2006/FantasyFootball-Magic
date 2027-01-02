"use client";

import { useEffect, useState } from "react";

import { QUIET_ACTION_CLASSES } from "@/components/ui/styles";

const MESSAGE_MS = 2500;

const LABEL = {
  idle: "Copy link",
  copied: "Link copied",
  failed: "Couldn’t copy",
};

/** Copies a link to `path` on this site. The label itself reports how it went. */
export function CopyLinkButton({ path }: { path: string }) {
  const [state, setState] = useState<keyof typeof LABEL>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setState("copied");
    } catch {
      // Blocked by the browser, or a page without https, where there is no clipboard.
      setState("failed");
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className={QUIET_ACTION_CLASSES}
    >
      <span role="status">{LABEL[state]}</span>
    </button>
  );
}

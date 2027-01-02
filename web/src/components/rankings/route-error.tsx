"use client";

import { ACTION_CLASSES } from "@/components/ui/styles";
import { useEffect } from "react";

import { PageHeader } from "@/components/ui/page-header";

import { StatePanel } from "./state-panel";

/**
 * The body of a route's error.tsx (shared with /trending). Expected failures, such as the
 * API being down, never get here: the data modules turn them into states. This is the
 * backstop for a bug while rendering, so it keeps the page's heading and offers a retry.
 */
export function RouteError({
  pageTitle,
  error,
  retry,
}: {
  pageTitle: string;
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <>
      <PageHeader title={pageTitle} />
      <StatePanel
        title="This page couldn’t be built"
        action={
          <button type="button" className={ACTION_CLASSES} onClick={retry}>
            Try again
          </button>
        }
      >
        <p>
          Something broke while this page was being built. Try again; if it
          keeps happening, the server log has the details.
        </p>
        {error.digest ? (
          <p className="text-xs text-ink-faint">
            Error reference {error.digest}
          </p>
        ) : null}
      </StatePanel>
    </>
  );
}

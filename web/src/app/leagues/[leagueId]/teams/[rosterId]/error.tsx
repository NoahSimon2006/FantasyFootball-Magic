"use client";

import { RouteError } from "@/components/rankings/route-error";

export default function TeamError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError pageTitle="Team analysis" error={error} retry={retry} />;
}

"use client";

import { RouteError } from "@/components/rankings/route-error";

export default function LeagueError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError pageTitle="League analysis" error={error} retry={retry} />;
}

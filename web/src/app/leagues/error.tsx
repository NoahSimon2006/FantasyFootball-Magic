"use client";

import { RouteError } from "@/components/rankings/route-error";

export default function LeaguesError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError pageTitle="Your leagues" error={error} retry={retry} />;
}

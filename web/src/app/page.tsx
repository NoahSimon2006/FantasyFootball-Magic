import Link from "next/link";
import { Suspense } from "react";

import { PANEL_CLASSES } from "@/components/ui/styles";
import { UsernameForm } from "@/components/league/username-form";
import { LiveTopValues } from "@/components/home/live-top-values";
import { TopValuesSkeleton } from "@/components/home/top-values";

const STEPS = [
  "Enter your Sleeper username. We list this season’s leagues on your account.",
  "Pick a league. We read its rosters, scoring and lineup slots from Sleeper.",
  "See every team ranked by its projected weekly starting lineup, and where it ranks at QB, RB, WR and TE. Open any team for its roster, needs and surplus.",
] as const;

const INDEX = [
  {
    href: "/calculator",
    title: "Calculator",
    description: "Weigh both sides of a trade and see the margin.",
  },
  {
    href: "/rankings",
    title: "Rankings",
    description: "Every QB, RB, WR and TE by value in your format.",
  },
  {
    href: "/trending",
    title: "Trending",
    description: "Most-traded players and whose value moved.",
  },
  {
    href: "/methodology",
    title: "Methodology",
    description: "How a value is worked out, with the numbers in use.",
  },
] as const;

// The headline, form and index don't depend on the request, so they are the prerendered
// static shell. The top-10 table reads the API at request time, so it sits behind
// <Suspense>: the build never calls the API, and the page shows row-shaped placeholders
// until it answers.
export default function HomePage() {
  return (
    <>
      <div className="grid gap-12 pt-10 pb-12 sm:pt-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
        <section aria-labelledby="import-title" className="min-w-0">
          <h1
            id="import-title"
            className="max-w-2xl text-4xl leading-[1.08] font-bold text-balance text-ink sm:text-5xl"
          >
            Import your Sleeper league and see every team ranked by position
            group.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-pretty text-ink-muted">
            Power rankings by projected starting lineup, plus where each team
            stands at QB, RB, WR and TE, all for your league’s own scoring and
            lineup.
          </p>
          <div className="mt-8">
            <UsernameForm />
          </div>

          <h2 className="mt-10 text-xl font-semibold text-ink">How it works</h2>
          <ol className="mt-3 max-w-xl list-decimal space-y-2 pl-5 text-pretty text-ink-muted marker:font-semibold marker:text-ink">
            {STEPS.map((step) => (
              <li key={step} className="pl-1">
                {step}
              </li>
            ))}
          </ol>
        </section>

        <Suspense fallback={<TopValuesSkeleton />}>
          <LiveTopValues />
        </Suspense>
      </div>

      <nav aria-label="More tools" className="pb-12">
        <ul
          className={`${PANEL_CLASSES} grid gap-px overflow-hidden bg-rule sm:grid-cols-2 lg:grid-cols-4`}
        >
          {INDEX.map(({ href, title, description }) => (
            <li
              key={href}
              className="relative bg-card p-5 transition-colors duration-150 hover:bg-paper sm:p-6"
            >
              {/* The link's ::after covers the cell, so all of it is the target. */}
              <Link
                href={href}
                className="font-semibold text-ink after:absolute after:inset-0"
              >
                {title}
              </Link>
              <p className="mt-1 text-sm text-pretty text-ink-muted">
                {description}
              </p>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

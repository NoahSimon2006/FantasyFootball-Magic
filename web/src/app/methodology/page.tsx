import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/ui/page-header";

import { getMethodology } from "./data";
import { LiveNumbers } from "./live-numbers";

export const metadata: Metadata = {
  title: "Methodology",
  description:
    "How Fantasy Magic computes player values and trade verdicts, and its limits.",
};

/**
 * The method in words (static, part of the prerendered shell) plus a card of live numbers.
 * The numbers are fetched at request time inside <Suspense> rather than cached with
 * 'use cache': a cached read would run during `next build`, which must work with the API
 * offline, and these counts change every time data is loaded.
 */
export default function MethodologyPage() {
  return (
    <div className="mx-auto max-w-3xl pb-16">
      <PageHeader
        title="How the values work"
        description="Everything the model does, in plain English, including what it can't do yet."
      />

      <section aria-labelledby="live" className="mb-12">
        <h2 id="live" className="sr-only">
          Live numbers
        </h2>
        <Suspense
          fallback={
            <p role="status" className="text-ink-muted">
              Loading the live numbers…
            </p>
          }
        >
          <LiveNumbersFromApi />
        </Suspense>
      </section>

      <div className="space-y-10 text-lg leading-relaxed text-pretty">
        <Section title="What a value means">
          <p>
            A player&apos;s value is how many more fantasy points he is
            projected to score from this week to the end of the fantasy season
            than a <em>replacement-level</em> player at his position: the best
            one you could pick up for free. Values depend on your league&apos;s
            format (number of teams, points per reception, and superflex), so
            the same player has a different value in different leagues.
          </p>
        </Section>

        <Section title="How replacement level is found">
          <p>
            The model fills every team&apos;s starting lineup from one shared
            pool of players: single-position slots first (QB, RB, WR, TE), then
            flex slots with the best players left over, then superflex. Whoever
            is left is replacement level. This is why superflex raises
            quarterback values: the extra slot uses up more quarterbacks, so the
            best one left over is worse, and every starter&apos;s edge over him
            grows.
          </p>
        </Section>

        <Section title="How a trade is judged">
          <p>
            Each side&apos;s players are added up, with a discount for extra
            pieces: two decent players compete for the lineup spots that one
            star fills, and the team receiving more players has to cut someone
            to make room. When the gap is small, the verdict says it&apos;s too
            close to call instead of naming a winner. Every adjustment is shown
            next to the verdict as its own reason, never folded silently into a
            total.
          </p>
        </Section>

        <Section id="trained-model" title="The trained model (experimental)">
          <p>
            Next to the verdict is a second opinion from a machine learning
            model. It learned from five seasons of NFL stats (2021 to 2025) how
            a player&apos;s production so far, role, injuries and missed games
            relate to what they do in the following weeks. For each trade it
            estimates both sides&apos; points above a free agent through week
            16, and the chance that each side comes out ahead. It never changes
            the verdict.
          </p>
          <p className="mt-4">
            We tested it once on 5,325 real trades from the 2026 season, which
            it hadn&apos;t seen. It picked the side that came out ahead about
            60% of the time; simply comparing season averages got 57%. It failed
            one of the two checks we set beforehand: its percentages were too
            cautious, so trades it was fairly sure about went its way more often
            than it said.
          </p>
          <p className="mt-4">
            The version shown here differs from the tested one in two ways. It
            leaves out an adjustment for prices in earlier trades, which made
            little difference on those same trades (61% without it). And its
            percentages were adjusted afterwards using the 2025 and 2026 trades.
            This version hasn&apos;t been tested on new trades, which is why
            it&apos;s labelled experimental.
          </p>
          <p className="mt-4">
            It doesn&apos;t cover kickers or defenses, and it can&apos;t see
            news that isn&apos;t in the stats or injury reports yet. &ldquo;Came
            out ahead&rdquo; means more points above a free agent, which
            isn&apos;t always the same as helping your lineup.
          </p>
        </Section>

        <Section title="Facts beside the verdict">
          <p>
            Under a trade you&apos;ll find what to know about each player: their
            roster status on Sleeper, their team&apos;s weekly injury report
            with practice participation, their share of the team&apos;s targets
            (and carries, for running backs), and the teammates their production
            depends on. None of it changes a value or a verdict. The projections
            may already account for an injury, and subtracting it again would
            count it twice.
          </p>
          <p className="mt-4">
            Teammates are picked by what they did this season: the top targets
            still on the team, the next back in carries, and the quarterback
            (the current starter, plus whoever has thrown most if that&apos;s
            someone else). Shares cover the games a player recorded a stat in. A
            player missing from a report is described as exactly that, never as
            healthy, and there are no return dates, because we have no source
            for them.
          </p>
        </Section>

        <Section title="How trending is measured">
          <p>
            &ldquo;Most traded&rdquo; counts the redraft trades a player was
            part of in the last few days, next to the same number for the days
            before. Risers and fallers compare each player&apos;s projected
            rest-of-season points now with an earlier snapshot, over the same
            remaining weeks, so a week of games being played never looks like
            lost value. They are ranked by the player&apos;s <em>own</em>{" "}
            projected points, not by value: value is measured against
            replacement level, which also moves, so when it rises every player
            at that position loses value without changing at all. In real data,
            four elite running backs once showed as top &ldquo;fallers&rdquo;
            for exactly that reason while their own projections moved by about a
            point. Players who are below replacement level both before and after
            are left out, since they have no trade value either way.
          </p>
        </Section>

        <Section title="Where the data comes from">
          <p>
            Projections, trades and roster status come from Sleeper&apos;s
            public API. Weekly injury reports and usage come from{" "}
            <a
              href="https://github.com/nflverse/nflverse-data"
              className="rounded-xs text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-signal hover:decoration-2"
            >
              nflverse
            </a>
            , published under CC BY 4.0; teams are matched to Sleeper&apos;s
            codes and each listing is shortened to its injury, practice status
            and game status. The NFL player list is refreshed at most once a
            day. Weekly projections are saved as a dated snapshot each time they
            are loaded, which is what lets the trending page compare this week
            with last week. Trades come from public redraft leagues found by a
            crawler that starts from a few usernames and follows league members
            outward, stores only Sleeper ids and league settings (never names),
            and stays well under Sleeper&apos;s rate limit.
          </p>
        </Section>

        <Section title="What this version can't do yet">
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Values come from projections only. The trades being collected are
              not used to set prices yet, so these are &ldquo;what the
              projections say&rdquo;, not &ldquo;what managers actually
              pay&rdquo;.
            </li>
            <li>
              In superflex, real trade markets usually value top quarterbacks
              more than this model does, because a second starting quarterback
              is so hard to find.
            </li>
            <li>Kickers and defenses aren&apos;t valued.</li>
            <li>
              The discount for extra players is a hand-picked starting point,
              not yet measured from real trades.
            </li>
          </ul>
        </Section>

        <Section title="What comes next">
          <p>
            The next version learns values from the real trades the crawler
            collects, shows the evidence behind every value (how many trades,
            how recent, how uncertain), and is checked every week against this
            projection-only version. The results of those checks will be
            published on this page.
          </p>
        </Section>
      </div>
    </div>
  );
}

async function LiveNumbersFromApi() {
  return <LiveNumbers result={await getMethodology()} />;
}

function Section({
  id,
  title,
  children,
}: {
  id?: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="font-display text-2xl font-bold text-balance text-ink">
        {title}
      </h2>
      <div className="mt-3 text-ink-muted">{children}</div>
    </section>
  );
}

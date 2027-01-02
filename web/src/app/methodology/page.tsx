import { TEXT_LINK_CLASSES } from "@/components/ui/styles";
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

      <div className="space-y-10 leading-relaxed text-pretty">
        <Section title="What a value means">
          <p>
            A player&apos;s value is how many more fantasy points they should
            score from this week to the end of the fantasy season than a{" "}
            <em>replacement-level</em> player at his position: the best one you
            could pick up for free. Values depend on your league&apos;s format
            (number of teams, points per reception, and superflex), so the same
            player has a different value in different leagues.
          </p>
        </Section>

        <Section title="Where the expected points come from">
          <p>
            Each week&apos;s projection is mixed with what the player has really
            averaged. The projection counts as 20 games, and every game played
            this season counts as one, so results matter more as the season goes
            on. Last season counts too, as at most four games. In week 1 that
            means values lean on projections and last season; a rookie starts on
            projections alone.
          </p>
          <p className="mt-4">
            We checked this against the rest of the 2026 season from a
            mid-October snapshot. For players projected for 5 or more points a
            game it was a tie: the average miss was 2.86 points a game with
            results mixed in and 2.89 without, too close to call an improvement.
            For players projected for less, it was better: 1.68 against 1.80.
            Using results alone was clearly worse. The 20-game weight was picked
            with those numbers in view, so next season is the real test.
          </p>
          <p className="mt-4">
            This week&apos;s number is different: it is the plain projection for
            one game, with the opponent named. It&apos;s there to help with your
            lineup and doesn&apos;t move the arrow, except in week 17, when
            it&apos;s the only week left. We don&apos;t call a matchup easy or
            hard, because we haven&apos;t measured that.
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
            The arrow answers one question: whose players are worth more from
            now on? In weeks 2 to 16 the trained model below decides it, and the
            percentage under the arrow is its estimate of how often that side
            comes out ahead. From 50% to 54% we call it basically a coin flip.
          </p>
          <p className="mt-4">
            When the model has nothing to say (week 1, week 17, kickers and
            defenses, or a player it has no numbers for), projections decide
            instead. Each side&apos;s values are added up, with a discount for
            extra pieces, because two decent players compete for the lineup
            spots that one star fills. We haven&apos;t tested a percentage for
            that method, so it never shows one.
          </p>
          <p className="mt-4">
            With a Sleeper league synced, we also fill your best lineup before
            and after the trade. A trade can win on value and still make your
            lineup worse. When the two disagree, the first sentence says so.
          </p>
        </Section>

        <Section id="trained-model" title="The trained model">
          <p>
            It&apos;s a machine learning model that studied five seasons of NFL
            stats (2021 to 2025): how a player&apos;s production so far, role,
            injuries and missed games relate to what he does in the weeks after.
            For each trade it estimates both sides&apos; points above a free
            agent through week 16. It can&apos;t see news that isn&apos;t in the
            stats or injury reports yet.
          </p>
        </Section>

        <Section id="how-often-right" title="How often we're right">
          <p>
            We took 2,920 real trades made in public Sleeper leagues from
            mid-October 2026 on, had each method pick a side using only what was
            known that day, and checked which side&apos;s players really scored
            more above a free agent through week 16.
          </p>
          <AccuracyTable
            caption="Share of trades where each method picked the side that came out ahead"
            head={["Method", "Right"]}
            rows={[
              ["Trained model (decides weeks 2 to 16)", "62.1%"],
              ["Comparing season averages", "58.7%"],
              ["Projections (the backup)", "57.7%"],
            ]}
          />
          <p className="mt-4">
            So it&apos;s wrong on almost four trades in ten. With this many
            trades, the model&apos;s true rate is probably between 58.6% and
            65.4%. What matters as much is whether its percentages can be
            believed:
          </p>
          <AccuracyTable
            caption="How often the model's pick came out ahead, by how sure it said it was"
            head={["It said", "It happened"]}
            rows={[
              ["53%", "54%"],
              ["57%", "60%"],
              ["62%", "60%"],
              ["67%", "68%"],
              ["78%", "76%"],
            ]}
          />
          <p className="mt-4">
            The bigger test was less kind. On 5,325 trades from the whole 2026
            season, the first version was right 60.3% of the time against 56.9%
            for season averages, and it failed one of the two checks we set
            beforehand: its percentages were too cautious. We adjusted them
            afterwards. The 2,920 trades above are the ones made once we had
            saved projections, so all three methods could be compared.
          </p>
          <p className="mt-4">
            Three things to know about these numbers. The percentages were
            adjusted using trades that include these ones, so next season is
            their first fully fair test. Projections may be a little better than
            they look here, because we only had ones saved in mid-October. And
            weeks 1 and 17 weren&apos;t tested at all.
          </p>
        </Section>

        <Section title="How good our team rankings are">
          <p>
            We ranked every team in 398 randomly drawn leagues by its week 6
            roster, then checked who could have scored the most in weeks 7 to
            14. Our ranking did slightly better than adding up trade value. It
            did worse than simply looking at who had scored the most points so
            far. So treat a team&apos;s rank as a look at its roster, and its
            points so far as the better guide to what comes next.
          </p>
          <AccuracyTable
            caption="How well each ranking matched the rest of the season (1 is perfect, 0 is random)"
            head={["Ranking", "Match"]}
            rows={[
              ["Points scored so far", "0.49"],
              ["Ours: best projected lineup", "0.43"],
              ["Total trade value", "0.42"],
            ]}
          />
          <p className="mt-4">
            We planned this comparison in October but rebuilt the rosters
            afterwards from Sleeper&apos;s records. Our projections were saved
            before most of week 6 was played, while the points include all of
            it, which helps the points a little.
          </p>
        </Section>

        <Section title="Facts beside the answer">
          <p>
            Under a trade you&apos;ll find what to know about each player: their
            roster status on Sleeper, their team&apos;s weekly injury report
            with practice participation, their share of the team&apos;s targets
            (and carries, for running backs), and the teammates their production
            depends on. None of it is subtracted from a value a second time. The
            projections and the model may already account for an injury, and
            counting it again would double it.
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
            before. Risers and fallers compare each player&apos;s expected
            rest-of-season points now with an earlier snapshot, over the same
            remaining weeks, so a week of games being played never looks like
            lost value. A big game can still move a player, because results
            count. They are ranked by the player&apos;s <em>own</em> expected
            points, not by value: value is measured against replacement level,
            which also moves, so when it rises every player at that position
            loses value without changing at all. In real data, four elite
            running backs once showed as top &ldquo;fallers&rdquo; for exactly
            that reason while their own projections moved by about a point.
            Players who are below replacement level both before and after are
            left out, since they have no trade value either way.
          </p>
        </Section>

        <Section title="Where the data comes from">
          <p>
            Projections, weekly results, trades and roster status come from
            Sleeper&apos;s public API. Weekly injury reports and usage come from{" "}
            <a
              href="https://github.com/nflverse/nflverse-data"
              className={TEXT_LINK_CLASSES}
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
              The trades being collected are not used to set prices yet, so
              values are &ldquo;what a player should score&rdquo;, not
              &ldquo;what managers actually pay&rdquo;.
            </li>
            <li>
              In superflex, real trade markets usually value top quarterbacks
              more than this model does, because a second starting quarterback
              is so hard to find.
            </li>
            <li>Kickers and defenses aren&apos;t valued.</li>
            <li>
              Before week 1 there are no practice reports: teams start
              publishing them that week, and we have no source for training
              camp.
            </li>
            <li>
              The backup&apos;s discount for extra players is a hand-picked
              starting point, not yet measured from real trades.
            </li>
          </ul>
        </Section>

        <Section title="What comes next">
          <p>
            In the 2027 season we&apos;ll save projections every week, freeze
            the method before week 1, and score it once at the end on trades
            nobody has seen. The result goes on this page whether it&apos;s
            better or worse than the numbers above.
          </p>
        </Section>
      </div>
    </div>
  );
}

async function LiveNumbersFromApi() {
  return <LiveNumbers result={await getMethodology()} />;
}

/** A small table that fits a phone without scrolling: one label and one number per row. */
function AccuracyTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: readonly [string, string];
  rows: readonly (readonly [string, string])[];
}) {
  return (
    <table className="mt-4 w-full max-w-md text-left">
      <caption className="pb-2 text-left text-sm">{caption}</caption>
      <thead>
        <tr className="border-b border-rule text-sm">
          <th scope="col" className="py-2 pr-4 font-medium">
            {head[0]}
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            {head[1]}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-b border-rule">
            <th scope="row" className="py-2 pr-4 font-normal text-ink">
              {label}
            </th>
            <td className="py-2 text-right font-semibold text-ink tabular-nums">
              {value}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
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
      <h2 className="text-xl font-semibold text-balance text-ink">{title}</h2>
      <div className="mt-3 text-ink-muted">{children}</div>
    </section>
  );
}

import Link from "next/link";

const FOOTER_LINKS = [
  { href: "/leagues", label: "League" },
  { href: "/calculator", label: "Calculator" },
  { href: "/rankings", label: "Rankings" },
  { href: "/trending", label: "Trending" },
  { href: "/methodology", label: "Methodology" },
] as const;

const LINK_CLASSES =
  "rounded-sm text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-signal hover:decoration-2";

export function SiteFooter() {
  return (
    <footer className="border-t border-rule">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-sm text-ink-muted sm:px-6 md:flex-row md:justify-between lg:px-8">
        <div className="max-w-xl space-y-2">
          <p className="font-display text-base font-bold text-ink">
            Fantasy Magic
          </p>
          <p>
            Values are experimental: model v0 uses projections only, not yet
            real trades. See the{" "}
            <Link href="/methodology" className={LINK_CLASSES}>
              methodology
            </Link>{" "}
            for what that means.
          </p>
          {/* Sleeper's terms ask for this credit wherever its data is shown. */}
          <p>
            Data from{" "}
            <a href="https://sleeper.com" className={LINK_CLASSES}>
              Sleeper
            </a>
            , with injury reports and usage from{" "}
            {/* nflverse's CC BY 4.0 licence asks for this credit. */}
            <a
              href="https://github.com/nflverse/nflverse-data"
              className={LINK_CLASSES}
            >
              nflverse
            </a>{" "}
            (CC BY 4.0). Not affiliated with either.
          </p>
        </div>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 md:flex-col md:items-end">
            {FOOTER_LINKS.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="rounded-sm hover:text-ink hover:underline hover:underline-offset-4"
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}

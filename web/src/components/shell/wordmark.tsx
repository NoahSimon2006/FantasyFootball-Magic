import Link from "next/link";

/** Two arrows passing each other: a trade. Used in the logo and between the two teams. */
export function SwapIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={className}>
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M3.5 7h12m-3.25-3.5L15.75 7l-3.5 3.5M16.5 13h-12m3.25-3.5L4.25 13l3.5 3.5"
      />
    </svg>
  );
}

/** The logo: it is the home link, so the nav has no separate "Home" item. */
export function Wordmark() {
  return (
    <Link
      href="/"
      className="flex h-14 items-center gap-2.5 rounded-control text-lg font-bold tracking-tight text-ink md:h-16"
    >
      <span className="grid size-8 place-items-center rounded-control bg-accent text-on-accent">
        <SwapIcon className="size-4.5" />
      </span>
      Fantasy Magic
    </Link>
  );
}

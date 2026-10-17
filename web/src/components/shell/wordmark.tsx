import Link from "next/link";

/** The text wordmark: it is the home link, so the nav has no separate "Home" item. */
export function Wordmark() {
  return (
    <Link
      href="/"
      className="flex h-14 items-center rounded-sm font-display text-lg font-bold md:h-16"
    >
      Fantasy Magic
    </Link>
  );
}

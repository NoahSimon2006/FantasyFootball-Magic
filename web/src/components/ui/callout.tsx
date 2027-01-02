import type { ReactNode } from "react";

/** A short note about what is on screen, such as a verdict that is now out of date. */
export function Callout({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-control bg-link-soft px-4 py-3 text-sm text-pretty text-ink">
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
        className="mt-px size-4.5 shrink-0 text-link"
      >
        <path
          fill="currentColor"
          d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm-.9 3.6a.9.9 0 1 1 1.8 0 .9.9 0 0 1-1.8 0Zm.1 2.7h1.6v6.6H9.2V7.8Z"
        />
      </svg>
      <div>{children}</div>
    </div>
  );
}

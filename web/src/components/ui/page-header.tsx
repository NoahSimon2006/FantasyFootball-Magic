import type { ReactNode } from "react";

/**
 * The top of a page: its one <h1>, an optional one-line description, and optional extra
 * content underneath (such as the league-format picker).
 */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="pt-10 pb-6 sm:pt-14 sm:pb-8">
      <h1 className="font-display text-3xl leading-tight font-bold text-balance text-ink sm:text-4xl">
        {title}
      </h1>
      {description ? (
        <p className="mt-3 max-w-2xl text-lg text-ink-muted text-pretty">
          {description}
        </p>
      ) : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </header>
  );
}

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
    <header className="pt-8 pb-6 sm:pt-12">
      <h1 className="text-3xl leading-tight font-bold text-ink sm:text-4xl">
        {title}
      </h1>
      {description ? (
        <p className="mt-2 max-w-2xl text-base text-ink-muted sm:text-lg text-pretty">
          {description}
        </p>
      ) : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </header>
  );
}

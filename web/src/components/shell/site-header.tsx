import { Suspense } from "react";

import { NavLinks, SiteNav } from "./site-nav";
import { Wordmark } from "./wordmark";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-paper">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between px-4 sm:px-6 md:flex-nowrap lg:px-8">
        <Wordmark />
        {/* usePathname() can suspend under any future route with unknown dynamic params
            (cacheComponents). The boundary keeps the rest of the header prerendered. */}
        <Suspense fallback={<NavLinks pathname={null} />}>
          <SiteNav />
        </Suspense>
      </div>
    </header>
  );
}

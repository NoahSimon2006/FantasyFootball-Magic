import { connection } from "next/server";

import { TopValues } from "./top-values";
import { getTopValues } from "./top-values-data";

/**
 * The home page's top-10 table, read from the API at request time (render inside <Suspense>).
 *
 * The other pages wait for `searchParams` or `params`, which keeps them out of `next build`.
 * This one reads nothing from the request, so without connection() Next.js would run the
 * cached read while prerendering, and the build would fail whenever the API is down.
 */
export async function LiveTopValues() {
  await connection();
  return <TopValues result={await getTopValues()} />;
}

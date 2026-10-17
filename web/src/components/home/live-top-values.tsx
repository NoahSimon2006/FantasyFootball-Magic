import { TopValues } from "./top-values";
import { getTopValues } from "./top-values-data";

/** The home page's top-10 table, read from the API at request time (render inside <Suspense>). */
export async function LiveTopValues() {
  return <TopValues result={await getTopValues()} />;
}

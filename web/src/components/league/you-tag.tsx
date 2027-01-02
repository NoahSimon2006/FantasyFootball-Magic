/**
 * Marks the visitor's team in words, so a lime bar is never the only signal.
 * Plain markup with no hooks, so both server and client components can use it.
 */
export function YouTag() {
  return (
    <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-xs font-semibold text-on-accent">
      You
    </span>
  );
}

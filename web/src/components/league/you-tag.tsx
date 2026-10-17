/**
 * Marks the visitor's team in words, so a solid bar or a rule is never the only signal.
 * Plain markup with no hooks, so both server and client components can use it.
 */
export function YouTag() {
  return (
    <span className="shrink-0 rounded-xs bg-ink px-1 py-px text-[0.6875rem] leading-4 font-semibold text-paper">
      You
    </span>
  );
}

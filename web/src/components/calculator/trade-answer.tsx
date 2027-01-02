import type { ReactNode } from "react";

import { Spinner } from "@/components/ui/spinner";
import { PANEL_CLASSES } from "@/components/ui/styles";

import {
  answerHeadline,
  arrowPosition,
  backupText,
  confidenceText,
  notCountedText,
  type Voice,
} from "./answer-words";
import type { TradeEvaluation } from "./evaluate-trade";
import { formatPoints } from "./number-format";
import type { TradeSide } from "./trade-rules";

/**
 * The live answer under the two boxes: an arrow that swings towards whoever is winning on
 * value, then the same thing in words and how sure we are. `actions` is the Evaluate row.
 */
export function TradeAnswerPanel({
  evaluation,
  voice,
  stale = false,
  emptyText,
  actions,
}: {
  /** Null while there is nothing to weigh, or the first answer is loading. */
  evaluation: TradeEvaluation | null;
  voice: Voice;
  /** The trade has changed and the next answer is loading. */
  stale?: boolean;
  /** Shown when `evaluation` is null; null means "loading". */
  emptyText: string | null;
  actions: ReactNode;
}) {
  const answer = evaluation?.answer ?? null;
  return (
    <section
      aria-label="Who is winning"
      aria-busy={stale || (answer === null && emptyText === null)}
      className={`${PANEL_CLASSES} p-5 sm:p-8`}
    >
      {evaluation === null || answer === null ? (
        <p className="flex min-h-44 items-center justify-center gap-2.5 text-center text-pretty text-ink-muted">
          {emptyText ?? (
            <>
              <Spinner />
              Weighing the trade…
            </>
          )}
        </p>
      ) : (
        <div
          className={`transition-opacity duration-200 ${stale ? "opacity-55" : ""}`}
        >
          <ArrowTrack position={arrowPosition(answer)} winner={answer.winner} />
          <div className="mt-3 flex items-start justify-between gap-4 text-sm">
            {(["a", "b"] as const).map((side) => (
              <p
                key={side}
                className={`min-w-0 text-ink-muted ${side === "b" ? "text-right" : ""}`}
              >
                <span className="block font-semibold wrap-anywhere text-ink">
                  {voice.names[side]}
                </span>
                gets{" "}
                {formatPoints(side === "a" ? answer.value_a : answer.value_b)}{" "}
                in value
              </p>
            ))}
          </div>

          <div className="mt-5 text-center">
            <h2
              className={`text-3xl leading-tight font-bold wrap-anywhere sm:text-4xl ${
                answer.winner === "a"
                  ? "text-win"
                  : answer.winner === "b"
                    ? "text-lose"
                    : "text-ink"
              }`}
            >
              {answerHeadline(answer, voice)}
            </h2>
            {confidenceText(answer) !== null ? (
              <p className="mt-1 text-lg font-semibold text-ink">
                {confidenceText(answer)}
              </p>
            ) : null}
            {[
              backupText(answer, evaluation),
              notCountedText(answer, evaluation),
            ].map((text) =>
              text !== null ? (
                <p
                  key={text}
                  className="mx-auto mt-2 max-w-prose text-sm text-pretty text-ink-muted"
                >
                  {text}
                </p>
              ) : null,
            )}
          </div>
        </div>
      )}
      <div className="mt-6 border-t border-rule pt-5">{actions}</div>
    </section>
  );
}

/**
 * The swing. Decorative: the headline says the same. Only transforms move. The marker's
 * wrapper spans the track less half a marker at each end, so moving it by a percentage of
 * itself never takes the marker off the track; the wrapper's own overhang is clipped, or a
 * phone would scroll sideways.
 */
function ArrowTrack({
  position,
  winner,
}: {
  position: number;
  winner: TradeSide | null;
}) {
  const ease =
    "transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]";
  return (
    <div aria-hidden="true" className="relative h-14 overflow-x-clip">
      <div className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-full bg-well">
        <div
          className={`absolute inset-y-0 right-1/2 w-1/2 origin-right bg-win ${ease}`}
          style={{ transform: `scaleX(${Math.max(0, -position)})` }}
        />
        <div
          className={`absolute inset-y-0 left-1/2 w-1/2 origin-left bg-lose ${ease}`}
          style={{ transform: `scaleX(${Math.max(0, position)})` }}
        />
      </div>
      <div className="absolute top-1/2 left-1/2 h-7 w-0.5 -translate-1/2 rounded-full bg-rule-strong" />
      <div
        data-testid="arrow"
        data-winner={winner ?? "none"}
        className={`absolute inset-x-6 inset-y-0 grid place-items-center ${ease}`}
        style={{ transform: `translateX(${position * 50}%)` }}
      >
        <span
          className={`grid size-12 place-items-center rounded-full ring-4 ring-card transition-colors duration-200 ${
            winner === "a"
              ? "bg-win text-on-win"
              : winner === "b"
                ? "bg-lose text-on-lose"
                : "bg-ink text-paper"
          }`}
        >
          <svg viewBox="0 0 20 20" className="size-6">
            <path
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
              d={
                winner === "a"
                  ? "M16 10H4m5-5-5 5 5 5"
                  : winner === "b"
                    ? "M4 10h12m-5-5 5 5-5 5"
                    : "M5 7.5h10M5 12.5h10"
              }
            />
          </svg>
        </span>
      </div>
    </div>
  );
}

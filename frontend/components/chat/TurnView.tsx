"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatTurn } from "@app/shared";
import { AnswerText } from "./AnswerText";
import { CitationCard } from "./CitationCard";

export type TurnState =
  | { kind: "waiting" }
  | { kind: "error"; message: string }
  | { kind: "done"; turn: ChatTurn };

interface TurnViewProps {
  question: string;
  state: TurnState;
  onRetry: () => void;
}

export function TurnView({ question, state, onRetry }: TurnViewProps) {
  return (
    <div className="space-y-3">
      <QuestionBubble text={question} />
      {state.kind === "waiting" && <SearchingPlaceholder />}
      {state.kind === "error" && <ErrorNotice message={state.message} onRetry={onRetry} />}
      {state.kind === "done" && <AnswerBlock turn={state.turn} />}
    </div>
  );
}

function QuestionBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-indigo-600 px-4 py-2 text-sm text-white">
        {text}
      </p>
    </div>
  );
}

function SearchingPlaceholder() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex max-w-3xl items-center gap-3 rounded-2xl rounded-bl-md border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500"
    >
      <span className="flex gap-1" aria-hidden="true">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-500" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-500 [animation-delay:150ms]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-500 [animation-delay:300ms]" />
      </span>
      <span className="animate-pulse">Searching your documents…</span>
    </div>
  );
}

function ErrorNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
      >
        Retry
      </button>
    </div>
  );
}

function AnswerBlock({ turn }: { turn: ChatTurn }) {
  // Hover previews a source; a click pins it so it stays highlighted on touch screens.
  const [hoverN, setHoverN] = useState<number | null>(null);
  const [pinnedN, setPinnedN] = useState<number | null>(null);
  const cardEls = useRef(new Map<number, HTMLDivElement>());
  const highlighted = hoverN ?? pinnedN;

  useEffect(() => {
    if (highlighted === null) return;
    cardEls.current.get(highlighted)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [highlighted]);

  if (!turn.answered) {
    return (
      <div className="flex max-w-3xl gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          aria-hidden="true"
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Not found in your documents</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed">{turn.answer}</p>
        </div>
      </div>
    );
  }

  const citedNumbers = new Set(turn.citations.map((c) => c.n));

  return (
    <div className="max-w-3xl space-y-4">
      <div className="rounded-2xl rounded-bl-md border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <AnswerText
          text={turn.answer}
          citedNumbers={citedNumbers}
          activeN={highlighted}
          onCiteHover={setHoverN}
          onCiteClick={(n) => setPinnedN((prev) => (prev === n ? null : n))}
        />
      </div>

      {turn.citations.length > 0 && (
        <section aria-label="Sources">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Sources</h3>
          <ul className="space-y-2">
            {turn.citations.map((citation) => (
              <li key={citation.n}>
                <CitationCard
                  citation={citation}
                  highlighted={highlighted === citation.n}
                  cardRef={(el: HTMLDivElement | null) => {
                    if (el) cardEls.current.set(citation.n, el);
                    else cardEls.current.delete(citation.n);
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

"use client";

import { Fragment } from "react";
import { parseAnswer } from "./parseMarkers";

interface AnswerTextProps {
  text: string;
  /** Numbers that have a matching citation card; other markers stay as plain text. */
  citedNumbers: ReadonlySet<number>;
  activeN: number | null;
  onCiteHover: (n: number | null) => void;
  onCiteClick: (n: number) => void;
}

/**
 * Renders answer text as React nodes only. The text derives from untrusted documents,
 * so it must never reach dangerouslySetInnerHTML.
 */
export function AnswerText({ text, citedNumbers, activeN, onCiteHover, onCiteClick }: AnswerTextProps) {
  return (
    <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-800">
      {parseAnswer(text).map((segment, i) => {
        if (segment.kind === "text") return <Fragment key={i}>{segment.value}</Fragment>;

        const { n } = segment;
        if (!citedNumbers.has(n)) return <Fragment key={i}>{`[${n}]`}</Fragment>;

        const active = activeN === n;
        return (
          <sup key={i} className="mx-0.5">
            <button
              type="button"
              aria-label={`Source ${n}`}
              onMouseEnter={() => onCiteHover(n)}
              onMouseLeave={() => onCiteHover(null)}
              onFocus={() => onCiteHover(n)}
              onBlur={() => onCiteHover(null)}
              onClick={() => onCiteClick(n)}
              className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                active
                  ? "bg-indigo-600 text-white"
                  : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
              }`}
            >
              {n}
            </button>
          </sup>
        );
      })}
    </div>
  );
}

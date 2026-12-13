"use client";

import { useState, type Ref } from "react";
import type { Citation } from "@app/shared";

/** Scores at or above this read as a strong match. Shown as wording only, never as a number. */
const STRONG_MATCH_THRESHOLD = 0.6;
/** Snippets shorter than this fit in three lines, so no "Show more" toggle is needed. */
const COLLAPSE_THRESHOLD_CHARS = 120;

export function matchLabel(score: number): "Strong match" | "Partial match" {
  return score >= STRONG_MATCH_THRESHOLD ? "Strong match" : "Partial match";
}

interface CitationCardProps {
  citation: Citation;
  highlighted: boolean;
  cardRef?: Ref<HTMLDivElement>;
}

export function CitationCard({ citation, highlighted, cardRef }: CitationCardProps) {
  const [expanded, setExpanded] = useState(false);
  const label = matchLabel(citation.score);
  const canCollapse = citation.snippet.length > COLLAPSE_THRESHOLD_CHARS;

  return (
    <div
      ref={cardRef}
      className={`rounded-lg border bg-white px-4 py-3 text-sm transition-shadow ${
        highlighted ? "border-indigo-400 shadow-md ring-2 ring-indigo-200" : "border-slate-200"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 break-all font-medium text-slate-800">
          <span className="text-indigo-600">[{citation.n}]</span> {citation.filename} · p. {citation.pageNumber}
        </p>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
            label === "Strong match" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"
          }`}
        >
          {label}
        </span>
      </div>

      <p
        className={`mt-2 whitespace-pre-wrap break-words text-slate-600 ${expanded ? "" : "line-clamp-3"}`}
      >
        {citation.snippet}
      </p>

      {canCollapse && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 rounded text-xs font-medium text-indigo-600 hover:text-indigo-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

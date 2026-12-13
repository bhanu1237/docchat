"use client";

import { type ChangeEvent, useRef } from "react";
import type { DocumentDTO } from "@app/shared";
import { ACCEPTED_FILE_TYPES } from "@/lib/api";
import { StatusBadge } from "./StatusBadge";
import { plural, relativeTime } from "./helpers";

interface Props {
  doc: DocumentDTO;
  busy: boolean;
  onPickReplacement: (doc: DocumentDTO, file: File) => void;
  onDelete: (doc: DocumentDTO) => void;
}

export function DocumentRow({ doc, busy, onPickReplacement, onDelete }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  const meta: string[] = [];
  if (doc.status === "ready") {
    if (doc.pageCount !== null) meta.push(plural(doc.pageCount, "page"));
    if (doc.chunkCount !== null) meta.push(plural(doc.chunkCount, "chunk"));
  }
  meta.push(`Updated ${relativeTime(doc.updatedAt)}`);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Clear so picking the same file again still fires onChange.
    e.target.value = "";
    if (file) onPickReplacement(doc, file);
  }

  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          className="mt-0.5 size-5 shrink-0 text-slate-400"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
          />
        </svg>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-slate-900" title={doc.filename}>
              {doc.filename}
            </p>
            {doc.version > 1 && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                v{doc.version}
              </span>
            )}
          </div>
          {doc.status === "failed" && doc.error && (
            <p className="mt-1 text-sm text-red-600">{doc.error}</p>
          )}
          <p className="mt-1 text-xs text-slate-500">{meta.join(" · ")}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
        <StatusBadge status={doc.status} />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Replace
        </button>
        <button
          type="button"
          onClick={() => onDelete(doc)}
          disabled={busy}
          className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
        >
          Delete
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_FILE_TYPES}
          className="hidden"
          onChange={handleFileChange}
        />
      </div>
    </li>
  );
}

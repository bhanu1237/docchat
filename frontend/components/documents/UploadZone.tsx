"use client";

import { type ChangeEvent, type DragEvent, useRef, useState } from "react";
import type { DocumentDTO } from "@app/shared";
import { ACCEPTED_FILE_TYPES, MAX_UPLOAD_MB, api } from "@/lib/api";
import { errorMessage, validateFile } from "./helpers";

interface Props {
  onUploaded: (doc: DocumentDTO) => void;
}

interface Item {
  key: number;
  name: string;
  status: "uploading" | "error";
  message?: string;
}

export function UploadZone({ onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nextKey = useRef(0);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);

  // Uploads run one at a time so the server and the user see a clear order.
  async function handleFiles(files: File[]) {
    if (files.length === 0) return;

    const rejected: Item[] = [];
    const accepted: { key: number; file: File }[] = [];
    for (const file of files) {
      const key = nextKey.current++;
      const reason = validateFile(file);
      if (reason) rejected.push({ key, name: file.name, status: "error", message: reason });
      else accepted.push({ key, file });
    }

    setItems((prev) => [
      ...prev,
      ...rejected,
      ...accepted.map(({ key, file }) => ({ key, name: file.name, status: "uploading" as const })),
    ]);

    for (const { key, file } of accepted) {
      try {
        const doc = await api.uploadDocument(file);
        setItems((prev) => prev.filter((i) => i.key !== key));
        onUploaded(doc);
      } catch (e) {
        const message = errorMessage(e);
        setItems((prev) => prev.map((i) => (i.key === key ? { ...i, status: "error", message } : i)));
      }
    }
  }

  function dismiss(key: number) {
    setItems((prev) => prev.filter((i) => i.key !== key));
  }

  return (
    <div>
      <div
        onDragOver={(e: DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e: DragEvent<HTMLDivElement>) => {
          // Child elements fire dragleave too; only clear when the pointer leaves the zone.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e: DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(Array.from(e.dataTransfer.files));
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors ${
          dragging ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white"
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          className="size-8 text-slate-400"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5"
          />
        </svg>
        <p className="text-sm text-slate-700">Drag files here, or</p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Choose files
        </button>
        <p className="text-xs text-slate-500">
          PDF, DOCX, TXT or Markdown · up to {MAX_UPLOAD_MB} MB each
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_FILE_TYPES}
          className="hidden"
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            // Clear so picking the same file again still fires onChange.
            e.target.value = "";
            void handleFiles(files);
          }}
        />
      </div>

      {items.length > 0 && (
        <ul aria-live="polite" className="mt-3 space-y-2">
          {items.map((item) => (
            <li
              key={item.key}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm"
            >
              {item.status === "uploading" ? (
                <>
                  <span className="flex min-w-0 items-center gap-2 text-slate-700">
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 animate-spin text-indigo-600">
                      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={3} />
                      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
                    </svg>
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">Uploading…</span>
                </>
              ) : (
                <>
                  <span className="min-w-0 text-red-600">{item.message}</span>
                  <button
                    type="button"
                    onClick={() => dismiss(item.key)}
                    aria-label={`Dismiss error for ${item.name}`}
                    className="shrink-0 rounded px-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                  >
                    ×
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

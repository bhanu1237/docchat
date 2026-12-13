"use client";

import type { KeyboardEvent, Ref } from "react";

/** Matches the backend limit (question: 1–2000 chars). */
export const MAX_QUESTION_CHARS = 2000;
/** Show the character counter once the user is close to the limit. */
const COUNTER_THRESHOLD = 1600;

interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  disabled: boolean;
  textareaRef?: Ref<HTMLTextAreaElement>;
}

export function ChatInput({ value, onChange, onSubmit, disabled, textareaRef }: ChatInputProps) {
  const canSend = !disabled && value.trim().length > 0;

  function send() {
    if (canSend) onSubmit(value);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter inserts a newline. Ignore Enter while an IME is composing text.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  return (
    <div className="flex items-end gap-2">
      <div className="relative min-w-0 flex-1">
        <textarea
          ref={textareaRef}
          rows={2}
          value={value}
          maxLength={MAX_QUESTION_CHARS}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-label="Your question"
          placeholder="Ask a question about your documents…"
          className="block max-h-40 w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 pr-16 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        {value.length >= COUNTER_THRESHOLD && (
          <span
            className={`pointer-events-none absolute bottom-2 right-3 text-xs tabular-nums ${
              value.length >= MAX_QUESTION_CHARS ? "text-rose-600" : "text-amber-600"
            }`}
          >
            {value.length}/{MAX_QUESTION_CHARS}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={send}
        disabled={!canSend}
        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        Send
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="h-4 w-4"
        >
          <path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z" />
        </svg>
      </button>
    </div>
  );
}

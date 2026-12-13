"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ChatInput } from "@/components/chat/ChatInput";
import { TurnView, type TurnState } from "@/components/chat/TurnView";
import { api, ApiRequestError } from "@/lib/api";
import type { ChatTurn } from "@app/shared";

const EXAMPLE_QUESTIONS = [
  "Summarize the key points of my document",
  "What are the payment terms?",
  "What does it say about termination?",
];

interface Entry {
  localId: string;
  question: string;
  state: TurnState;
}

let localSeq = 0;
const nextLocalId = () => `local-${++localSeq}`;

function toEntry(turn: ChatTurn): Entry {
  return { localId: turn.id, question: turn.question, state: { kind: "done", turn } };
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  return "Something went wrong. Check your connection and try again.";
}

export default function ChatPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const busy = entries.some((e) => e.state.kind === "waiting");

  // Load history once on mount, oldest first (the API already returns that order).
  useEffect(() => {
    let cancelled = false;
    api
      .history()
      .then((turns) => {
        if (!cancelled) setEntries(turns.map(toEntry));
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the newest message in view whenever the conversation changes.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

  async function runAsk(localId: string, question: string) {
    try {
      const turn = await api.ask(question);
      setEntries((prev) => prev.map((e) => (e.localId === localId ? { ...e, state: { kind: "done", turn } } : e)));
    } catch (err) {
      const message = errorMessage(err);
      setEntries((prev) => prev.map((e) => (e.localId === localId ? { ...e, state: { kind: "error", message } } : e)));
    }
  }

  function submit(value: string) {
    const question = value.trim();
    if (!question || busy || loading) return;
    const localId = nextLocalId();
    setEntries((prev) => [...prev, { localId, question, state: { kind: "waiting" } }]);
    setDraft("");
    void runAsk(localId, question);
  }

  function retry(localId: string, question: string) {
    setEntries((prev) => prev.map((e) => (e.localId === localId ? { ...e, state: { kind: "waiting" } } : e)));
    void runAsk(localId, question);
  }

  function useExample(question: string) {
    setDraft(question);
    textareaRef.current?.focus();
  }

  async function clearChat() {
    setClearing(true);
    setClearError(null);
    try {
      await api.clearHistory();
      setEntries([]);
      setConfirmingClear(false);
    } catch (err) {
      setClearError(errorMessage(err));
    } finally {
      setClearing(false);
    }
  }

  const showEmptyState = !loading && !loadError && entries.length === 0;

  return (
    <AppShell>
      {/* Height is set from the frame's header and padding so the input can sit at the bottom of the visible area. */}
      <div className="flex h-[calc(100dvh-6.5rem)] min-h-[28rem] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 pb-3">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Chat</h1>

          {confirmingClear ? (
            <div className="flex items-center gap-2 text-sm text-slate-700" role="group" aria-label="Confirm clear">
              <span>Clear all?</span>
              <button
                type="button"
                onClick={clearChat}
                disabled={clearing}
                className="rounded-lg bg-rose-600 px-3 py-1 font-medium text-white shadow-sm transition-colors hover:bg-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-60"
              >
                {clearing ? "Clearing…" : "Yes"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingClear(false)}
                disabled={clearing}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingClear(true)}
              disabled={busy || loading || entries.length === 0}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear chat
            </button>
          )}
        </div>

        {clearError && (
          <p role="alert" className="mb-2 text-sm text-rose-700">
            {clearError}
          </p>
        )}

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto rounded-lg">
          {loading && <p className="py-10 text-center text-sm text-slate-500">Loading conversation…</p>}

          {loadError && (
            <p role="alert" className="py-10 text-center text-sm text-rose-700">
              {loadError}
            </p>
          )}

          {showEmptyState && (
            <div className="mx-auto max-w-xl py-10 text-center">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900">Ask your documents anything</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Answers come only from the files you uploaded, and each one shows the passages it came from. If your
                documents don&apos;t cover a question, you&apos;ll be told rather than given a guess.
              </p>

              <div className="mt-6 flex flex-col items-center gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
                {EXAMPLE_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => useExample(q)}
                    className="rounded-full border border-slate-300 bg-white px-4 py-1.5 text-sm text-slate-700 shadow-sm transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <p className="mt-6 text-sm text-slate-500">
                Make sure your documents show as <span className="font-medium text-slate-700">Ready</span> first.{" "}
                <Link href="/documents" className="font-medium text-indigo-600 hover:text-indigo-800 hover:underline">
                  Go to Documents
                </Link>
              </p>
            </div>
          )}

          {entries.length > 0 && (
            <div className="mx-auto max-w-3xl space-y-8 px-1 py-4">
              {entries.map((entry) => (
                <TurnView
                  key={entry.localId}
                  question={entry.question}
                  state={entry.state}
                  onRetry={() => retry(entry.localId, entry.question)}
                />
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-slate-200 bg-white pt-3">
          <div className="mx-auto max-w-3xl">
            <ChatInput
              value={draft}
              onChange={setDraft}
              onSubmit={submit}
              disabled={busy || loading}
              textareaRef={textareaRef}
            />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

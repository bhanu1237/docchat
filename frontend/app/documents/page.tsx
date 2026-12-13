"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { DocumentDTO } from "@app/shared";
import { MAX_UPLOAD_MB, api } from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/documents/ConfirmDialog";
import { DocumentList } from "@/components/documents/DocumentList";
import { UploadZone } from "@/components/documents/UploadZone";
import { errorMessage, validateFile } from "@/components/documents/helpers";

const POLL_MS = 2000;
const POLL_BACKOFF_MS = 10_000;

type PendingAction = { kind: "replace"; doc: DocumentDTO; file: File } | { kind: "delete"; doc: DocumentDTO };

export default function DocumentsPage() {
  // null until the first successful list response.
  const [docs, setDocs] = useState<DocumentDTO[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);

  // Guards against setState after unmount, including responses that arrive late.
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Resolves true on success so the poller can back off after a failure.
  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const list = await api.listDocuments();
      if (!alive.current) return true;
      setDocs(list);
      setLoadError(null);
      return true;
    } catch (e) {
      if (alive.current) setLoadError(errorMessage(e));
      return false;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Poll only while something is still being ingested. Chained setTimeout (not setInterval) so a new
  // request never starts while one is in flight; backs off after a failed refresh.
  const hasProcessing = docs?.some((d) => d.status === "processing") ?? false;
  useEffect(() => {
    if (!hasProcessing) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      const ok = await refresh();
      if (cancelled) return;
      timer = window.setTimeout(() => void tick(), ok ? POLL_MS : POLL_BACKOFF_MS);
    };
    timer = window.setTimeout(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [hasProcessing, refresh]);

  function handleUploaded(doc: DocumentDTO) {
    setDocs((prev) => [doc, ...(prev ?? []).filter((d) => d.id !== doc.id)]);
  }

  function handlePickReplacement(doc: DocumentDTO, file: File) {
    setActionError(null);
    const reason = validateFile(file);
    if (reason) {
      setActionError(reason);
      return;
    }
    setPending({ kind: "replace", doc, file });
  }

  function handleRequestDelete(doc: DocumentDTO) {
    setActionError(null);
    setPending({ kind: "delete", doc });
  }

  async function handleConfirm() {
    const action = pending;
    if (!action) return;
    setBusy(true);
    setActionError(null);
    try {
      if (action.kind === "replace") {
        await api.replaceDocument(action.doc.id, action.file);
        await refresh();
      } else {
        await api.deleteDocument(action.doc.id);
        if (alive.current) setDocs((prev) => (prev ?? []).filter((d) => d.id !== action.doc.id));
      }
    } catch (e) {
      if (alive.current) setActionError(errorMessage(e));
    } finally {
      if (alive.current) {
        setBusy(false);
        setPending(null);
      }
    }
  }

  const hasReady = docs?.some((d) => d.status === "ready") ?? false;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Your documents</h1>
            <p className="mt-1 text-sm text-slate-600">
              Upload PDF, DOCX, TXT or Markdown files (max {MAX_UPLOAD_MB} MB). Only you can see them.
            </p>
          </div>
          {hasReady && (
            <Link
              href="/chat"
              className="inline-flex shrink-0 items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Ask a question →
            </Link>
          )}
        </header>

        <section className="mt-6">
          <UploadZone onUploaded={handleUploaded} />
        </section>

        {actionError && (
          <div
            role="alert"
            className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <p>{actionError}</p>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss"
              className="shrink-0 rounded px-1.5 text-red-700 hover:bg-red-100"
            >
              ×
            </button>
          </div>
        )}

        <section className="mt-6">
          {docs === null ? (
            loadError ? (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-6 py-8 text-center">
                <p className="text-sm text-red-700">Couldn’t load your documents. {loadError}</p>
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Retry
                </button>
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-slate-500">Loading your documents…</p>
            )
          ) : (
            <>
              {loadError && (
                <div role="alert" className="mb-3 flex items-center justify-between gap-3 text-sm text-red-700">
                  <p>Couldn’t refresh the list. {loadError}</p>
                  <button
                    type="button"
                    onClick={() => void refresh()}
                    className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Retry
                  </button>
                </div>
              )}
              <DocumentList
                documents={docs}
                busy={busy}
                onPickReplacement={handlePickReplacement}
                onDelete={handleRequestDelete}
              />
            </>
          )}
        </section>
      </div>

      {pending?.kind === "replace" && (
        <ConfirmDialog
          title="Replace document?"
          description={
            <>
              Replace “{pending.doc.filename}” with “{pending.file.name}”? The old version and any chat answers based
              on it will be removed.
            </>
          }
          confirmLabel="Replace"
          busy={busy}
          onConfirm={() => void handleConfirm()}
          onCancel={() => setPending(null)}
        />
      )}
      {pending?.kind === "delete" && (
        <ConfirmDialog
          title="Delete document?"
          destructive
          description={
            <>
              Delete “{pending.doc.filename}”? This permanently removes the document, everything extracted from it, and
              chat answers that cite it. This can&apos;t be undone.
            </>
          }
          confirmLabel="Delete"
          busy={busy}
          onConfirm={() => void handleConfirm()}
          onCancel={() => setPending(null)}
        />
      )}
    </AppShell>
  );
}

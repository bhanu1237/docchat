import type { DocumentStatus } from "@app/shared";

const STYLES: Record<DocumentStatus, string> = {
  processing: "bg-amber-50 text-amber-800 ring-amber-600/20",
  ready: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  failed: "bg-red-50 text-red-700 ring-red-600/20",
};

const LABELS: Record<DocumentStatus, string> = {
  processing: "Processing…",
  ready: "Ready",
  failed: "Failed",
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STYLES[status]}`}
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full bg-current ${status === "processing" ? "animate-pulse" : ""}`}
      />
      {LABELS[status]}
    </span>
  );
}

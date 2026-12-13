"use client";

import type { DocumentDTO } from "@app/shared";
import { DocumentRow } from "./DocumentRow";

interface Props {
  documents: DocumentDTO[];
  busy: boolean;
  onPickReplacement: (doc: DocumentDTO, file: File) => void;
  onDelete: (doc: DocumentDTO) => void;
}

export function DocumentList({ documents, busy, onPickReplacement, onDelete }: Props) {
  if (documents.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
        <p className="text-sm font-medium text-slate-900">No documents yet</p>
        <p className="mt-1 text-sm text-slate-600">
          Drop a file into the upload area above to get started. Once it&apos;s ready, you can ask questions about it.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
      {documents.map((doc) => (
        <DocumentRow
          key={doc.id}
          doc={doc}
          busy={busy}
          onPickReplacement={onPickReplacement}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}

"use client";

import { useState } from "react";
import { Card } from "./ui";

type BackupKind = "database" | "files";

// Give eligible administrators separate downloads for database records and uploaded files.
export function Backups({ database, onDone }: { database: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState<BackupKind>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function download(kind: BackupKind) {
    setBusy(kind);
    setMessage("");
    setError("");
    try {
      const response = await fetch(`/api/chms/backup?kind=${kind}`, { method: "POST", cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "The backup could not be created. Try again.");
      }
      const extension = kind === "database" ? "sql" : "tar.gz";
      const filename = response.headers.get("Content-Disposition")?.match(/filename="([\w.-]+)"/)?.[1];
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename || `upci-overcomers-${kind}.${extension}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setMessage("Backup download started.");
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The backup could not be completed.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Card title="Backups">
      <p className="muted">The SQL backup contains database records. The file archive contains uploaded receipts, envelope drafts, and member photos.</p>
      <div className="portal-tabs">
        <button className="btn btn-dark" type="button" disabled={!database || Boolean(busy)} onClick={() => void download("database")}>
          {busy === "database" ? "Preparing database backup…" : "Back up database"}
        </button>
        <button className="btn btn-outline" type="button" disabled={Boolean(busy)} onClick={() => void download("files")}>
          {busy === "files" ? "Preparing file archive…" : "Back up uploaded files"}
        </button>
      </div>
      {!database && <p className="muted form-message">Set up the server database connection to enable SQL backups.</p>}
      {message && <p role="status" className="form-message">{message}</p>}
      {error && <p role="alert" className="form-message form-error">{error}</p>}
    </Card>
  );
}

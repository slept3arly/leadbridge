"use client";

import { useState } from "react";

export function MonthlyReportDownload() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/export?type=monthly-daily-activity&format=xlsx", { cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string; details?: { requestId?: string } } | null;
        const reference = body?.details?.requestId ? ` Reference: ${body.details.requestId}.` : "";
        throw new Error(`${body?.error ?? "Monthly report could not be generated."}${reference}`);
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const responseFilename = disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? "monthly-daily-activity.xlsx";
      const filename = responseFilename.toLowerCase().endsWith(".xlsx")
        ? responseFilename
        : `${responseFilename.replace(/\.[^.]+$/, "")}.xlsx`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Monthly report could not be generated.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" onClick={download} disabled={loading} className="min-h-9 rounded-md border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface)] disabled:cursor-wait disabled:opacity-60">
      {loading ? "Generating…" : "Monthly Report"}
    </button>
    {error && <span role="alert" className="w-full text-xs text-[var(--color-danger)]">{error}</span>}
  </div>;
}

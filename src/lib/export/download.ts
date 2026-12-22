import type { ExportCategoryId } from "@/lib/export/registry";
import type { ExportFormat } from "@/lib/export/output";

export function getExportDownloadMetadata(category: ExportCategoryId, format: ExportFormat, now = new Date()) {
  const extension = format === "xlsx" ? "xlsx" : "csv";
  const filename = category === "monthly-daily-activity"
    ? `monthly-daily-activity-${now.toISOString().slice(0, 7)}.${extension}`
    : `${category}-${now.toISOString().slice(0, 10)}.${extension}`;
  return {
    filename,
    contentType: format === "xlsx"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv; charset=utf-8",
  } as const;
}

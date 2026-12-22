import { apiError, withApiAuthorization } from "@/lib/api";
import { ServiceError } from "@/lib/service-errors";
import { isExportCategoryId, type ExportCategoryId } from "@/lib/export/registry";
import {
  parseLegacyLeadExport,
  parseLegacyExportColumns,
  assertValidLegacyExportParameters,
  parseLegacyProviderExport,
  parseLegacyReportExport,
  parseLegacySyncExport,
  parseLegacyUserExport,
} from "@/lib/export/legacy-compatibility";
import { exportService } from "@/services/export.service";
import { ExportDeadline, awaitBeforeDeadline } from "@/services/export/deadline";
import { createCsvByteStream, type ExportStreamSummary } from "@/services/export/csv-stream";
import { logExportOperation } from "@/services/export/operation-log";
import { authorizeExportCategory } from "@/services/export/authorization";
import { LEGACY_EXPORT_QUERY_PARAMETERS } from "@/lib/export/legacy-contract";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { logger } from "@/lib/logger";
import { exportFormatSchema } from "@/lib/export/output";
import { getExportDownloadMetadata } from "@/lib/export/download";
import type { CsvExportRecord } from "@/services/export/csv-stream";

function safeReason(error: unknown): "VALIDATION_FAILED" | "UNAUTHORIZED" | "CATEGORY_UNAVAILABLE" | "ROW_LIMIT" | "TIMEOUT" | "QUERY_FAILED" {
  if (error instanceof z.ZodError) return "VALIDATION_FAILED";
  if (error instanceof ServiceError) {
    if (error.status === 400) return "VALIDATION_FAILED";
    if (error.status === 403) return "UNAUTHORIZED";
    if (error.status === 404) return "CATEGORY_UNAVAILABLE";
    if (error.status === 413) return "ROW_LIMIT";
    if (error.status === 504) return "TIMEOUT";
  }
  if (error instanceof Error && error.message === "EXPORT_TIMEOUT") return "TIMEOUT";
  return "QUERY_FAILED";
}

function errorResponse(error: unknown, requestId: string): Response {
  if (error instanceof z.ZodError) {
    return apiError("Invalid export parameters.", 400, { requestId, issues: error.issues.map((issue) => ({ path: issue.path, message: issue.message })) });
  }
  if (error instanceof ServiceError) return apiError(error.message, error.status, { requestId });
  if (error instanceof Error && error.message === "EXPORT_TIMEOUT") return apiError("Export exceeded the 30 second execution limit.", 504, { requestId });
  return apiError("Export failed. Reference the request ID when reporting this issue.", 500, { requestId });
}

function logPreStreamFailure(
  actor: { id: string; role: "ADMIN" | "SALES" },
  category: ExportCategoryId,
  startedAt: number,
  error: unknown,
  activeFilterGroups: string[],
): void {
  const reasonCode = safeReason(error);
  const outcome = reasonCode === "ROW_LIMIT" ? "LIMIT_EXCEEDED" : reasonCode === "TIMEOUT" ? "TIMEOUT" : "FAILED";
  logExportOperation({
    actorId: actor.id,
    actorRole: actor.role,
    category,
    startedAt: new Date(startedAt).toISOString(),
    durationMs: Math.max(0, Date.now() - startedAt),
    outcome,
    rowCount: 0,
    byteCount: 0,
    reasonCode,
    safeMetadata: { activeFilterGroups },
  });
}

function logStreamCompletion(
  actor: { id: string; role: "ADMIN" | "SALES" },
  category: ExportCategoryId,
  startedAt: number,
  activeFilterGroups: string[],
  summary: ExportStreamSummary,
): void {
  logExportOperation({
    actorId: actor.id,
    actorRole: actor.role,
    category,
    startedAt: new Date(startedAt).toISOString(),
    durationMs: summary.durationMs,
    outcome: summary.outcome,
    rowCount: summary.rowCount,
    byteCount: summary.byteCount,
    ...(summary.reasonCode ? { reasonCode: summary.reasonCode } : {}),
    safeMetadata: { activeFilterGroups },
  });
}

export const GET = withApiAuthorization(["ADMIN", "SALES"], async (request, _context, session) => {
  const requestId = randomUUID();
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type");
  if (!type) return apiError("Query parameter 'type' is required. Supported values: leads, users, providers, sync-history, reports, monthly-daily-activity", 400);
  if (!isExportCategoryId(type)) return apiError(`Unknown export type: ${type}. Supported: leads, users, providers, sync-history, reports, monthly-daily-activity`, 400);

  const startedAt = Date.now();
  const deadline = new ExportDeadline(startedAt);
  let stage = "authorization";
  const allowedParams: readonly string[] = LEGACY_EXPORT_QUERY_PARAMETERS[type];
  const suppliedKeys = [...new Set([...searchParams.keys()])];
  const activeFilterGroups = suppliedKeys
    .filter((key) => key !== "type" && allowedParams.includes(key))
    .slice(0, 32);

  try {
    authorizeExportCategory(session.user, type);
    stage = "request_validation";
    assertValidLegacyExportParameters(type, searchParams);
    const formatResult = exportFormatSchema.safeParse(searchParams.get("format") ?? "csv");
    if (!formatResult.success) return apiError("Export format must be CSV or XLSX.", 400, { requestId });
    const format = formatResult.data;
    if (format === "xlsx" && type !== "monthly-daily-activity") {
      return apiError("XLSX is currently available only for the Monthly Daily Activity Report.", 400, { requestId });
    }

    stage = "report_query";
    let records: AsyncIterable<CsvExportRecord>;
    let xlsxBody: ArrayBuffer | undefined;
    let exportRowCount = 0;
    if (type === "monthly-daily-activity") {
      const report = await awaitBeforeDeadline(exportService.openMonthlyDailyActivity(session.user, deadline.signal), deadline);
      exportRowCount = report.count;
      if (format === "xlsx") {
        stage = "xlsx_generation";
        const { generateXlsx } = await import("@/services/export/xlsx-generator");
        const { MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows } = await import("@/lib/export/monthly-daily-activity-schema");
        xlsxBody = await awaitBeforeDeadline(generateXlsx(MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows(report.rows)), deadline);
      } else {
        records = report.records;
      }
    } else {
      if (format !== "csv") return apiError("This export supports CSV only.", 400, { requestId });
      const opened = await awaitBeforeDeadline((async () => {
      switch (type) {
        case "leads":
          return exportService.openLeads(parseLegacyLeadExport(searchParams), session.user, deadline.signal, parseLegacyExportColumns("leads", searchParams));
        case "users":
          return exportService.openUsers(session.user, parseLegacyUserExport(searchParams), deadline.signal, parseLegacyExportColumns("users", searchParams));
        case "providers":
          return exportService.openProviders(session.user, parseLegacyProviderExport(searchParams).filters, deadline.signal, parseLegacyExportColumns("providers", searchParams));
        case "sync-history":
          return exportService.openSyncHistory(session.user, parseLegacySyncExport(searchParams), deadline.signal);
        case "reports":
          return exportService.openReports(session.user, parseLegacyReportExport(searchParams).filters, deadline.signal);
        default:
          authorizeExportCategory(session.user, type);
          throw new ServiceError(`Export category '${type}' is not available yet.`, 404);
      }
      })(), deadline);
      records = opened.records;
    }

    const download = getExportDownloadMetadata(type, format);
    if (xlsxBody) {
      logStreamCompletion(session.user, type, startedAt, activeFilterGroups, {
        outcome: "SUCCESS",
        rowCount: exportRowCount,
        byteCount: xlsxBody.byteLength,
        durationMs: Date.now() - startedAt,
      });
      deadline.dispose();
      return new Response(xlsxBody, {
        status: 200,
        headers: {
          "Content-Type": download.contentType,
          "Content-Disposition": `attachment; filename="${download.filename}"`,
          "Cache-Control": "private, no-store, no-cache, must-revalidate",
          "Pragma": "no-cache",
          "X-Content-Type-Options": "nosniff",
          "X-Request-ID": requestId,
        },
      });
    }

    stage = "csv_stream";
    const body = createCsvByteStream(records!, deadline, (summary) => {
      if (summary.outcome === "FAILED" || summary.outcome === "TIMEOUT") {
        logger.error({ event: "export.stream_failed", requestId, category: type, actorRole: session.user.role, reasonCode: summary.reasonCode ?? "UNKNOWN" }, "Export stream failed");
      }
      logStreamCompletion(session.user, type, startedAt, activeFilterGroups, summary);
    });
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": download.contentType,
        "Content-Disposition": `attachment; filename="${download.filename}"`,
        "Cache-Control": "private, no-store, no-cache, must-revalidate",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "X-Request-ID": requestId,
      },
    });
  } catch (error) {
    deadline.dispose();
    logPreStreamFailure(session.user, type, startedAt, error, activeFilterGroups);
    const errorCode = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code.slice(0, 80)
      : undefined;
    logger.error({ event: "export.request_failed", requestId, category: type, actorRole: session.user.role, stage, errorName: error instanceof Error ? error.name : "UnknownError", ...(errorCode ? { errorCode } : {}) }, "Export request failed");
    return errorResponse(error, requestId);
  }
});

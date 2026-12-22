import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import type { ExportActor } from "@/lib/export/policy";
import {
  monthlyDailyActivityExportFiltersSchema,
  leadExportFiltersSchema,
  providerExportFiltersSchema,
  reportExportFiltersSchema,
  syncHistoryExportFiltersSchema,
  userExportFiltersSchema,
} from "@/lib/export/filters";
import { getMonthlyDailyActivityDateRange, type MonthlyDailyActivityRow } from "@/lib/export/monthly-daily-activity";
import { SUCCESSFUL_ACTIVITY_RESPONSE_VALUES } from "@/lib/activity-options";
import {
  buildLeadExportCursorWhere,
  buildLeadExportWhere,
  buildLeadOrderBy,
  buildReportLeadWhere,
  buildProviderExportCursorWhere,
  buildProviderExportWhere,
  buildProviderOrderBy,
  buildSyncHistoryExportCursorWhere,
  buildSyncHistoryExportWhere,
  buildSyncHistoryOrderBy,
  buildUserExportCursorWhere,
  buildUserExportWhere,
  buildUserOrderBy,
  type ExportDateBounds,
} from "@/services/export/query-builders";
import {
  resolveLeadProjection,
  resolveProviderProjection,
  resolveSyncHistoryProjection,
  resolveUserProjection,
} from "@/services/export/projections";
import { authorizeExportCategory, authorizeLeadExportFilters } from "@/services/export/authorization";
import { ServiceError } from "@/lib/service-errors";
import {
  assertExportRowLimit,
  EXPORT_QUERY_MAX_WAIT_MS,
  EXPORT_QUERY_STATEMENT_TIMEOUT_MS,
  EXPORT_QUERY_TRANSACTION_TIMEOUT_MS,
} from "@/services/export/limits";
import { iterateKeysetPages } from "@/services/export/keyset";

export const EXPORT_QUERY_BATCH_SIZE = 250;

async function runExportQuery<T>(database: typeof prisma, query: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return database.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('statement_timeout', ${`${EXPORT_QUERY_STATEMENT_TIMEOUT_MS}ms`}, true)`;
    return query(tx);
  }, { maxWait: EXPORT_QUERY_MAX_WAIT_MS, timeout: EXPORT_QUERY_TRANSACTION_TIMEOUT_MS });
}

function project<T>(resolve: () => T): T {
  try {
    return resolve();
  } catch (error) {
    throw new ServiceError(error instanceof Error ? error.message : "Invalid export column selection.", 400);
  }
}

function parseRequest<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ServiceError(parsed.error.issues.map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`).join("; "), 400);
  return parsed.data;
}

export class ExportQueryService {
  constructor(private readonly database: typeof prisma = prisma) {}

  private run<T>(query: (tx: Prisma.TransactionClient) => Promise<T>) {
    return runExportQuery(this.database, query);
  }

  private prepareLeads(actor: ExportActor, input: unknown, columns?: readonly string[], legacyBounds?: ExportDateBounds) {
    authorizeExportCategory(actor, "leads");
    const filters = parseRequest(leadExportFiltersSchema, input);
    authorizeLeadExportFilters(actor, filters);
    const projection = project(() => resolveLeadProjection(columns));
    return { projection, where: buildLeadExportWhere(filters, actor, legacyBounds) };
  }

  private prepareUsers(actor: ExportActor, input: unknown = {}, columns?: readonly string[], legacyBounds?: ExportDateBounds) {
    authorizeExportCategory(actor, "users");
    const filters = parseRequest(userExportFiltersSchema, input);
    const projection = project(() => resolveUserProjection(columns));
    return { projection, where: buildUserExportWhere(filters, legacyBounds) };
  }

  private prepareProviders(actor: ExportActor, input: unknown = {}, columns?: readonly string[]) {
    authorizeExportCategory(actor, "providers");
    const filters = parseRequest(providerExportFiltersSchema, input);
    const projection = project(() => resolveProviderProjection(columns));
    return { projection, where: buildProviderExportWhere(filters) };
  }

  async openLeads(actor: ExportActor, input: unknown, columns?: readonly string[], legacyBounds?: ExportDateBounds, signal?: AbortSignal) {
    const { projection, where } = this.prepareLeads(actor, input, columns, legacyBounds);
    const count = await this.run((tx) => tx.lead.count({ where }));
    assertExportRowLimit(count);

    const rows = iterateKeysetPages({
      count, signal, batchSize: EXPORT_QUERY_BATCH_SIZE,
      fetchPage: (cursor: { createdAt: Date; id: string } | undefined, take) => this.run((tx) => tx.lead.findMany({
        where: buildLeadExportCursorWhere(where, cursor), select: projection.select,
        orderBy: buildLeadOrderBy(), take,
      })),
      cursorFor: (row) => ({ createdAt: row.createdAt, id: row.id }),
    });
    return { count, columns: projection.columns, rows };
  }

  async openUsers(actor: ExportActor, input: unknown = {}, columns?: readonly string[], signal?: AbortSignal, legacyBounds?: ExportDateBounds) {
    const { projection, where } = this.prepareUsers(actor, input, columns, legacyBounds);
    const count = await this.run((tx) => tx.user.count({ where }));
    assertExportRowLimit(count);

    const rows = iterateKeysetPages({
      count, signal, batchSize: EXPORT_QUERY_BATCH_SIZE,
      fetchPage: (cursor: string | undefined, take) => this.run((tx) => tx.user.findMany({
        where: buildUserExportCursorWhere(where, cursor), select: projection.select,
        orderBy: buildUserOrderBy(), take,
      })),
      cursorFor: (row) => row.id,
    });
    return { count, columns: projection.columns, rows };
  }

  async openProviders(actor: ExportActor, input: unknown = {}, columns?: readonly string[], signal?: AbortSignal) {
    const { projection, where } = this.prepareProviders(actor, input, columns);
    const count = await this.run((tx) => tx.leadSource.count({ where }));
    assertExportRowLimit(count);

    const rows = iterateKeysetPages({
      count, signal, batchSize: EXPORT_QUERY_BATCH_SIZE,
      fetchPage: (cursor: string | undefined, take) => this.run((tx) => tx.leadSource.findMany({
        where: buildProviderExportCursorWhere(where, cursor), select: projection.select,
        orderBy: buildProviderOrderBy(), take,
      })),
      cursorFor: (row) => row.id,
    });
    return { count, columns: projection.columns, rows };
  }

  async openSyncHistory(actor: ExportActor, input: unknown = {}, columns?: readonly string[], legacyBounds?: ExportDateBounds, signal?: AbortSignal) {
    authorizeExportCategory(actor, "sync-history");
    const filters = parseRequest(syncHistoryExportFiltersSchema, input);
    const projection = project(() => resolveSyncHistoryProjection(columns));
    const where = buildSyncHistoryExportWhere(filters, legacyBounds);
    const count = await this.run((tx) => tx.connectorSyncRun.count({ where }));
    assertExportRowLimit(count);

    const rows = iterateKeysetPages({
      count, signal, batchSize: EXPORT_QUERY_BATCH_SIZE,
      fetchPage: (cursor: { startedAt: Date; id: string } | undefined, take) => this.run((tx) => tx.connectorSyncRun.findMany({
        where: buildSyncHistoryExportCursorWhere(where, cursor), select: projection.select,
        orderBy: buildSyncHistoryOrderBy(), take,
      })),
      cursorFor: (row) => ({ startedAt: row.startedAt, id: row.id }),
    });
    return { count, columns: projection.columns, rows };
  }

  validateReports(actor: ExportActor, input: unknown) {
    authorizeExportCategory(actor, "reports");
    return parseRequest(reportExportFiltersSchema, input);
  }

  async countReports(actor: ExportActor, input: unknown) {
    const filters = this.validateReports(actor, input);
    const count = await this.run((tx) => tx.lead.count({ where: buildReportLeadWhere(filters) }));
    return { count, filters };
  }

  async openMonthlyDailyActivity(actor: ExportActor, signal?: AbortSignal, now = new Date()) {
    authorizeExportCategory(actor, "monthly-daily-activity");
    parseRequest(monthlyDailyActivityExportFiltersSchema, {});
    const range = getMonthlyDailyActivityDateRange(now);
    const rows = await this.run((tx) => tx.$queryRaw<Array<{
      date: string;
      workedLeadsToday: bigint;
      newLeadFollowUp: bigint;
      newLeadCreated: bigint;
      detailSharedOld: bigint;
      detailSharedNew: bigint;
      positiveOld: bigint;
      positiveNew: bigint;
      orderedOld: bigint;
      orderedNew: bigint;
    }>>`
      WITH days AS (
        SELECT ${range.from}::timestamptz + (offset_day * INTERVAL '24 hours') AS "dayStart"
        FROM generate_series(0, ${range.rowCount - 1}) AS generated(offset_day)
      ), eligible_leads AS (
        SELECT lead."id", lead."status"::text AS "status", lead."createdAt"
        FROM "Lead" lead
        INNER JOIN "users" owner ON owner."id" = lead."assignedUserId"
          AND owner."role" = 'SALES' AND owner."isDeleted" = false
        WHERE lead."isDeleted" = false
          AND lead."isArchived" = false
          AND lead."status" IN ('NEW', 'OLD', 'CONVERTED')
          AND (${actor.role === "ADMIN"} OR (${actor.salesPrivilege === "MANAGER"} AND owner."managerId" = ${actor.id} AND owner."salesPrivilege" IN ('JUNIOR', 'SENIOR')) OR (${actor.salesPrivilege === "SENIOR"} AND owner."id" = ${actor.id}))
      ), contact_entries AS (
        SELECT
          days."dayStart",
          lead."id" AS "leadId",
          lead."status",
          event."occurredAt",
          entry."id" AS "entryId",
          entry."createdAt" AS "entryCreatedAt",
          entry."response"::text AS "response",
          entry."interest"::text AS "interest",
          EXISTS (
            SELECT 1
            FROM "ActivityEntry" follow_up_entry
            WHERE follow_up_entry."eventId" = event."id"
              AND follow_up_entry."type" = 'FOLLOW_UP_COMPLETED'
              AND follow_up_entry."followUpId" IS NOT NULL
          ) AS "followUpInteraction"
        FROM days
        INNER JOIN "ActivityEvent" event
          ON event."occurredAt" >= days."dayStart"
          AND event."occurredAt" < days."dayStart" + INTERVAL '24 hours'
          AND event."type" = 'INTERACTION'
        INNER JOIN "ActivityEntry" entry ON entry."eventId" = event."id"
          AND entry."type" IN ('CALL', 'WHATSAPP')
          AND entry."action" IN ('CALL', 'WHATSAPP')
          AND entry."type"::text = entry."action"::text
          AND entry."response" IS NOT NULL
        INNER JOIN eligible_leads lead ON lead."id" = event."leadId"
      ), worked_entries AS (
        SELECT days."dayStart", event."leadId"
        FROM days
        INNER JOIN "ActivityEvent" event
          ON event."occurredAt" >= days."dayStart"
          AND event."occurredAt" < days."dayStart" + INTERVAL '24 hours'
          AND event."type" = 'INTERACTION'
        INNER JOIN "ActivityEntry" entry ON entry."eventId" = event."id"
          AND entry."type" IN ('CALL', 'WHATSAPP')
        INNER JOIN eligible_leads lead ON lead."id" = event."leadId"
        GROUP BY days."dayStart", event."leadId"
      ), worked_totals AS (
        SELECT "dayStart", COUNT(DISTINCT "leadId") AS "workedLeadsToday"
        FROM worked_entries
        GROUP BY "dayStart"
      ), lead_days AS (
        SELECT
          "dayStart", "leadId", "status",
          BOOL_OR("followUpInteraction") AS "followUpInteraction",
          (ARRAY_AGG("interest" ORDER BY "occurredAt" DESC, "entryCreatedAt" DESC, "entryId" DESC)
            FILTER (WHERE "response" IN (${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[0]}, ${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[1]})))[1] AS "latestInterest"
        FROM contact_entries
        GROUP BY "dayStart", "leadId", "status"
      ), activity_totals AS (
        SELECT
          "dayStart",
          COUNT(DISTINCT "leadId") FILTER (WHERE "status" = 'NEW' AND "followUpInteraction") AS "newLeadFollowUp",
          COUNT(DISTINCT "leadId") FILTER (WHERE "status" = 'OLD' AND "latestInterest" = 'DETAIL_SHARED') AS "detailSharedOld",
          COUNT(DISTINCT "leadId") FILTER (WHERE "status" = 'NEW' AND "latestInterest" = 'DETAIL_SHARED') AS "detailSharedNew",
          COUNT(DISTINCT "leadId") FILTER (WHERE "status" = 'OLD' AND "latestInterest" = 'POSITIVE') AS "positiveOld",
          COUNT(DISTINCT "leadId") FILTER (WHERE "status" = 'NEW' AND "latestInterest" = 'POSITIVE') AS "positiveNew",
          COUNT(DISTINCT "leadId") FILTER (WHERE "status" = 'OLD' AND "latestInterest" = 'ORDERED') AS "orderedOld",
          COUNT(DISTINCT "leadId") FILTER (WHERE "status" = 'NEW' AND "latestInterest" = 'ORDERED') AS "orderedNew"
        FROM lead_days
        GROUP BY "dayStart"
      ), created_totals AS (
        SELECT days."dayStart", COUNT(DISTINCT lead."id") AS "newLeadCreated"
        FROM days
        INNER JOIN eligible_leads lead ON lead."status" = 'NEW'
          AND lead."createdAt" >= days."dayStart"
          AND lead."createdAt" < days."dayStart" + INTERVAL '24 hours'
        GROUP BY days."dayStart"
      )
      SELECT
        to_char(days."dayStart" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "date",
        COALESCE(worked."workedLeadsToday", 0) AS "workedLeadsToday",
        COALESCE(activity."newLeadFollowUp", 0) AS "newLeadFollowUp",
        COALESCE(created."newLeadCreated", 0) AS "newLeadCreated",
        COALESCE(activity."detailSharedOld", 0) AS "detailSharedOld",
        COALESCE(activity."detailSharedNew", 0) AS "detailSharedNew",
        COALESCE(activity."positiveOld", 0) AS "positiveOld",
        COALESCE(activity."positiveNew", 0) AS "positiveNew",
        COALESCE(activity."orderedOld", 0) AS "orderedOld",
        COALESCE(activity."orderedNew", 0) AS "orderedNew"
      FROM days
      LEFT JOIN activity_totals activity ON activity."dayStart" = days."dayStart"
      LEFT JOIN worked_totals worked ON worked."dayStart" = days."dayStart"
      LEFT JOIN created_totals created ON created."dayStart" = days."dayStart"
      ORDER BY days."dayStart" ASC
    `);
    if (signal?.aborted) throw new ServiceError("Export request timed out.", 504);
    assertExportRowLimit(rows.length);
    return {
      count: rows.length,
      rows: rows.map((row): MonthlyDailyActivityRow => ({
        date: row.date,
        workedLeadsToday: Number(row.workedLeadsToday),
        newLeadFollowUp: Number(row.newLeadFollowUp),
        newLeadCreated: Number(row.newLeadCreated),
        detailSharedOld: Number(row.detailSharedOld),
        detailSharedNew: Number(row.detailSharedNew),
        detailSharedTotal: Number(row.detailSharedOld + row.detailSharedNew),
        positiveOld: Number(row.positiveOld),
        positiveNew: Number(row.positiveNew),
        positiveTotal: Number(row.positiveOld + row.positiveNew),
        orderedOld: Number(row.orderedOld),
        orderedNew: Number(row.orderedNew),
        orderedTotal: Number(row.orderedOld + row.orderedNew),
      })),
    };
  }

  countMonthlyDailyActivity(actor: ExportActor, now = new Date()) {
    authorizeExportCategory(actor, "monthly-daily-activity");
    return getMonthlyDailyActivityDateRange(now).rowCount;
  }

  async countLeads(actor: ExportActor, input: unknown, legacyBounds?: ExportDateBounds) {
    const { where } = this.prepareLeads(actor, input, undefined, legacyBounds);
    return this.run((tx) => tx.lead.count({ where }));
  }

  async countUsers(actor: ExportActor, input: unknown = {}, legacyBounds?: ExportDateBounds) {
    const { where } = this.prepareUsers(actor, input, undefined, legacyBounds);
    return this.run((tx) => tx.user.count({ where }));
  }

  async countProviders(actor: ExportActor, input: unknown = {}) {
    const { where } = this.prepareProviders(actor, input);
    return this.run((tx) => tx.leadSource.count({ where }));
  }

  async countSyncHistory(actor: ExportActor, input: unknown, legacyBounds?: ExportDateBounds) {
    authorizeExportCategory(actor, "sync-history");
    const filters = parseRequest(syncHistoryExportFiltersSchema, input);
    const where = buildSyncHistoryExportWhere(filters, legacyBounds);
    return this.run((tx) => tx.connectorSyncRun.count({ where }));
  }
}

export const exportQueryService = new ExportQueryService();

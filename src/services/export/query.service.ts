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
import { activityTreeRangeSql, type ActivityTreeRangeRow } from "@/lib/activity-tree-query";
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
import { toUtcDatabaseTimestamp } from "@/lib/utils";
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
    const fromUtc = toUtcDatabaseTimestamp(range.from);
    const result = await this.run(async (tx) => {
      const owners = await tx.user.findMany({
        where: actor.role === "ADMIN"
          ? { role: "SALES", isDeleted: false }
          : actor.role === "SALES" && (actor.salesPrivilege === "MANAGER" || actor.salesPrivilege === "SENIOR")
            ? { id: actor.id, role: "SALES", isDeleted: false, salesPrivilege: actor.salesPrivilege }
            : { id: "__unauthorized_scope__", role: "SALES", isDeleted: false },
        select: { id: true },
      });
      const assignedUserIds = owners.map((owner) => owner.id);
      const activityPromise = tx.$queryRaw<ActivityTreeRangeRow[]>(activityTreeRangeSql({
        from: range.from,
        toExclusive: range.toExclusive,
        assignedUserIds,
      }));
      const followUpPromise = assignedUserIds.length === 0
        ? Promise.resolve([] as Array<{ date: string; count: bigint }>)
        : tx.$queryRaw<Array<{ date: string; count: bigint }>>`
            WITH days AS (
              SELECT ${fromUtc}::timestamp without time zone + (offset_day * INTERVAL '24 hours') AS "dayStart"
              FROM generate_series(0, ${range.rowCount - 1}) AS generated(offset_day)
            ), eligible_leads AS (
              SELECT lead."id"
              FROM "Lead" lead
              WHERE lead."assignedUserId" IN (${Prisma.join(assignedUserIds)})
                AND lead."isDeleted" = false AND lead."isArchived" = false AND lead."status" = 'NEW'
            )
            SELECT to_char(days."dayStart" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "date",
              COUNT(DISTINCT event."leadId") AS "count"
            FROM days
            INNER JOIN "ActivityEvent" event ON event."occurredAt" >= days."dayStart"
              AND event."occurredAt" < days."dayStart" + INTERVAL '24 hours'
              AND event."type" = 'INTERACTION'
            INNER JOIN "ActivityEntry" entry ON entry."eventId" = event."id"
              AND entry."type" IN ('CALL', 'WHATSAPP')
              AND entry."action" IN ('CALL', 'WHATSAPP')
              AND entry."type"::text = entry."action"::text
              AND entry."response" IS NOT NULL
            INNER JOIN eligible_leads lead ON lead."id" = event."leadId"
            WHERE EXISTS (
              SELECT 1 FROM "ActivityEntry" follow_up_entry
              WHERE follow_up_entry."eventId" = event."id"
                AND follow_up_entry."type" = 'FOLLOW_UP_COMPLETED'
                AND follow_up_entry."followUpId" IS NOT NULL
            )
            GROUP BY days."dayStart"
          `;
      const [activityRows, followUpRows] = await Promise.all([activityPromise, followUpPromise]);
      return { activityRows, followUpRows };
    });
    if (signal?.aborted) throw new ServiceError("Export request timed out.", 504);
    assertExportRowLimit(range.rowCount);

    const count = (value: bigint | undefined) => Number(value ?? BigInt(0));
    const outputRows: MonthlyDailyActivityRow[] = [];
    for (let offset = 0; offset < range.rowCount; offset += 1) {
      const date = new Date(range.from.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
      const branches = new Map(result.activityRows.filter((row) => row.date === date).map((row) => [row.leadStatus, row]));
      const branch = (status: "NEW" | "OLD" | "CONVERTED") => branches.get(status);
      const newLead = branch("NEW");
      const oldLead = branch("OLD");
      const convertedLead = branch("CONVERTED");
      const followUp = result.followUpRows.find((row) => row.date === date);
      outputRows.push({
        date,
        workedLeadsToday: count(newLead?.leadCount) + count(oldLead?.leadCount) + count(convertedLead?.leadCount),
        reportOnlyNewLeadFollowUp: count(followUp?.count),
        newLeadCount: count(newLead?.leadCount), newLeadCallCount: count(newLead?.callCount), newLeadWhatsAppCount: count(newLead?.whatsappCount),
        newLeadRespondedCount: count(newLead?.respondedCount), newLeadNoResponseCount: count(newLead?.noResponseCount),
        newLeadInterestedCount: count(newLead?.interestedCount), newLeadNotInterestedCount: count(newLead?.notInterestedCount),
        newLeadDetailSharedCount: count(newLead?.detailSharedCount), newLeadPositiveCount: count(newLead?.positiveCount), newLeadOrderedCount: count(newLead?.orderedCount),
        newLeadCreatedTodayCount: count(newLead?.createdTodayCount), newLeadCreatedBeforeTodayCount: count(newLead?.createdBeforeTodayCount),
        detailSharedOld: count(oldLead?.detailSharedCount),
        detailSharedNew: count(newLead?.detailSharedCount),
        detailSharedTotal: count(oldLead?.detailSharedCount) + count(newLead?.detailSharedCount),
        positiveOld: count(oldLead?.positiveCount),
        positiveNew: count(newLead?.positiveCount),
        positiveTotal: count(oldLead?.positiveCount) + count(newLead?.positiveCount),
        orderedOld: count(oldLead?.orderedCount),
        orderedNew: count(newLead?.orderedCount),
        orderedTotal: count(oldLead?.orderedCount) + count(newLead?.orderedCount),
        oldLeadCount: count(oldLead?.leadCount), oldLeadCallCount: count(oldLead?.callCount), oldLeadWhatsAppCount: count(oldLead?.whatsappCount),
        oldLeadRespondedCount: count(oldLead?.respondedCount), oldLeadNoResponseCount: count(oldLead?.noResponseCount),
        oldLeadInterestedCount: count(oldLead?.interestedCount), oldLeadNotInterestedCount: count(oldLead?.notInterestedCount),
        oldLeadDetailSharedCount: count(oldLead?.detailSharedCount), oldLeadPositiveCount: count(oldLead?.positiveCount), oldLeadOrderedCount: count(oldLead?.orderedCount),
        convertedLeadCount: count(convertedLead?.leadCount), convertedLeadCallCount: count(convertedLead?.callCount), convertedLeadWhatsAppCount: count(convertedLead?.whatsappCount),
        convertedLeadRespondedCount: count(convertedLead?.respondedCount), convertedLeadNoResponseCount: count(convertedLead?.noResponseCount),
        convertedLeadInterestedCount: count(convertedLead?.interestedCount), convertedLeadNotInterestedCount: count(convertedLead?.notInterestedCount),
        convertedLeadDetailSharedCount: count(convertedLead?.detailSharedCount), convertedLeadPositiveCount: count(convertedLead?.positiveCount), convertedLeadOrderedCount: count(convertedLead?.orderedCount),
      });
    }
    return { count: outputRows.length, rows: outputRows };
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

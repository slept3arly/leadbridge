import { Prisma } from "@/generated/prisma/client";
import { SUCCESSFUL_ACTIVITY_RESPONSE_VALUES } from "@/lib/activity-options";
import { toUtcDatabaseTimestamp } from "@/lib/utils";

export const ACTIVITY_TREE_STATUSES = ["NEW", "OLD", "CONVERTED"] as const;
export type ActivityTreeStatus = (typeof ACTIVITY_TREE_STATUSES)[number];

export type ActivityTreeRangeRow = {
  date: string;
  leadStatus: ActivityTreeStatus;
  leadCount: bigint;
  callCount: bigint;
  whatsappCount: bigint;
  respondedCount: bigint;
  noResponseCount: bigint;
  interestedCount: bigint;
  notInterestedCount: bigint;
  detailSharedCount: bigint;
  positiveCount: bigint;
  orderedCount: bigint;
  createdTodayCount: bigint;
  createdBeforeTodayCount: bigint;
};

/** Current-day lead IDs used by the clickable Daily Activity tree filters. */
export function todayActivityTreeCtes({
  startOfToday,
  startOfTomorrow,
  assignedUserId,
  statuses = ["NEW", "OLD"],
}: {
  startOfToday: Date;
  startOfTomorrow: Date;
  assignedUserId?: string;
  statuses?: readonly ActivityTreeStatus[];
}) {
  const startUtc = toUtcDatabaseTimestamp(startOfToday);
  const tomorrowUtc = toUtcDatabaseTimestamp(startOfTomorrow);
  const salesScope = assignedUserId ? Prisma.sql`AND lead."assignedUserId" = ${assignedUserId}` : Prisma.empty;
  return Prisma.sql`
    WITH contact_events AS (
      SELECT lead."id" AS "leadId", lead."status"::text AS "leadStatus",
        entry."action"::text AS "action", entry."response"::text AS "response", entry."interest"::text AS "interest",
        event."occurredAt" AS "occurredAt", entry."createdAt" AS "entryCreatedAt", entry."id" AS "entryId",
        entry."response"::text IN (${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[0]}, ${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[1]}) AS "responded"
      FROM "ActivityEntry" entry
      INNER JOIN "ActivityEvent" event ON event."id" = entry."eventId"
      INNER JOIN "Lead" lead ON lead."id" = event."leadId"
      WHERE lead."isDeleted" = false AND lead."isArchived" = false
        AND lead."status"::text IN (${Prisma.join(statuses)}) ${salesScope}
        AND event."type" = 'INTERACTION'
        AND event."occurredAt" >= ${startUtc}::timestamp without time zone AND event."occurredAt" < ${tomorrowUtc}::timestamp without time zone
        AND entry."type" IN ('CALL', 'WHATSAPP') AND entry."action" IN ('CALL', 'WHATSAPP')
        AND entry."type"::text = entry."action"::text AND entry."response" IS NOT NULL
    ), lead_flow AS (
      SELECT "leadId", "leadStatus",
        BOOL_OR("action" = 'CALL') AS "called", BOOL_OR("action" = 'WHATSAPP') AS "whatsApped",
        BOOL_OR("responded") AS "responded",
        (ARRAY_AGG("interest" ORDER BY "occurredAt" DESC, "entryCreatedAt" DESC, "entryId" DESC) FILTER (WHERE "responded"))[1] AS "interest"
      FROM contact_events GROUP BY "leadId", "leadStatus"
    )
  `;
}

/**
 * Authoritative Daily Activity aggregation. Dates are UTC day starts and the
 * range is half-open. ActivityEvent timestamps are stored as TIMESTAMP without
 * time zone, so boundaries are bound as UTC wall-clock timestamps to avoid
 * implicit conversion through the PostgreSQL session timezone. Owner and
 * status are intentionally current Lead values.
 */
export function activityTreeRangeSql({
  from,
  toExclusive,
  assignedUserIds,
  statuses = ACTIVITY_TREE_STATUSES,
}: {
  from: Date;
  toExclusive: Date;
  assignedUserIds: readonly string[];
  statuses?: readonly ActivityTreeStatus[];
}) {
  const fromUtc = toUtcDatabaseTimestamp(from);
  const dayCount = Math.max(0, Math.ceil((toExclusive.getTime() - from.getTime()) / 86_400_000));
  if (dayCount === 0 || assignedUserIds.length === 0 || statuses.length === 0) {
    return Prisma.sql`
      SELECT
        to_char(days."dayStart", 'YYYY-MM-DD') AS "date",
        status."leadStatus"::text AS "leadStatus",
        0::bigint AS "leadCount", 0::bigint AS "callCount", 0::bigint AS "whatsappCount",
        0::bigint AS "respondedCount", 0::bigint AS "noResponseCount", 0::bigint AS "interestedCount",
        0::bigint AS "notInterestedCount", 0::bigint AS "detailSharedCount", 0::bigint AS "positiveCount",
        0::bigint AS "orderedCount", 0::bigint AS "createdTodayCount", 0::bigint AS "createdBeforeTodayCount"
      FROM generate_series(0, GREATEST(${dayCount} - 1, 0)) AS generated(offset_day)
      CROSS JOIN (VALUES ('NEW'::text), ('OLD'::text), ('CONVERTED'::text)) status("leadStatus")
      CROSS JOIN LATERAL (SELECT ${fromUtc}::timestamp without time zone + (generated.offset_day * INTERVAL '24 hours') AS "dayStart") days
      WHERE status."leadStatus" IN (${Prisma.join(statuses)})
      ORDER BY days."dayStart", status."leadStatus"
    `;
  }

  return Prisma.sql`
    WITH days AS (
      SELECT ${fromUtc}::timestamp without time zone + (offset_day * INTERVAL '24 hours') AS "dayStart"
      FROM generate_series(0, ${dayCount - 1}) AS generated(offset_day)
    ), statuses("leadStatus") AS (
      VALUES ${Prisma.join(statuses.map((status) => Prisma.sql`(${status}::text)`))}
    ), eligible_leads AS (
      SELECT lead."id", lead."status"::text AS "status", lead."createdAt"
      FROM "Lead" lead
      WHERE lead."assignedUserId" IN (${Prisma.join(assignedUserIds)})
        AND lead."isDeleted" = false
        AND lead."isArchived" = false
        AND lead."status"::text IN (${Prisma.join(statuses)})
    ), contact_events AS (
      SELECT
        days."dayStart", lead."id" AS "leadId", lead."status" AS "leadStatus",
        entry."action"::text AS "action", entry."response"::text AS "response",
        entry."interest"::text AS "interest", event."occurredAt" AS "occurredAt",
        entry."createdAt" AS "entryCreatedAt", entry."id" AS "entryId",
        entry."response"::text IN (${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[0]}, ${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[1]}) AS "responded"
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
    ), lead_flow AS (
      SELECT
        "dayStart", "leadId", "leadStatus",
        BOOL_OR("responded") AS "responded",
        (ARRAY_AGG("interest" ORDER BY "occurredAt" DESC, "entryCreatedAt" DESC, "entryId" DESC)
          FILTER (WHERE "responded"))[1] AS "interest"
      FROM contact_events
      GROUP BY "dayStart", "leadId", "leadStatus"
    ), root_counts AS (
      SELECT
        "dayStart", "leadStatus", COUNT(*) AS "leadCount",
        COUNT(*) FILTER (WHERE "responded") AS "respondedCount",
        COUNT(*) FILTER (WHERE NOT "responded") AS "noResponseCount",
        COUNT(*) FILTER (WHERE "responded" AND "interest" IS DISTINCT FROM 'NOT_INTERESTED') AS "interestedCount",
        COUNT(*) FILTER (WHERE "responded" AND "interest" = 'NOT_INTERESTED') AS "notInterestedCount",
        COUNT(*) FILTER (WHERE "responded" AND "interest" = 'DETAIL_SHARED') AS "detailSharedCount",
        COUNT(*) FILTER (WHERE "responded" AND "interest" = 'POSITIVE') AS "positiveCount",
        COUNT(*) FILTER (WHERE "responded" AND "interest" = 'ORDERED') AS "orderedCount"
      FROM lead_flow GROUP BY "dayStart", "leadStatus"
    ), method_counts AS (
      SELECT "dayStart", "leadStatus",
        COUNT(DISTINCT "leadId") FILTER (WHERE "action" = 'CALL') AS "callCount",
        COUNT(DISTINCT "leadId") FILTER (WHERE "action" = 'WHATSAPP') AS "whatsappCount"
      FROM contact_events GROUP BY "dayStart", "leadStatus"
    ), created_counts AS (
      SELECT days."dayStart",
        COUNT(*) FILTER (WHERE lead."createdAt" >= days."dayStart" AND lead."createdAt" < days."dayStart" + INTERVAL '24 hours') AS "createdTodayCount",
        COUNT(*) FILTER (WHERE lead."createdAt" < days."dayStart") AS "createdBeforeTodayCount"
      FROM days
      LEFT JOIN eligible_leads lead ON lead."status" = 'NEW'
        AND lead."createdAt" < days."dayStart" + INTERVAL '24 hours'
      GROUP BY days."dayStart"
    )
    SELECT
      to_char(days."dayStart", 'YYYY-MM-DD') AS "date",
      statuses."leadStatus"::text AS "leadStatus",
      COALESCE(root."leadCount", 0) AS "leadCount",
      COALESCE(method."callCount", 0) AS "callCount",
      COALESCE(method."whatsappCount", 0) AS "whatsappCount",
      COALESCE(root."respondedCount", 0) AS "respondedCount",
      COALESCE(root."noResponseCount", 0) AS "noResponseCount",
      COALESCE(root."interestedCount", 0) AS "interestedCount",
      COALESCE(root."notInterestedCount", 0) AS "notInterestedCount",
      COALESCE(root."detailSharedCount", 0) AS "detailSharedCount",
      COALESCE(root."positiveCount", 0) AS "positiveCount",
      COALESCE(root."orderedCount", 0) AS "orderedCount",
      CASE WHEN statuses."leadStatus" = 'NEW' THEN COALESCE(created."createdTodayCount", 0) ELSE 0 END AS "createdTodayCount",
      CASE WHEN statuses."leadStatus" = 'NEW' THEN COALESCE(created."createdBeforeTodayCount", 0) ELSE 0 END AS "createdBeforeTodayCount"
    FROM days
    CROSS JOIN statuses
    LEFT JOIN root_counts root ON root."dayStart" = days."dayStart" AND root."leadStatus" = statuses."leadStatus"
    LEFT JOIN method_counts method ON method."dayStart" = days."dayStart" AND method."leadStatus" = statuses."leadStatus"
    LEFT JOIN created_counts created ON created."dayStart" = days."dayStart"
    ORDER BY days."dayStart", statuses."leadStatus"
  `;
}

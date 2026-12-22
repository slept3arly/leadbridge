import { Prisma } from "@/generated/prisma/client";
import { SUCCESSFUL_ACTIVITY_RESPONSE_VALUES } from "@/lib/activity-options";

export function todayActivityTreeCtes({
  startOfToday,
  startOfTomorrow,
  assignedUserId,
  assignedUserIds,
  statuses = ["NEW", "OLD"],
}: {
  startOfToday: Date;
  startOfTomorrow: Date;
  assignedUserId?: string;
  assignedUserIds?: string[];
  statuses?: readonly ("NEW" | "OLD" | "CONVERTED")[];
}) {
  const salesScope = assignedUserId
    ? Prisma.sql`AND lead."assignedUserId" = ${assignedUserId}`
    : assignedUserIds?.length
      ? Prisma.sql`AND lead."assignedUserId" IN (${Prisma.join(assignedUserIds)})`
      : Prisma.empty;

  return Prisma.sql`
    WITH contact_events AS (
      SELECT
        lead."id" AS "leadId",
        lead."status"::text AS "leadStatus",
        lead."createdAt" AS "leadCreatedAt",
        entry."action"::text AS "action",
        entry."response"::text AS "response",
        entry."interest"::text AS "interest",
        event."occurredAt" AS "occurredAt",
        entry."createdAt" AS "entryCreatedAt",
        entry."id" AS "entryId",
        entry."response"::text IN (${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[0]}, ${SUCCESSFUL_ACTIVITY_RESPONSE_VALUES[1]}) AS "responded"
      FROM "ActivityEntry" entry
      INNER JOIN "ActivityEvent" event ON event."id" = entry."eventId"
      INNER JOIN "Lead" lead ON lead."id" = event."leadId"
      WHERE lead."isDeleted" = false
        AND lead."isArchived" = false
        AND lead."status"::text IN (${Prisma.join(statuses)})
        ${salesScope}
        AND event."type" = 'INTERACTION'
        AND event."occurredAt" >= ${startOfToday}
        AND event."occurredAt" < ${startOfTomorrow}
        AND entry."type" IN ('CALL', 'WHATSAPP')
        AND entry."action" IN ('CALL', 'WHATSAPP')
        AND entry."type"::text = entry."action"::text
        AND entry."response" IS NOT NULL
    ), lead_flow AS (
      SELECT
        "leadId",
        "leadStatus",
        BOOL_OR("leadCreatedAt" >= ${startOfToday} AND "leadCreatedAt" < ${startOfTomorrow}) AS "createdToday",
        BOOL_OR("action" = 'CALL') AS "called",
        BOOL_OR("action" = 'WHATSAPP') AS "whatsApped",
        BOOL_OR("responded") AS "responded",
        (ARRAY_AGG("interest" ORDER BY "occurredAt" DESC, "entryCreatedAt" DESC, "entryId" DESC) FILTER (WHERE "responded"))[1] AS "interest"
      FROM contact_events
      GROUP BY "leadId", "leadStatus"
    )
  `;
}

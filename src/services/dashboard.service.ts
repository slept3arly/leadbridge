import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { startOfTodayUTC, endOfTodayUTC } from "@/lib/utils";
import { reportService } from "./report.service";
import { salesFollowUpLeadScope } from "@/services/follow-up-policy";
import { LEAD_STATUSES } from "@/lib/lead-constants";
import { todayActivityTreeCtes } from "@/lib/activity-tree-query";
import { ServiceError } from "@/lib/service-errors";
import {
  buildEmptyTeamDashboard,
  CANONICAL_TEAM_PIPELINE_STATUSES,
  LEGACY_TEAM_PIPELINE_STATUSES,
  zeroFillDailyTrend,
  type TeamDashboardData,
} from "@/services/team-dashboard-helpers";

type ActivityMetricRow = {
  isTotal: boolean;
  actorId: string | null;
  workedLeads: bigint;
  calls: bigint;
  whatsapp: bigint;
  responses: bigint;
};

type SalesActivityMetricRow = {
  workedLeads: bigint;
  calls: bigint;
  whatsapp: bigint;
  responded: bigint;
  noResponse: bigint;
  positive: bigint;
  notInterested: bigint;
};

type SalesActivityTreeRow = {
  leadStatus: string;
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
};

type NewLeadCreationCountRow = {
  createdTodayCount: bigint;
  createdBeforeTodayCount: bigint;
};

export class DashboardService {
  async admin() {
    const today = startOfTodayUTC();
    const todayEnd = endOfTodayUTC();
    const now = new Date();

    const [
      totalLeads,
      newToday,
      convertedLeads,
      unassigned,
      statusBreakdown,
      priorityBreakdown,
      activeSalesUsers,
      assignedLeadGroups,
      pendingFollowUps,
      overdueFollowUps,
      activityMetricsRows,
      connectorHealth,
      recentActivity,
      recentSyncs,
    ] = await Promise.all([
      prisma.lead.count({ where: { isDeleted: false } }),
      prisma.lead.count({ where: { createdAt: { gte: today }, isDeleted: false } }),
      prisma.lead.count({ where: { status: "CONVERTED", isDeleted: false } }),
      prisma.lead.count({ where: { assignedUserId: null, isDeleted: false } }),
      reportService.statusBreakdown(),
      prisma.lead.groupBy({ by: ["priority"], where: { isDeleted: false }, _count: { id: true } }),
      prisma.user.findMany({
        where: { role: "SALES", active: true, isDeleted: false },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.lead.groupBy({
        by: ["assignedUserId"],
        where: { isDeleted: false, assignedUserId: { not: null } },
        _count: { id: true },
      }),
      prisma.followUp.count({ where: { status: "PENDING" } }),
      prisma.followUp.count({ where: { status: "PENDING", dueDate: { lt: now } } }),
      prisma.$queryRaw<ActivityMetricRow[]>`
        SELECT
          GROUPING(event."actorId") = 1 AS "isTotal",
          event."actorId" AS "actorId",
          COUNT(DISTINCT event."leadId") AS "workedLeads",
          COUNT(*) FILTER (WHERE entry."type" = 'CALL' AND entry."action" = 'CALL') AS "calls",
          COUNT(*) FILTER (WHERE entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP') AS "whatsapp",
          COUNT(*) FILTER (
            WHERE (entry."type" = 'CALL' AND entry."action" = 'CALL' AND entry."response" = 'PICKED_UP')
               OR (entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP' AND entry."response" = 'REPLIED')
          ) AS "responses"
        FROM "ActivityEntry" entry
        INNER JOIN "ActivityEvent" event ON event."id" = entry."eventId"
        WHERE (
          (entry."type" = 'CALL' AND entry."action" = 'CALL')
          OR (entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP')
        )
          AND event."occurredAt" >= ${today}
          AND event."occurredAt" <= ${todayEnd}
        GROUP BY GROUPING SETS ((event."actorId"), ())
      `,
      prisma.connector.findMany({ select: { id: true, name: true, type: true, healthStatus: true, status: true, isRunning: true, enabled: true } }),
      prisma.activityEvent.findMany({
        orderBy: { occurredAt: "desc" },
        take: 10,
        include: {
          actor: { select: { id: true, name: true } },
          lead: { select: { id: true, displayName: true, leadNumber: true } },
          entries: { select: { type: true, message: true }, orderBy: { createdAt: "asc" } },
        },
      }),
      prisma.connectorSyncRun.findMany({ orderBy: { startedAt: "desc" }, take: 5, include: { connector: { select: { id: true, name: true } } } }),
    ]);

    const salespersonActivity = new Map(activeSalesUsers.map((user) => [user.id, {
      workedLeads: 0,
      calls: 0,
      whatsapp: 0,
      responses: 0,
    }]));
    const toCount = (value: bigint) => Number(value);
    const totals = activityMetricsRows.find((row) => row.isTotal);
    const workedLeads = toCount(totals?.workedLeads ?? BigInt(0));
    const callsLogged = toCount(totals?.calls ?? BigInt(0));
    const whatsappLogged = toCount(totals?.whatsapp ?? BigInt(0));
    const responseEntries = toCount(totals?.responses ?? BigInt(0));
    for (const row of activityMetricsRows) {
      if (row.isTotal || !row.actorId) continue;
      const actorStats = salespersonActivity.get(row.actorId);
      if (!actorStats) continue;
      actorStats.workedLeads = toCount(row.workedLeads);
      actorStats.calls = toCount(row.calls);
      actorStats.whatsapp = toCount(row.whatsapp);
      actorStats.responses = toCount(row.responses);
    }

    const assignedLeadCounts = new Map(
      assignedLeadGroups.map(({ assignedUserId, _count }) => [assignedUserId, _count.id]),
    );
    return {
      cards: {
        totalLeads,
        newToday,
        convertedLeads,
        unassigned,
      },
      charts: {
        statusBreakdown: LEAD_STATUSES.map(({ value: status }) => ({
          status,
          count: statusBreakdown.find((item) => item.status === status)?.count ?? 0,
        })),
        priorityBreakdown: ["URGENT", "HIGH", "MEDIUM", "LOW", "COLD"].map((priority) => ({
          priority,
          count: priorityBreakdown.find((item) => item.priority === priority)?._count.id ?? 0,
        })),
      },
      workload: {
        assigned: totalLeads - unassigned,
        unassigned,
        activeSalesUsers: activeSalesUsers.length,
        pendingFollowUps,
        overdueFollowUps,
      },
      activity: { workedLeads, callsLogged, whatsappLogged, responseEntries },
      salespersonPerformance: activeSalesUsers.map((user) => {
        const activity = salespersonActivity.get(user.id)!;
        return {
          userId: user.id,
          name: user.name,
          assignedLeads: assignedLeadCounts.get(user.id) ?? 0,
          workedToday: activity.workedLeads,
          calls: activity.calls,
          whatsapp: activity.whatsapp,
          responses: activity.responses,
        };
      }),
      connectorHealth: connectorHealth.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        healthStatus: c.healthStatus,
        status: c.status,
        isRunning: c.isRunning,
        enabled: c.enabled,
      })),
      recentActivity: recentActivity.map((a) => ({
        id: a.id,
        type: a.type,
        message: a.entries[0]?.message ?? a.type,
        actorName: a.actor?.name ?? "System",
        leadId: a.leadId,
        leadName: a.lead ? a.lead.displayName : "Deleted",
        leadNumber: a.lead?.leadNumber ?? "",
        createdAt: a.occurredAt.toISOString(),
      })),
      recentSyncs: recentSyncs.map((s) => ({
        id: s.id,
        connectorName: s.connector.name,
        status: s.status,
        recordsSeen: s.recordsSeen,
        recordsCreated: s.recordsCreated,
        startedAt: s.startedAt.toISOString(),
        completedAt: s.completedAt?.toISOString() ?? null,
      })),
    };
  }

  async sales(userId: string) {
    const startOfToday = startOfTodayUTC();
    const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
    const endOfWeek = new Date(startOfToday);
    endOfWeek.setDate(endOfWeek.getDate() + (7 - endOfWeek.getUTCDay()));
    endOfWeek.setUTCHours(23, 59, 59, 999);
    const leadWhere = { assignedUserId: userId, isDeleted: false };

    const [
      leadStats,
      priorityStats,
      overdueFollowUpCount,
      todayFollowUpCount,
      upcomingFollowUpCount,
      upcomingFollowUps,
      weekFollowUpCount,
      activityMetrics,
      activityTreeRows,
      newLeadCreationCountRows,
    ] = await Promise.all([
      prisma.lead.groupBy({
        by: ["status"],
        where: leadWhere,
        _count: { id: true },
      }),
      prisma.lead.groupBy({
        by: ["priority"],
        where: leadWhere,
        _count: { id: true },
      }),
      prisma.followUp.count({
        where: {
          status: "PENDING",
          dueDate: { not: null, lt: startOfToday },
          OR: [{ assignedUserId: userId }, { createdById: userId }],
          ...salesFollowUpLeadScope(userId),
        },
      }),
      prisma.followUp.count({
        where: {
          status: "PENDING",
          dueDate: { not: null, gte: startOfToday, lt: startOfTomorrow },
          OR: [{ assignedUserId: userId }, { createdById: userId }],
          ...salesFollowUpLeadScope(userId),
        },
      }),
      prisma.followUp.count({
        where: {
          status: "PENDING",
          dueDate: { not: null, gte: startOfTomorrow },
          OR: [{ assignedUserId: userId }, { createdById: userId }],
          ...salesFollowUpLeadScope(userId),
        },
      }),
      prisma.followUp.findMany({
        where: {
          status: "PENDING",
          dueDate: { not: null, gte: startOfToday },
          OR: [{ assignedUserId: userId }, { createdById: userId }],
          ...salesFollowUpLeadScope(userId),
        },
        orderBy: { dueDate: "asc" },
        take: 5,
        select: {
          id: true, title: true, dueDate: true, dueTime: true,
          lead: { select: { id: true, displayName: true, company: true, leadNumber: true, priority: true, category: true } },
        },
      }),
      prisma.followUp.count({
        where: {
          status: "PENDING",
          dueDate: { not: null, gte: startOfToday, lte: endOfWeek },
          OR: [{ assignedUserId: userId }, { createdById: userId }],
          ...salesFollowUpLeadScope(userId),
        },
      }),
      prisma.$queryRaw<SalesActivityMetricRow[]>`
        SELECT
          COUNT(DISTINCT event."leadId") FILTER (WHERE entry."type" IN ('CALL', 'WHATSAPP')) AS "workedLeads",
          COUNT(DISTINCT event."leadId") FILTER (WHERE entry."type" = 'CALL' AND entry."action" = 'CALL') AS "calls",
          COUNT(DISTINCT event."leadId") FILTER (WHERE entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP') AS "whatsapp",
          COUNT(DISTINCT event."leadId") FILTER (
            WHERE (entry."type" = 'CALL' AND entry."action" = 'CALL' AND entry."response" = 'PICKED_UP')
               OR (entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP' AND entry."response" = 'REPLIED')
          ) AS "responded",
          COUNT(DISTINCT event."leadId") FILTER (
            WHERE (entry."type" = 'CALL' AND entry."action" = 'CALL' AND entry."response" IN ('NOT_PICKED_UP', 'SWITCHED_OFF', 'NO_RESPONSE'))
               OR (entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP' AND entry."response" IN ('NOT_REPLIED', 'NO_RESPONSE'))
          ) AS "noResponse",
          COUNT(DISTINCT event."leadId") FILTER (WHERE entry."interest" IN ('DETAIL_SHARED', 'POSITIVE')) AS "positive",
          COUNT(DISTINCT event."leadId") FILTER (WHERE entry."interest" = 'NOT_INTERESTED') AS "notInterested"
        FROM "ActivityEntry" entry
        INNER JOIN "ActivityEvent" event ON event."id" = entry."eventId"
        INNER JOIN "Lead" lead ON lead."id" = event."leadId"
        WHERE lead."assignedUserId" = ${userId}
          AND event."occurredAt" >= ${startOfToday}
      `,
      prisma.$queryRaw<SalesActivityTreeRow[]>`
        ${todayActivityTreeCtes({ startOfToday, startOfTomorrow, assignedUserId: userId, statuses: ["NEW", "OLD", "CONVERTED"] })},
        root_counts AS (
          SELECT
            "leadStatus",
            COUNT(*) AS "leadCount",
            COUNT(*) FILTER (WHERE "responded") AS "respondedCount",
            COUNT(*) FILTER (WHERE NOT "responded") AS "noResponseCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" IS DISTINCT FROM 'NOT_INTERESTED') AS "interestedCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'NOT_INTERESTED') AS "notInterestedCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'DETAIL_SHARED') AS "detailSharedCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'POSITIVE') AS "positiveCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'ORDERED') AS "orderedCount"
          FROM lead_flow
          GROUP BY "leadStatus"
        ),
        method_counts AS (
          SELECT
            "leadStatus",
            COUNT(DISTINCT "leadId") FILTER (WHERE "action" = 'CALL') AS "callCount",
            COUNT(DISTINCT "leadId") FILTER (WHERE "action" = 'WHATSAPP') AS "whatsappCount"
          FROM contact_events
          GROUP BY "leadStatus"
        ),
        statuses("leadStatus") AS (VALUES ('NEW'), ('OLD'), ('CONVERTED'))
        SELECT
          statuses."leadStatus" AS "leadStatus",
          COALESCE(root_counts."leadCount", 0) AS "leadCount",
          COALESCE(method_counts."callCount", 0) AS "callCount",
          COALESCE(method_counts."whatsappCount", 0) AS "whatsappCount",
          COALESCE(root_counts."respondedCount", 0) AS "respondedCount",
          COALESCE(root_counts."noResponseCount", 0) AS "noResponseCount",
          COALESCE(root_counts."interestedCount", 0) AS "interestedCount",
          COALESCE(root_counts."notInterestedCount", 0) AS "notInterestedCount",
          COALESCE(root_counts."detailSharedCount", 0) AS "detailSharedCount",
          COALESCE(root_counts."positiveCount", 0) AS "positiveCount",
          COALESCE(root_counts."orderedCount", 0) AS "orderedCount"
        FROM statuses
        LEFT JOIN root_counts ON root_counts."leadStatus" = statuses."leadStatus"
        LEFT JOIN method_counts ON method_counts."leadStatus" = statuses."leadStatus"
        ORDER BY statuses."leadStatus"
      `,
      prisma.$queryRaw<NewLeadCreationCountRow[]>`
        SELECT
          COUNT(*) FILTER (WHERE lead."createdAt" >= ${startOfToday} AND lead."createdAt" < ${startOfTomorrow}) AS "createdTodayCount",
          COUNT(*) FILTER (WHERE lead."createdAt" < ${startOfToday}) AS "createdBeforeTodayCount"
        FROM "Lead" lead
        WHERE lead."assignedUserId" = ${userId}
          AND lead."status" = 'NEW'
          AND lead."isDeleted" = false
          AND lead."isArchived" = false
      `,
    ]);

    const [activityMetricsRow] = activityMetrics;
    const toCount = (value: bigint | undefined) => Number(value ?? BigInt(0));
    const workedLeads = Number(activityMetricsRow?.workedLeads ?? BigInt(0));
    const calls = Number(activityMetricsRow?.calls ?? BigInt(0));
    const whatsapp = Number(activityMetricsRow?.whatsapp ?? BigInt(0));
    const responded = Number(activityMetricsRow?.responded ?? BigInt(0));
    const noResponse = Number(activityMetricsRow?.noResponse ?? BigInt(0));
    const positive = Number(activityMetricsRow?.positive ?? BigInt(0));
    const notInterested = Number(activityMetricsRow?.notInterested ?? BigInt(0));
    const newLeadCreationCounts = newLeadCreationCountRows[0];
    const activityTree = (["NEW", "OLD", "CONVERTED"] as const).map((status) => {
      const row = activityTreeRows.find((item) => item.leadStatus === status);
      return {
        status,
        leadCount: toCount(row?.leadCount),
        createdTodayCount: status === "NEW" ? toCount(newLeadCreationCounts?.createdTodayCount) : 0,
        createdBeforeTodayCount: status === "NEW" ? toCount(newLeadCreationCounts?.createdBeforeTodayCount) : 0,
        callCount: toCount(row?.callCount),
        whatsappCount: toCount(row?.whatsappCount),
        respondedCount: toCount(row?.respondedCount),
        noResponseCount: toCount(row?.noResponseCount),
        interestedCount: toCount(row?.interestedCount),
        notInterestedCount: toCount(row?.notInterestedCount),
        detailSharedCount: toCount(row?.detailSharedCount),
        positiveCount: toCount(row?.positiveCount),
        orderedCount: toCount(row?.orderedCount),
      };
    });
    const workedLeadsToday = activityTree.reduce((sum, branch) => sum + branch.leadCount, 0);

    const myLeadsTotal = leadStats.reduce((sum, s) => sum + s._count.id, 0);
    const myOpenLeads = leadStats
      .filter((s) => ["NEW", "ON_HOLD"].includes(s.status))
      .reduce((sum, s) => sum + s._count.id, 0);
    const myClosedLeads = leadStats
      .filter((s) => ["CONVERTED", "LOST"].includes(s.status))
      .reduce((sum, s) => sum + s._count.id, 0);

    return {
      cards: {
        myLeads: myLeadsTotal,
        myOpenLeads,
        myClosedLeads,
      },
      attention: {
        todayFollowUpCount,
        overdueFollowUpCount,
        upcomingFollowUpCount,
        weekFollowUpCount,
      },
      pipeline: leadStats.map((s) => ({ status: s.status, count: s._count.id })),
      priorities: priorityStats.map((s) => ({ priority: s.priority, count: s._count.id })),
      upcomingFollowUps: upcomingFollowUps.map((f) => ({
        id: f.id,
        title: f.title,
        dueDate: f.dueDate!.toISOString(),
        dueTime: f.dueTime,
        leadId: f.lead.id,
        leadName: f.lead.displayName,
        leadNumber: f.lead.leadNumber,
        company: f.lead.company,
        priority: f.lead.priority,
        category: f.lead.category,
      })),
      insights: {
        workedLeads,
        calls,
        whatsapp,
        responded,
        noResponse,
        positive,
        notInterested,
      },
      activityTree,
      workedLeadsToday,
    };

  }

  async team(managerId: string, selectedMemberId?: string): Promise<TeamDashboardData> {
    const startOfToday = startOfTodayUTC();
    const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
    const startOfSevenDaysAgo = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);

    const teamMembers = await prisma.user.findMany({
      where: {
        managerId,
        role: "SALES",
        salesPrivilege: { in: ["JUNIOR", "SENIOR"] },
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
        salesPrivilege: true,
        active: true,
      },
      orderBy: { name: "asc" },
    });

    const normalizedMembers = teamMembers.map((m) => ({
      id: m.id,
      name: m.name,
      salesPrivilege: (m.salesPrivilege === "SENIOR" ? "SENIOR" : "JUNIOR") as "JUNIOR" | "SENIOR",
      active: m.active,
    }));

    if (selectedMemberId && !normalizedMembers.some((member) => member.id === selectedMemberId)) {
      throw new ServiceError("Selected member is not a current direct report.", 404);
    }

    const teamIds = normalizedMembers.map((m) => m.id);
    if (teamIds.length === 0) {
      return buildEmptyTeamDashboard(startOfToday, []);
    }

    const memberScopeIds = selectedMemberId ? [selectedMemberId] : teamIds;
    const leadScope = { assignedUserId: { in: memberScopeIds }, isDeleted: false };
    const followUpLeadScope = { lead: leadScope };

    const [
      statusGroups,
      memberStatusGroups,
      overdueFollowUps,
      todayFollowUps,
      upcomingFollowUps,
      completedTodayFollowUps,
      activityMetricsRows,
      activityTreeRows,
      leadTrendRows,
      interactionTrendRows,
    ] = await Promise.all([
      prisma.lead.groupBy({
        by: ["status"],
        where: leadScope,
        _count: { id: true },
      }),
      prisma.lead.groupBy({
        by: ["assignedUserId", "status"],
        where: { assignedUserId: { in: teamIds }, isDeleted: false },
        _count: { id: true },
      }),
      prisma.followUp.count({
        where: {
          status: "PENDING",
          dueDate: { not: null, lt: startOfToday },
          ...followUpLeadScope,
        },
      }),
      prisma.followUp.count({
        where: {
          status: "PENDING",
          dueDate: { not: null, gte: startOfToday, lt: startOfTomorrow },
          ...followUpLeadScope,
        },
      }),
      prisma.followUp.count({
        where: {
          status: "PENDING",
          dueDate: { not: null, gte: startOfTomorrow },
          ...followUpLeadScope,
        },
      }),
      prisma.followUp.count({
        where: {
          status: "COMPLETED",
          completedAt: { not: null, gte: startOfToday, lt: startOfTomorrow },
          ...followUpLeadScope,
        },
      }),
      prisma.$queryRaw<ActivityMetricRow[]>`
        SELECT
          GROUPING(event."actorId") = 1 AS "isTotal",
          event."actorId" AS "actorId",
          COUNT(DISTINCT event."leadId") AS "workedLeads",
          COUNT(*) FILTER (WHERE entry."type" = 'CALL' AND entry."action" = 'CALL') AS "calls",
          COUNT(*) FILTER (WHERE entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP') AS "whatsapp",
          COUNT(*) FILTER (
            WHERE (entry."type" = 'CALL' AND entry."action" = 'CALL' AND entry."response" = 'PICKED_UP')
               OR (entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP' AND entry."response" = 'REPLIED')
          ) AS "responses"
        FROM "ActivityEntry" entry
        INNER JOIN "ActivityEvent" event ON event."id" = entry."eventId"
        INNER JOIN "Lead" lead ON lead."id" = event."leadId"
        WHERE lead."isDeleted" = false
          AND lead."assignedUserId" IN (${Prisma.join(teamIds)})
          AND event."actorId" IN (${Prisma.join(teamIds)})
          AND (
            (entry."type" = 'CALL' AND entry."action" = 'CALL')
            OR (entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP')
          )
          AND event."occurredAt" >= ${startOfToday}
          AND event."occurredAt" < ${startOfTomorrow}
        GROUP BY GROUPING SETS ((event."actorId"), ())
      `,
      prisma.$queryRaw<SalesActivityTreeRow[]>`
        ${todayActivityTreeCtes({ startOfToday, startOfTomorrow, assignedUserIds: memberScopeIds })},
        root_counts AS (
          SELECT
            "leadStatus",
            COUNT(*) AS "leadCount",
            COUNT(*) FILTER (WHERE "responded") AS "respondedCount",
            COUNT(*) FILTER (WHERE NOT "responded") AS "noResponseCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" IS DISTINCT FROM 'NOT_INTERESTED') AS "interestedCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'NOT_INTERESTED') AS "notInterestedCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'DETAIL_SHARED') AS "detailSharedCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'POSITIVE') AS "positiveCount",
            COUNT(*) FILTER (WHERE "responded" AND "interest" = 'ORDERED') AS "orderedCount"
          FROM lead_flow
          GROUP BY "leadStatus"
        ),
        method_counts AS (
          SELECT
            "leadStatus",
            COUNT(DISTINCT "leadId") FILTER (WHERE "action" = 'CALL') AS "callCount",
            COUNT(DISTINCT "leadId") FILTER (WHERE "action" = 'WHATSAPP') AS "whatsappCount"
          FROM contact_events
          GROUP BY "leadStatus"
        ),
        statuses("leadStatus") AS (VALUES ('NEW'), ('OLD'))
        SELECT
          statuses."leadStatus" AS "leadStatus",
          COALESCE(root_counts."leadCount", 0) AS "leadCount",
          COALESCE(method_counts."callCount", 0) AS "callCount",
          COALESCE(method_counts."whatsappCount", 0) AS "whatsappCount",
          COALESCE(root_counts."respondedCount", 0) AS "respondedCount",
          COALESCE(root_counts."noResponseCount", 0) AS "noResponseCount",
          COALESCE(root_counts."interestedCount", 0) AS "interestedCount",
          COALESCE(root_counts."notInterestedCount", 0) AS "notInterestedCount",
          COALESCE(root_counts."detailSharedCount", 0) AS "detailSharedCount",
          COALESCE(root_counts."positiveCount", 0) AS "positiveCount",
          COALESCE(root_counts."orderedCount", 0) AS "orderedCount"
        FROM statuses
        LEFT JOIN root_counts ON root_counts."leadStatus" = statuses."leadStatus"
        LEFT JOIN method_counts ON method_counts."leadStatus" = statuses."leadStatus"
        ORDER BY statuses."leadStatus"
      `,
      prisma.$queryRaw<Array<{ day: string; count: bigint }>>`
        SELECT
          to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS "day",
          COUNT(*)::bigint AS "count"
        FROM "Lead"
        WHERE "isDeleted" = false
          AND "assignedUserId" IN (${Prisma.join(memberScopeIds)})
          AND "createdAt" >= ${startOfSevenDaysAgo}
          AND "createdAt" < ${startOfTomorrow}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      prisma.$queryRaw<Array<{ day: string; count: bigint }>>`
        SELECT
          to_char(date_trunc('day', event."occurredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS "day",
          COUNT(*)::bigint AS "count"
        FROM "ActivityEntry" entry
        INNER JOIN "ActivityEvent" event ON event."id" = entry."eventId"
        INNER JOIN "Lead" lead ON lead."id" = event."leadId"
        WHERE lead."isDeleted" = false
          AND lead."assignedUserId" IN (${Prisma.join(memberScopeIds)})
          AND (
            (entry."type" = 'CALL' AND entry."action" = 'CALL')
            OR (entry."type" = 'WHATSAPP' AND entry."action" = 'WHATSAPP')
          )
          AND event."occurredAt" >= ${startOfSevenDaysAgo}
          AND event."occurredAt" < ${startOfTomorrow}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
    ]);

    const toCount = (value: bigint | undefined) => Number(value ?? BigInt(0));
    const statusMap = new Map(statusGroups.map((row) => [row.status, row._count.id]));
    const assignedLeads = statusGroups.reduce((sum, row) => sum + row._count.id, 0);
    const convertedLeads = statusMap.get("CONVERTED") ?? 0;

    const memberLeadCounts = new Map<string, { assigned: number; converted: number }>();
    for (const row of memberStatusGroups) {
      if (!row.assignedUserId) continue;
      const entry = memberLeadCounts.get(row.assignedUserId) ?? { assigned: 0, converted: 0 };
      entry.assigned += row._count.id;
      if (row.status === "CONVERTED") entry.converted += row._count.id;
      memberLeadCounts.set(row.assignedUserId, entry);
    }

    const memberActivityMap = new Map<string, { workedLeads: number; calls: number; whatsapp: number; responses: number }>();
    const totalActivityRow = activityMetricsRows.find((row) => row.isTotal);
    for (const row of activityMetricsRows) {
      if (row.isTotal || !row.actorId) continue;
      memberActivityMap.set(row.actorId, {
        workedLeads: toCount(row.workedLeads),
        calls: toCount(row.calls),
        whatsapp: toCount(row.whatsapp),
        responses: toCount(row.responses),
      });
    }

    const activityTree = (["NEW", "OLD"] as const).map((status) => {
      const row = activityTreeRows.find((item) => item.leadStatus === status);
      return {
        status,
        leadCount: toCount(row?.leadCount),
        callCount: toCount(row?.callCount),
        whatsappCount: toCount(row?.whatsappCount),
        respondedCount: toCount(row?.respondedCount),
        noResponseCount: toCount(row?.noResponseCount),
        interestedCount: toCount(row?.interestedCount),
        notInterestedCount: toCount(row?.notInterestedCount),
        detailSharedCount: toCount(row?.detailSharedCount),
        positiveCount: toCount(row?.positiveCount),
        orderedCount: toCount(row?.orderedCount),
      };
    });

    const workedLeadsToday = activityTree.reduce((sum, branch) => sum + branch.leadCount, 0);

    return {
      overview: {
        totalMembers: normalizedMembers.length,
        activeMembers: normalizedMembers.filter((m) => m.active).length,
        assignedLeads,
        workedLeadsToday,
        convertedLeads,
      },
      followUps: {
        overdue: overdueFollowUps,
        today: todayFollowUps,
        upcoming: upcomingFollowUps,
        completedToday: completedTodayFollowUps,
      },
      activityTotals: {
        workedLeads: toCount(totalActivityRow?.workedLeads),
        calls: toCount(totalActivityRow?.calls),
        whatsapp: toCount(totalActivityRow?.whatsapp),
        responses: toCount(totalActivityRow?.responses),
      },
      activityTree,
      pipeline: {
        canonical: CANONICAL_TEAM_PIPELINE_STATUSES.map((status) => ({
          status,
          count: statusMap.get(status) ?? 0,
        })),
        legacy: LEGACY_TEAM_PIPELINE_STATUSES.map((status) => ({
          status,
          count: statusMap.get(status) ?? 0,
        })),
      },
      memberPerformance: normalizedMembers.map((member) => {
        const leads = memberLeadCounts.get(member.id) ?? { assigned: 0, converted: 0 };
        const activity = memberActivityMap.get(member.id) ?? {
          workedLeads: 0,
          calls: 0,
          whatsapp: 0,
          responses: 0,
        };
        return {
          userId: member.id,
          name: member.name,
          salesPrivilege: member.salesPrivilege,
          active: member.active,
          assignedLeads: leads.assigned,
          workedToday: activity.workedLeads,
          calls: activity.calls,
          whatsapp: activity.whatsapp,
          responses: activity.responses,
          convertedLeads: leads.converted,
        };
      }),
      trends: zeroFillDailyTrend(startOfToday, leadTrendRows, interactionTrendRows, 7),
      generatedAt: new Date().toISOString(),
    };
  }
}

export const dashboardService = new DashboardService();

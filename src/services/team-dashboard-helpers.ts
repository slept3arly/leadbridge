export type TeamActivityTreeBranch = {
  status: "NEW" | "OLD";
  leadCount: number;
  callCount: number;
  whatsappCount: number;
  respondedCount: number;
  noResponseCount: number;
  interestedCount: number;
  notInterestedCount: number;
  detailSharedCount: number;
  positiveCount: number;
  orderedCount: number;
};

export type TeamMemberPerformanceRow = {
  userId: string;
  name: string;
  salesPrivilege: "JUNIOR" | "SENIOR";
  active: boolean;
  assignedLeads: number;
  workedToday: number;
  calls: number;
  whatsapp: number;
  responses: number;
  convertedLeads: number;
};

export type TeamDailyTrendPoint = {
  date: string; // YYYY-MM-DD (UTC)
  leadsCreated: number;
  interactions: number;
};

export type TeamPipelineMetric = {
  status: string;
  count: number;
};

export type TeamDashboardData = {
  overview: {
    totalMembers: number;
    activeMembers: number;
    assignedLeads: number;
    workedLeadsToday: number;
    convertedLeads: number;
  };
  followUps: {
    overdue: number;
    today: number;
    upcoming: number;
    completedToday: number;
  };
  activityTotals: {
    workedLeads: number;
    calls: number;
    whatsapp: number;
    responses: number;
  };
  activityTree: TeamActivityTreeBranch[];
  pipeline: {
    canonical: TeamPipelineMetric[];
    legacy: TeamPipelineMetric[];
  };
  memberPerformance: TeamMemberPerformanceRow[];
  trends: TeamDailyTrendPoint[];
  generatedAt: string;
};

export const CANONICAL_TEAM_PIPELINE_STATUSES = ["NEW", "OLD", "CONVERTED", "REPEATED"] as const;
export const LEGACY_TEAM_PIPELINE_STATUSES = ["ON_HOLD", "LOST", "SPAM"] as const;

export function emptyActivityTree(): TeamActivityTreeBranch[] {
  return (["NEW", "OLD"] as const).map((status) => ({
    status,
    leadCount: 0,
    callCount: 0,
    whatsappCount: 0,
    respondedCount: 0,
    noResponseCount: 0,
    interestedCount: 0,
    notInterestedCount: 0,
    detailSharedCount: 0,
    positiveCount: 0,
    orderedCount: 0,
  }));
}

export function zeroFillDailyTrend(
  startOfToday: Date,
  leadRows: Array<{ day: string; count: bigint | number }>,
  interactionRows: Array<{ day: string; count: bigint | number }>,
  days = 7,
): TeamDailyTrendPoint[] {
  const leadMap = new Map(leadRows.map((row) => [row.day, Number(row.count)]));
  const interactionMap = new Map(interactionRows.map((row) => [row.day, Number(row.count)]));
  const result: TeamDailyTrendPoint[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dayDate = new Date(startOfToday.getTime() - offset * 24 * 60 * 60 * 1000);
    const key = dayDate.toISOString().slice(0, 10);
    result.push({
      date: key,
      leadsCreated: leadMap.get(key) ?? 0,
      interactions: interactionMap.get(key) ?? 0,
    });
  }

  return result;
}

export function buildEmptyTeamDashboard(
  startOfToday: Date = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())),
  members: Array<{ id: string; name: string; salesPrivilege: "JUNIOR" | "SENIOR"; active: boolean }> = [],
): TeamDashboardData {
  return {
    overview: {
      totalMembers: members.length,
      activeMembers: members.filter((m) => m.active).length,
      assignedLeads: 0,
      workedLeadsToday: 0,
      convertedLeads: 0,
    },
    followUps: {
      overdue: 0,
      today: 0,
      upcoming: 0,
      completedToday: 0,
    },
    activityTotals: {
      workedLeads: 0,
      calls: 0,
      whatsapp: 0,
      responses: 0,
    },
    activityTree: emptyActivityTree(),
    pipeline: {
      canonical: CANONICAL_TEAM_PIPELINE_STATUSES.map((status) => ({ status, count: 0 })),
      legacy: LEGACY_TEAM_PIPELINE_STATUSES.map((status) => ({ status, count: 0 })),
    },
    memberPerformance: members.map((member) => ({
      userId: member.id,
      name: member.name,
      salesPrivilege: member.salesPrivilege,
      active: member.active,
      assignedLeads: 0,
      workedToday: 0,
      calls: 0,
      whatsapp: 0,
      responses: 0,
      convertedLeads: 0,
    })),
    trends: zeroFillDailyTrend(startOfToday, [], [], 7),
    generatedAt: new Date().toISOString(),
  };
}

export function extractUniqueManagerIds(
  users: ReadonlyArray<{ managerId?: string | null }>,
): string[] {
  return Array.from(
    new Set(users.map((u) => u.managerId).filter((id): id is string => Boolean(id))),
  );
}

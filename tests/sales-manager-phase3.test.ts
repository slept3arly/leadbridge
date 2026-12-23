import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { activityTreeRangeSql } from "../src/lib/activity-tree-query";
import { TAG } from "../src/lib/cache-tags";
import {
  buildEmptyTeamDashboard,
  CANONICAL_TEAM_PIPELINE_STATUSES,
  extractUniqueManagerIds,
  LEGACY_TEAM_PIPELINE_STATUSES,
  zeroFillDailyTrend,
} from "../src/services/team-dashboard-helpers";

test("empty-team dashboard returns a complete zero-valued structure", () => {
  const startOfToday = new Date("2026-12-20T00:00:00.000Z");
  const data = buildEmptyTeamDashboard(startOfToday);

  assert.deepEqual(data.overview, {
    totalMembers: 0,
    activeMembers: 0,
    assignedLeads: 0,
    workedLeadsToday: 0,
    convertedLeads: 0,
  });
  assert.deepEqual(data.followUps, { overdue: 0, today: 0, upcoming: 0, completedToday: 0 });
  assert.deepEqual(data.activityTotals, { workedLeads: 0, calls: 0, whatsapp: 0, responses: 0 });
  assert.equal(data.activityTree.length, 2);
  assert.deepEqual(data.activityTree.map((b) => b.status), ["NEW", "OLD"]);
  assert.deepEqual(
    data.pipeline.canonical.map((p) => p.status),
    [...CANONICAL_TEAM_PIPELINE_STATUSES],
  );
  assert.deepEqual(
    data.pipeline.legacy.map((p) => p.status),
    [...LEGACY_TEAM_PIPELINE_STATUSES],
  );
  assert.deepEqual(data.memberPerformance, []);
  assert.equal(data.trends.length, 7);
});

test("zeroFillDailyTrend produces 7 UTC days and fills missing days with zero", () => {
  const startOfToday = new Date("2026-12-20T00:00:00.000Z");
  const trends = zeroFillDailyTrend(
    startOfToday,
    [{ day: "2026-12-14", count: BigInt(2) }, { day: "2026-12-20", count: BigInt(5) }],
    [{ day: "2026-12-18", count: BigInt(9) }],
    7,
  );

  assert.equal(trends.length, 7);
  assert.deepEqual(trends.map((t) => t.date), [
    "2026-12-14",
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2026-12-18",
    "2026-12-19",
    "2026-12-20",
  ]);
  assert.deepEqual(trends[0], { date: "2026-12-14", leadsCreated: 2, interactions: 0 });
  assert.deepEqual(trends[1], { date: "2026-12-15", leadsCreated: 0, interactions: 0 });
  assert.deepEqual(trends[4], { date: "2026-12-18", leadsCreated: 0, interactions: 9 });
  assert.deepEqual(trends[6], { date: "2026-12-20", leadsCreated: 5, interactions: 0 });
});

test("activityTreeRangeSql supports personal, team and zero-member scopes with UTC half-open ranges", () => {
  const from = new Date("2026-12-20T00:00:00.000Z");
  const toExclusive = new Date("2026-12-22T00:00:00.000Z");
  const single = activityTreeRangeSql({ from, toExclusive, assignedUserIds: ["rep-1"] });
  assert.match(single.sql, /lead\."assignedUserId" IN/);
  assert.ok(single.values.includes("rep-1"));
  assert.match(single.sql, /event\."occurredAt" < days\."dayStart" \+ INTERVAL '24 hours'/);
  assert.match(single.sql, /entry\."type"::text = entry\."action"::text/);
  assert.match(single.sql, /entry\."response" IS NOT NULL/);
  assert.match(single.sql, /ARRAY_AGG/);

  const team = activityTreeRangeSql({ from, toExclusive, assignedUserIds: ["rep-1", "rep-2"], statuses: ["NEW", "OLD"] });
  assert.ok(team.values.includes("rep-2"));
  assert.doesNotMatch(team.sql, /CONVERTED/);

  const empty = activityTreeRangeSql({ from, toExclusive, assignedUserIds: [] });
  assert.doesNotMatch(empty.sql, /IN \(\)/);
  assert.match(empty.sql, /0::bigint AS "leadCount"/);
});

test("extractUniqueManagerIds deduplicates and ignores null/undefined owners", () => {
  assert.deepEqual(
    extractUniqueManagerIds([
      { managerId: "mgr-1" },
      { managerId: "mgr-2" },
      { managerId: "mgr-1" },
      { managerId: null },
      { managerId: undefined },
    ]),
    ["mgr-1", "mgr-2"],
  );
  assert.deepEqual(extractUniqueManagerIds([]), []);
});

test("GET /api/team/dashboard enforces permission and derives managerId from session", () => {
  const routeSource = readFileSync(join(process.cwd(), "src/app/api/team/dashboard/route.ts"), "utf8");
  assert.match(routeSource, /withPermissionAuthorization\(Permission\.VIEW_TEAM_DASHBOARD/);
  assert.match(routeSource, /getTeamDashboardCached\(session\.user\.id, memberId\)/);
  assert.match(routeSource, /TAG\.TEAM_DASHBOARD\(managerId\)/);
  assert.match(routeSource, /searchParams\.get\("memberId"\)/);
  assert.match(routeSource, /dashboard-team-v2-\$\{managerId\}-\$\{memberId \?\? "all"\}/);
});

test("Team analytics defaults to team-wide activity and only narrows after an explicit member selection", () => {
  const panel = readFileSync(join(process.cwd(), "src/components/sales/team-analytics-panel.tsx"), "utf8");
  const service = readFileSync(join(process.cwd(), "src/services/dashboard.service.ts"), "utf8");
  assert.match(panel, /<option value="">All team members<\/option>/);
  assert.doesNotMatch(panel, /if \(!selectedMemberId && nextData\.memberPerformance\[0\]\)/);
  assert.match(panel, /"Team-wide analytics"/);
  assert.match(service, /const memberScopeIds = selectedMemberId \? \[selectedMemberId\] : teamIds/);
  assert.match(service, /assignedUserIds: memberScopeIds/);
});

test("cache-tags.ts remains pure without Prisma imports and isolates manager tags", () => {
  const cacheTagsSource = readFileSync(join(process.cwd(), "src/lib/cache-tags.ts"), "utf8");
  assert.doesNotMatch(cacheTagsSource, /@\/lib\/prisma|PrismaClient|from "@\/generated\/prisma/);
  assert.equal(TAG.TEAM_DASHBOARD("mgr-a"), "dashboard:team:mgr-a");
  assert.equal(TAG.TEAM_DASHBOARD("mgr-b"), "dashboard:team:mgr-b");
  assert.notEqual(TAG.TEAM_DASHBOARD("mgr-a"), TAG.TEAM_DASHBOARD("mgr-b"));
});

test("dashboardService.team short-circuits empty teams and enforces Lead join/deleted/team scope", () => {
  const serviceSource = readFileSync(join(process.cwd(), "src/services/dashboard.service.ts"), "utf8");
  assert.match(serviceSource, /if \(teamIds\.length === 0\) \{\s*return buildEmptyTeamDashboard/);
  assert.match(serviceSource, /INNER JOIN "Lead" lead ON lead\."id" = event\."leadId"/);
  assert.match(serviceSource, /lead\."isDeleted" = false/);
  assert.match(serviceSource, /lead\."assignedUserId" IN \(\$\{Prisma\.join\(teamIds\)\}\)/);
});

test("lead assignment and mutation routes invalidate affected manager team dashboards", () => {
  for (const relPath of [
    "src/app/api/leads/route.ts",
    "src/app/api/leads/[id]/route.ts",
    "src/app/api/leads/[id]/assign/route.ts",
    "src/app/api/leads/[id]/activities/route.ts",
    "src/app/api/activities/[id]/route.ts",
    "src/app/api/leads/[id]/follow-ups/route.ts",
    "src/app/api/follow-ups/[id]/route.ts",
    "src/app/api/follow-ups/[id]/complete/route.ts",
    "src/app/api/leads/[id]/notes/route.ts",
    "src/app/api/notes/[id]/route.ts",
  ]) {
    const source = readFileSync(join(process.cwd(), relPath), "utf8");
    assert.match(source, /invalidateTeamDashboardsForUsers/, `${relPath} must invalidate team dashboards`);
  }
});

test("team metrics use direct members, unique leads, UTC boundaries, and explicit archive scope", () => {
  const serviceSource = readFileSync(join(process.cwd(), "src/services/dashboard.service.ts"), "utf8");
  const treeSource = readFileSync(join(process.cwd(), "src/lib/activity-tree-query.ts"), "utf8");
  assert.match(serviceSource, /managerId,\s*role: "SALES",\s*salesPrivilege: \{ in: \["JUNIOR", "SENIOR"\] \}/);
  assert.match(serviceSource, /COUNT\(DISTINCT event\."leadId"\)/);
  assert.match(serviceSource, /completedAt: \{ not: null, gte: startOfToday, lt: startOfTomorrow \}/);
  assert.match(serviceSource, /date_trunc\('day', event\."occurredAt" AT TIME ZONE 'UTC'\)/);
  assert.match(treeSource, /lead\."isArchived" = false/);
});

test("lead and member ownership changes provide both old and new cache owners", () => {
  const leadSource = readFileSync(join(process.cwd(), "src/services/lead.service.ts"), "utf8");
  const userSource = readFileSync(join(process.cwd(), "src/services/user.service.ts"), "utf8");
  const invalidationSource = readFileSync(join(process.cwd(), "src/services/team-cache-invalidation.ts"), "utf8");

  assert.match(leadSource, /\[existing\.assignedUserId, lead\.assignedUser\?\.id\]/);
  assert.match(leadSource, /\[existing\.assignedUserId, assignedUserId\]/);
  assert.match(userSource, /\[existing\.managerId, updated\.managerId\]/);
  assert.match(invalidationSource, /findMany\(\{\s*where: \{ id: \{ in: uniqueIds \} \},\s*select: \{ managerId: true \}/);
  assert.match(invalidationSource, /for \(const managerId of managerIds\)/);
});

test("View Leads applies the selected member filter to the Team Leads tab", () => {
  const componentSource = readFileSync(join(process.cwd(), "src/components/sales/team-management-client.tsx"), "utf8");
  const analyticsSource = readFileSync(join(process.cwd(), "src/components/sales/team-analytics-panel.tsx"), "utf8");
  assert.match(componentSource, /const viewMemberLeads = \(memberId: string\) => \{\s*setLeadsOwnerFilter\(memberId\);\s*setTab\("leads"\);/);
  assert.match(componentSource, /params\.set\("filter\.assignedUserId", leadsOwnerFilter\)/);
  assert.match(componentSource, /params\.set\("filter\.status", leadsStatusFilter\)/);
  assert.match(analyticsSource, /onClick=\{\(\) => onViewMemberLeads\(row\.userId\)\}/);
});

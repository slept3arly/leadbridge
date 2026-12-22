import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { parseListQuery } from "../src/lib/query-builder";
import { buildNewLeadCreatedHref } from "../src/lib/activity-tree";

const databaseUrl = process.env.LEADBRIDGE_TEST_DATABASE_URL;

test("unified sales dashboard activity counts unique leads across methods and flow filters match the counted branches", { skip: !databaseUrl }, async () => {
  assert.ok(databaseUrl);
  assert.match(new URL(databaseUrl).pathname, /test/i, "refusing to run against a database not named as a test database");
  process.env.DATABASE_URL = databaseUrl;

  const [{ prisma }, { dashboardService }, { startOfTodayUTC, endOfTodayUTC }, { leadService }] = await Promise.all([
    import("../src/lib/prisma"),
    import("../src/services/dashboard.service"),
    import("../src/lib/utils"),
    import("../src/services/lead.service"),
  ]);
  const marker = randomUUID().replaceAll("-", "");
  const salesId = `activity-tree-sales-${marker}`;
  const otherSalesId = `activity-tree-other-${marker}`;
  const leadIds: string[] = [];
  const start = startOfTodayUTC();
  const end = endOfTodayUTC();
  const yesterday = new Date(start.getTime() - 1);
  const tomorrow = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const addLead = async (displayName: string, assignedUserId: string, status: "NEW" | "OLD" | "CONVERTED" = "NEW", createdAt = start) => {
    const lead = await prisma.lead.create({ data: { displayName, assignedUserId, status, createdAt } });
    leadIds.push(lead.id);
    return lead.id;
  };
  const addInteraction = (leadId: string, occurredAt: Date, action: "CALL" | "WHATSAPP", response: "PICKED_UP" | "NOT_PICKED_UP" | "SWITCHED_OFF" | "INVALID_NUMBER" | "REPLIED" | "NOT_REPLIED" | "NO_RESPONSE", interest: "DETAIL_SHARED" | "POSITIVE" | "ORDERED" | "NOT_INTERESTED" | null) =>
    prisma.activityEvent.create({
      data: {
        leadId,
        actorId: salesId,
        type: "INTERACTION",
        occurredAt,
        entries: { create: [{ type: action, action, response, interest }] },
      },
    });

  try {
    await prisma.user.create({ data: { id: salesId, name: "Activity Tree Sales", email: `${marker}-sales@example.test`, role: "SALES" } });
    await prisma.user.create({ data: { id: otherSalesId, name: "Activity Tree Other", email: `${marker}-other@example.test`, role: "SALES" } });

    const newLeadA = await addLead("Tree New A", salesId, "NEW");
    const newLeadB = await addLead("Tree New B", salesId, "NEW");
    const newLeadC = await addLead("Tree New C", salesId, "NEW");
    const newLeadD = await addLead("Tree New D", salesId, "NEW");
    const newLeadE = await addLead("Tree New E", salesId, "NEW", yesterday);
    const unworkedNewToday = await addLead("Tree New Unworked Today", salesId, "NEW");
    const unworkedNewBeforeToday = await addLead("Tree New Unworked Before Today", salesId, "NEW", yesterday);
    const oldLead = await addLead("Tree Old", salesId, "OLD");
    const otherOwnerLead = await addLead("Tree Other Owner", otherSalesId, "NEW");
    const otherStatusLead = await addLead("Tree Other Status", salesId, "CONVERTED");
    const followUpOnlyLead = await addLead("Tree Follow-up Only", salesId, "NEW");
    const archivedLead = await addLead("Tree Archived", salesId, "NEW");
    await prisma.lead.update({ where: { id: archivedLead }, data: { isArchived: true } });
    const deletedLead = await addLead("Tree Deleted", salesId, "NEW");
    await prisma.lead.update({ where: { id: deletedLead }, data: { isDeleted: true } });

    await Promise.all([
      // Several same-day calls count once; successful outcomes use the latest successful interaction across methods.
      addInteraction(newLeadA, new Date(start.getTime() - 1), "CALL", "PICKED_UP", "POSITIVE"),
      addInteraction(newLeadA, new Date(start.getTime() + 1), "CALL", "PICKED_UP", "POSITIVE"),
      addInteraction(newLeadA, new Date(start.getTime() + 2), "CALL", "NOT_PICKED_UP", null),
      addInteraction(newLeadA, end, "WHATSAPP", "REPLIED", "DETAIL_SHARED"),
      // Exact UTC midnight is included; historical unclassified outcomes remain parent-only.
      addInteraction(newLeadB, yesterday, "CALL", "NOT_PICKED_UP", null),
      addInteraction(newLeadB, start, "CALL", "PICKED_UP", null),
      // Tomorrow's interaction must not replace today's result.
      addInteraction(newLeadB, tomorrow, "CALL", "NOT_PICKED_UP", null),
      addInteraction(newLeadC, end, "CALL", "PICKED_UP", "POSITIVE"),
      addInteraction(newLeadD, start, "CALL", "SWITCHED_OFF", null),
      // A lead with both methods remains one Ordered outcome in the unified tree.
      addInteraction(newLeadE, start, "CALL", "PICKED_UP", "ORDERED"),
      addInteraction(newLeadE, new Date(start.getTime() + 4), "WHATSAPP", "REPLIED", "ORDERED"),
      addInteraction(oldLead, start, "CALL", "INVALID_NUMBER", null),
      addInteraction(oldLead, new Date(start.getTime() + 3), "CALL", "PICKED_UP", "NOT_INTERESTED"),
      addInteraction(oldLead, end, "WHATSAPP", "NO_RESPONSE", null),
      addInteraction(otherOwnerLead, start, "CALL", "PICKED_UP", "POSITIVE"),
      addInteraction(otherStatusLead, start, "CALL", "PICKED_UP", "POSITIVE"),
      addInteraction(archivedLead, start, "CALL", "PICKED_UP", "POSITIVE"),
      prisma.activityEvent.create({
        data: {
          leadId: followUpOnlyLead,
          actorId: salesId,
          type: "FOLLOW_UP",
          occurredAt: start,
          entries: { create: [{ type: "FOLLOW_UP_SCHEDULED", message: "Scheduled" }] },
        },
      }),
    ]);

    const dashboard = await dashboardService.sales(salesId);
    const branch = (status: "NEW" | "OLD" | "CONVERTED") => dashboard.activityTree.find((item) => item.status === status)!;
    assert.deepEqual(dashboard.activityTree.map(({ status }) => status), ["NEW", "OLD", "CONVERTED"]);
    assert.equal(dashboard.workedLeadsToday, 7);
    assert.equal(branch("NEW").leadCount, 5);
    assert.equal(branch("NEW").createdTodayCount, 6);
    assert.equal(branch("NEW").createdBeforeTodayCount, 2);
    assert.equal(branch("NEW").createdTodayCount + branch("NEW").createdBeforeTodayCount, 8);
    assert.equal(branch("OLD").leadCount, 1);
    assert.deepEqual(branch("NEW"), {
      status: "NEW", leadCount: 5, createdTodayCount: 6, createdBeforeTodayCount: 2, callCount: 5, whatsappCount: 2,
      respondedCount: 4, noResponseCount: 1, interestedCount: 4,
      notInterestedCount: 0, detailSharedCount: 1, positiveCount: 1, orderedCount: 1,
    });
    assert.deepEqual(branch("OLD"), {
      status: "OLD", leadCount: 1, createdTodayCount: 0, createdBeforeTodayCount: 0, callCount: 1, whatsappCount: 1,
      respondedCount: 1, noResponseCount: 0, interestedCount: 0,
      notInterestedCount: 1, detailSharedCount: 0, positiveCount: 0, orderedCount: 0,
    });
    assert.deepEqual(branch("CONVERTED"), {
      status: "CONVERTED", leadCount: 1, createdTodayCount: 0, createdBeforeTodayCount: 0, callCount: 1, whatsappCount: 0,
      respondedCount: 1, noResponseCount: 0, interestedCount: 1,
      notInterestedCount: 0, detailSharedCount: 0, positiveCount: 1, orderedCount: 0,
    });

    const listIds = async (filter: string) => {
      const result = await leadService.listPage(parseListQuery(new URLSearchParams(filter)), { id: salesId, role: "SALES" });
      return result.data.map(({ id }) => id).sort();
    };
    const newLeadIds = [newLeadA, newLeadB, newLeadC, newLeadD, newLeadE].sort();
    const createdTodayParams = new URL(buildNewLeadCreatedHref(true, start), "http://localhost").searchParams;
    const createdBeforeParams = new URL(buildNewLeadCreatedHref(false, start), "http://localhost").searchParams;
    assert.deepEqual(await listIds(createdTodayParams.toString()), [newLeadA, newLeadB, newLeadC, newLeadD, followUpOnlyLead, unworkedNewToday].sort());
    assert.deepEqual(await listIds(createdBeforeParams.toString()), [newLeadE, unworkedNewBeforeToday].sort());
    assert.deepEqual(await listIds("filter.activityDate=today&filter.activityFlow=worked"), [...newLeadIds, oldLead, otherStatusLead].sort());
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=worked"), newLeadIds);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityAction=CALL&filter.activityFlow=call"), newLeadIds);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityAction=WHATSAPP&filter.activityFlow=whatsapp"), [newLeadA]);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=responded"), [newLeadA, newLeadB, newLeadC].sort());
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=no-response"), [newLeadD]);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=interested"), [newLeadA, newLeadB, newLeadC, newLeadE].sort());
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=detail-shared"), [newLeadA]);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=positive"), [newLeadC]);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=ordered"), [newLeadE]);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=NEW&filter.activityFlow=ordered&filter.activityAction=WHATSAPP"), [newLeadE]);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=OLD&filter.activityFlow=not-interested"), [oldLead]);
    assert.deepEqual(await listIds("filter.activityDate=today&filter.status=CONVERTED&filter.activityFlow=worked"), [otherStatusLead]);
  } finally {
    if (leadIds.length) await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [salesId, otherSalesId] } } });
    await prisma.$disconnect();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.LEADBRIDGE_TEST_DATABASE_URL;

test("sales dashboard follow-up counts use exclusive UTC calendar-day boundaries and pending eligible records", { skip: !databaseUrl }, async () => {
  assert.ok(databaseUrl);
  assert.match(new URL(databaseUrl).pathname, /test/i, "refusing to run against a database not named as a test database");
  process.env.DATABASE_URL = databaseUrl;

  const [{ prisma }, { dashboardService }, { startOfTodayUTC, endOfTodayUTC }] = await Promise.all([
    import("../src/lib/prisma"),
    import("../src/services/dashboard.service"),
    import("../src/lib/utils"),
  ]);
  const marker = randomUUID().replaceAll("-", "");
  const salesId = `dashboard-followups-${marker}`;
  const otherSalesId = `dashboard-followups-other-${marker}`;
  const leadIds: string[] = [];
  const start = startOfTodayUTC();
  const end = endOfTodayUTC();
  const tomorrow = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const yesterday = new Date(start.getTime() - 1);
  const justBeforeEnd = end;

  assert.equal(start.getUTCHours(), 0, "calendar day starts at UTC midnight regardless of host timezone");
  assert.equal(start.getUTCMinutes(), 0);

  try {
    await prisma.user.create({ data: { id: salesId, name: "Dashboard Follow-ups Sales", email: `${marker}-sales@example.test`, role: "SALES" } });
    await prisma.user.create({ data: { id: otherSalesId, name: "Dashboard Follow-ups Other", email: `${marker}-other@example.test`, role: "SALES" } });

    const cases = [
      { dueDate: yesterday, status: "PENDING" as const },
      { dueDate: start, status: "PENDING" as const },
      { dueDate: justBeforeEnd, status: "PENDING" as const },
      { dueDate: tomorrow, status: "PENDING" as const },
      { dueDate: start, status: "COMPLETED" as const, completedAt: start },
      { dueDate: start, status: "CANCELLED" as const, cancelledAt: start },
      { dueDate: null, status: "PENDING" as const },
    ];
    for (const [index, followUp] of cases.entries()) {
      const lead = await prisma.lead.create({ data: { displayName: `Dashboard Follow-up ${index}`, assignedUserId: salesId } });
      leadIds.push(lead.id);
      await prisma.followUp.create({
        data: {
          title: `Dashboard follow-up ${index}`,
          leadId: lead.id,
          createdById: salesId,
          assignedUserId: salesId,
          ...followUp,
        },
      });
    }

    const deletedLead = await prisma.lead.create({ data: { displayName: "Dashboard Follow-up Deleted Lead", assignedUserId: salesId, isDeleted: true } });
    leadIds.push(deletedLead.id);
    await prisma.followUp.create({ data: { title: "Deleted lead follow-up", leadId: deletedLead.id, createdById: salesId, assignedUserId: salesId, dueDate: start, status: "PENDING" } });

    const otherLead = await prisma.lead.create({ data: { displayName: "Dashboard Follow-up Other Owner", assignedUserId: otherSalesId } });
    leadIds.push(otherLead.id);
    await prisma.followUp.create({ data: { title: "Other owner's follow-up", leadId: otherLead.id, createdById: salesId, assignedUserId: salesId, dueDate: start, status: "PENDING" } });

    const dashboard = await dashboardService.sales(salesId);
    assert.deepEqual({
      overdue: dashboard.attention.overdueFollowUpCount,
      today: dashboard.attention.todayFollowUpCount,
      upcoming: dashboard.attention.upcomingFollowUpCount,
    }, { overdue: 1, today: 2, upcoming: 1 });
  } finally {
    if (leadIds.length) await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [salesId, otherSalesId] } } });
    await prisma.$disconnect();
  }
});

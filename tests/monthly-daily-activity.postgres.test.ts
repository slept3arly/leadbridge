import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { getMonthlyDailyActivityDateRange } from "../src/lib/export/monthly-daily-activity";
import { MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows } from "../src/lib/export/monthly-daily-activity-schema";
import { generateXlsx } from "../src/services/export/xlsx-generator";
import ExcelJS from "exceljs";

const databaseUrl = process.env.LEADBRIDGE_TEST_DATABASE_URL;

test("Monthly Daily Activity is organization-wide, daily, unique, zero-filled, and follows current owner/status scope", { skip: !databaseUrl }, async () => {
  assert.ok(databaseUrl);
  assert.match(new URL(databaseUrl).pathname, /test/i, "refusing to run against a database not named as a test database");
  process.env.DATABASE_URL = databaseUrl;

  const [{ prisma }, { exportQueryService }, { dashboardService }] = await Promise.all([
    import("../src/lib/prisma"),
    import("../src/services/export/query.service"),
    import("../src/services/dashboard.service"),
  ]);
  const marker = randomUUID().replaceAll("-", "");
  const salesA = `monthly-activity-sales-a-${marker}`;
  const salesB = `monthly-activity-sales-b-${marker}`;
  const adminId = `monthly-activity-admin-${marker}`;
  const leadIds: string[] = [];
  const followUpIds: string[] = [];
  const now = new Date();
  const range = getMonthlyDailyActivityDateRange(now);
  const day1 = range.from;
  const day2 = new Date(day1.getTime() + 24 * 60 * 60 * 1000);
  const day1Date = day1.toISOString().slice(0, 10);

  const addLead = async (name: string, assignedUserId: string, status: "NEW" | "OLD" | "CONVERTED" = "NEW", createdAt = day1) => {
    const lead = await prisma.lead.create({ data: { displayName: name, assignedUserId, status, createdAt } });
    leadIds.push(lead.id);
    return lead.id;
  };
  const addInteraction = (leadId: string, actorId: string, occurredAt: Date, entries: Array<{
    type: "CALL" | "WHATSAPP";
    response: "PICKED_UP" | "REPLIED" | "NOT_PICKED_UP";
    interest?: "DETAIL_SHARED" | "POSITIVE" | "ORDERED";
  }>) => prisma.activityEvent.create({
    data: {
      leadId,
      actorId,
      type: "INTERACTION",
      occurredAt,
      entries: { create: entries.map((entry) => ({ ...entry, action: entry.type })) },
    },
  });

  try {
    await prisma.user.createMany({ data: [
      { id: salesA, name: "Monthly Activity Sales A", email: `${salesA}@example.test`, role: "SALES", salesPrivilege: "MANAGER" },
      { id: salesB, name: "Monthly Activity Sales B", email: `${salesB}@example.test`, role: "SALES", salesPrivilege: "SENIOR", managerId: salesA },
      { id: adminId, name: "Monthly Activity Admin", email: `${adminId}@example.test`, role: "ADMIN" },
    ] });

    const newFollowUpLead = await addLead("New follow-up lead", salesA);
    await addLead("Created new lead without activity", salesA);
    const positiveNewLead = await addLead("New positive lead", salesB);
    const oldLead = await addLead("Old lead across dates", salesB, "OLD");
    const convertedLead = await addLead("Converted lead worked today", salesA, "CONVERTED");
    const noResponseLead = await addLead("Activity date match without response", salesA);
    const archivedLead = await addLead("Archived lead excluded", salesA);
    const deletedLead = await addLead("Deleted lead excluded", salesA);
    const nonSalesOwnerLead = await addLead("Non-Sales owner excluded", adminId);
    const lateBoundaryLead = await addLead("Last millisecond of UTC day", salesA, "OLD");
    const nextBoundaryLead = await addLead("First millisecond of next UTC day", salesA, "CONVERTED");
    await prisma.lead.update({ where: { id: archivedLead }, data: { isArchived: true } });
    await prisma.lead.update({ where: { id: deletedLead }, data: { isDeleted: true } });

    const followUp = await prisma.followUp.create({
      data: {
        title: "Follow-up call",
        leadId: newFollowUpLead,
        createdById: salesA,
        assignedUserId: salesA,
        dueDate: day1,
        status: "COMPLETED",
        completedAt: day1,
      },
    });
    followUpIds.push(followUp.id);

    await Promise.all([
      addInteraction(newFollowUpLead, salesB, day1, [{ type: "CALL", response: "PICKED_UP", interest: "DETAIL_SHARED" }]),
      prisma.activityEvent.create({
        data: {
          leadId: newFollowUpLead,
          actorId: salesB,
          type: "INTERACTION",
          occurredAt: new Date(day1.getTime() + 1000),
          entries: { create: [
            { type: "WHATSAPP", action: "WHATSAPP", response: "REPLIED", interest: "POSITIVE" },
            { type: "FOLLOW_UP_COMPLETED", followUpId: followUp.id, message: "Follow-up completed" },
          ] },
        },
      }),
      addInteraction(positiveNewLead, salesB, day1, [{ type: "WHATSAPP", response: "REPLIED", interest: "POSITIVE" }]),
      addInteraction(oldLead, adminId, day1, [
        { type: "CALL", response: "PICKED_UP", interest: "ORDERED" },
        { type: "WHATSAPP", response: "REPLIED", interest: "ORDERED" },
      ]),
      addInteraction(oldLead, adminId, day2, [{ type: "CALL", response: "PICKED_UP", interest: "DETAIL_SHARED" }]),
      addInteraction(convertedLead, salesA, day1, [{ type: "CALL", response: "PICKED_UP" }]),
      addInteraction(lateBoundaryLead, salesA, new Date(day2.getTime() - 1), [{ type: "CALL", response: "PICKED_UP" }]),
      addInteraction(nextBoundaryLead, salesA, day2, [{ type: "WHATSAPP", response: "REPLIED" }]),
      prisma.activityEvent.create({
        data: {
          leadId: noResponseLead,
          actorId: salesA,
          type: "INTERACTION",
          occurredAt: day1,
          entries: { create: [{ type: "CALL", message: "Call recorded without response" }] },
        },
      }),
      addInteraction(archivedLead, salesA, day1, [{ type: "CALL", response: "PICKED_UP", interest: "POSITIVE" }]),
      addInteraction(deletedLead, salesA, day1, [{ type: "CALL", response: "PICKED_UP", interest: "POSITIVE" }]),
      addInteraction(nonSalesOwnerLead, adminId, day1, [{ type: "CALL", response: "PICKED_UP", interest: "POSITIVE" }]),
    ]);

    const actor = { id: adminId, role: "ADMIN" as const };
    const result = await exportQueryService.openMonthlyDailyActivity(actor);
    assert.equal(result.count, range.rowCount);
    assert.equal(result.rows.length, range.rowCount);
    assert.deepEqual(result.rows.map((row) => row.date), Array.from({ length: range.rowCount }, (_, index) => {
      const date = new Date(day1.getTime() + index * 24 * 60 * 60 * 1000);
      return date.toISOString().slice(0, 10);
    }));
    const workbookBytes = await generateXlsx(MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows(result.rows));
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(workbookBytes) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet = workbook.getWorksheet("Monthly Activity")!;
    assert.equal(sheet.columnCount, 16);
    for (const [index, row] of result.rows.entries()) {
      assert.equal((sheet.getCell(index + 3, 2).value as Date).toISOString().slice(0, 10), row.date);
      assert.equal(sheet.getCell(index + 3, 3).value, row.workedLeadsToday);
      assert.equal(row.workedLeadsToday, row.newLeadCount + row.oldLeadCount + row.convertedLeadCount);
    }

    const first = result.rows[0]!;
    assert.equal(first.date, day1Date);
    assert.equal(first.workedLeadsToday, 5, "the null-response CALL is excluded and the last millisecond is included");
    assert.equal(first.reportOnlyNewLeadFollowUp, 1);
    assert.equal(first.newLeadCount, 2);
    assert.equal(first.newLeadCreatedTodayCount, 3);
    assert.equal(first.newLeadPositiveCount, 2, "latest successful response wins for a lead/day");
    assert.equal(first.oldLeadCount, 2);
    assert.equal(first.oldLeadOrderedCount, 1);
    assert.equal(first.convertedLeadCount, 1);
    assert.equal(first.convertedLeadCallCount, 1);

    const reportActor = { id: salesA, role: "SALES" as const, salesPrivilege: "MANAGER" as const };
    const parityNow = new Date(day1.getTime() + 12 * 60 * 60 * 1000);
    const personalReport = await exportQueryService.openMonthlyDailyActivity(reportActor, undefined, parityNow);
    const personalDashboard = await dashboardService.sales(salesA, parityNow);
    const personalDay = personalReport.rows[0]!;
    const personalNew = personalDashboard.activityTree.find((branch) => branch.status === "NEW")!;
    const personalConverted = personalDashboard.activityTree.find((branch) => branch.status === "CONVERTED")!;
    assert.equal(personalDay.workedLeadsToday, personalDashboard.workedLeadsToday);
    assert.equal(personalDay.newLeadCount, personalNew.leadCount);
    assert.equal(personalDay.newLeadPositiveCount, personalNew.positiveCount);
    assert.equal(personalDay.newLeadCreatedTodayCount, personalNew.createdTodayCount);
    assert.equal(personalDay.convertedLeadCount, personalConverted.leadCount);
    assert.equal(personalDay.convertedLeadCallCount, personalConverted.callCount);

    const teamDashboard = await dashboardService.team(salesA, undefined, parityNow);
    assert.equal(teamDashboard.activityTree.find((branch) => branch.status === "OLD")?.leadCount, 1);
    assert.equal(teamDashboard.activityTree.find((branch) => branch.status === "NEW")?.positiveCount, 1);
    const seniorReport = await exportQueryService.openMonthlyDailyActivity({ id: salesB, role: "SALES", salesPrivilege: "SENIOR" }, undefined, parityNow);
    assert.equal(seniorReport.rows[0]?.workedLeadsToday, 2);
    assert.equal(personalDay.workedLeadsToday, 3, "manager personal export excludes their Senior report");
    if (range.rowCount > 1) {
      const second = result.rows[1]!;
      assert.equal(second.workedLeadsToday, 2, "the exact next-day boundary is assigned to the next bucket");
      assert.equal(second.convertedLeadCount, 1);
      assert.equal(second.oldLeadDetailSharedCount, 1);
      assert.equal(second.newLeadCreatedBeforeTodayCount, 3);
    }
    if (range.rowCount > 2) assert.equal(result.rows[2]?.workedLeadsToday, 0, "days without qualifying activity are zero-filled");
  } finally {
    if (leadIds.length) await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
    if (followUpIds.length) await prisma.followUp.deleteMany({ where: { id: { in: followUpIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [salesA, salesB, adminId] } } });
    await prisma.$disconnect();
  }
});

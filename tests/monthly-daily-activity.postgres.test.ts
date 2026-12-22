import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { getMonthlyDailyActivityDateRange } from "../src/lib/export/monthly-daily-activity";

const databaseUrl = process.env.LEADBRIDGE_TEST_DATABASE_URL;

test("Monthly Daily Activity is organization-wide, daily, unique, zero-filled, and follows current owner/status scope", { skip: !databaseUrl }, async () => {
  assert.ok(databaseUrl);
  assert.match(new URL(databaseUrl).pathname, /test/i, "refusing to run against a database not named as a test database");
  process.env.DATABASE_URL = databaseUrl;

  const [{ prisma }, { exportQueryService }] = await Promise.all([
    import("../src/lib/prisma"),
    import("../src/services/export/query.service"),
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
  const day2Date = day2.toISOString().slice(0, 10);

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
      { id: salesA, name: "Monthly Activity Sales A", email: `${salesA}@example.test`, role: "SALES" },
      { id: salesB, name: "Monthly Activity Sales B", email: `${salesB}@example.test`, role: "SALES" },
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

    const first = result.rows[0]!;
    assert.deepEqual(first, {
      date: day1Date,
      workedLeadsToday: 5,
      newLeadFollowUp: 1,
      newLeadCreated: 3,
      detailSharedOld: 0,
      detailSharedNew: 0,
      detailSharedTotal: 0,
      positiveOld: 0,
      positiveNew: 2,
      positiveTotal: 2,
      orderedOld: 1,
      orderedNew: 0,
      orderedTotal: 1,
    });
    if (range.rowCount > 1) {
      const second = result.rows[1]!;
      assert.deepEqual(second, {
        date: day2Date,
        workedLeadsToday: 1,
        newLeadFollowUp: 0,
        newLeadCreated: 0,
        detailSharedOld: 1,
        detailSharedNew: 0,
        detailSharedTotal: 1,
        positiveOld: 0,
        positiveNew: 0,
        positiveTotal: 0,
        orderedOld: 0,
        orderedNew: 0,
        orderedTotal: 0,
      });
    }
    for (const row of result.rows) {
      assert.equal(row.detailSharedTotal, row.detailSharedOld + row.detailSharedNew);
      assert.equal(row.positiveTotal, row.positiveOld + row.positiveNew);
      assert.equal(row.orderedTotal, row.orderedOld + row.orderedNew);
    }
    if (range.rowCount > 2) assert.equal(result.rows[2]?.workedLeadsToday, 0, "days without qualifying activity are zero-filled");
  } finally {
    if (leadIds.length) await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
    if (followUpIds.length) await prisma.followUp.deleteMany({ where: { id: { in: followUpIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [salesA, salesB, adminId] } } });
    await prisma.$disconnect();
  }
});

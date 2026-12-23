import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activityReasonSchema, createLeadRequestSchema, interactionActivitySchema, leadProgressRequestSchema, leadSchema, leadPatchSchema } from "../src/lib/validation";
import { resolveFollowUpAssignee } from "../src/services/follow-up-policy";
import { LEGACY_EXPORT_COLUMNS, resolveLeadProjection } from "../src/services/export/projections";
import { ACTIVITY_REASON_OPTIONS, getActivityReasonLabel } from "../src/lib/activity-reasons";
import { ACTIVITY_INTEREST_OPTIONS } from "../src/lib/activity-options";
import { getLeadDisplayName } from "../src/lib/lead-display";
import { ExampleParser } from "../src/parsers/example-parser";
import { LeadNormalizer } from "../src/runtime/lead-normalizer";
import { EXPORT_FIELDS } from "../src/lib/export/fields";
import { serializeLeadCsvRow } from "../src/services/export/csv-serialization";

const validActivity = {
  action: "CALL",
  response: "PICKED_UP",
  interest: "POSITIVE",
  notes: null,
  scheduleFollowUp: false,
  followUpDate: null,
  followUpTime: null,
};
const manualLead = (fields: Record<string, unknown>) => createLeadRequestSchema.safeParse({
  initialActivity: validActivity,
  ...fields,
});

test("lead phone validation requires exactly ten numeric digits", () => {
  assert.equal(manualLead({ name: "Valid phone", phone: "1234567890" }).success, true);
  assert.equal(manualLead({ name: "Short phone", phone: "123456789" }).success, false);
  assert.equal(manualLead({ name: "Long phone", phone: "12345678901" }).success, false);
  assert.equal(manualLead({ name: "Alphabetic phone", phone: "12345abcde" }).success, false);
  assert.equal(manualLead({ name: "Special phone", phone: "12345-7890" }).success, false);
  assert.equal(manualLead({ name: "Spaced phone", phone: " 1234567890 " }).success, false);
});

test("alternate phone is optional and uses the manual ten-digit rule", () => {
  assert.equal(manualLead({ name: "Alternate contact", phone: "1234567890", alternatePhone: "" }).success, true);
  const valid = manualLead({ name: "Alternate contact", phone: "1234567890", alternatePhone: "0987654321" });
  assert.equal(valid.success, true);
  if (valid.success) assert.equal(valid.data.alternatePhone, "0987654321");
  assert.equal(manualLead({ name: "Invalid alternate", phone: "1234567890", alternatePhone: "12345-7890" }).success, false);
  assert.equal(leadPatchSchema.safeParse({ alternatePhone: "123456789" }).success, false);
});

test("lead names may be omitted or cleared and remain null in persisted/API data", () => {
  const missing = manualLead({ email: "unnamed@example.test" });
  const blank = manualLead({ name: "   ", phone: "1234567890" });
  const clear = leadPatchSchema.safeParse({ name: " " });
  assert.equal(missing.success, true);
  assert.equal(blank.success, true);
  assert.equal(clear.success, true);
  if (missing.success) assert.equal(missing.data.name, null);
  if (blank.success) assert.equal(blank.data.name, null);
  if (clear.success) assert.equal(clear.data.name, null);
  assert.equal(getLeadDisplayName(null), "Unnamed Lead");
  assert.equal(getLeadDisplayName("  Jane  "), "Jane");
});

test("connector normalization leaves missing names nullable instead of persisting a placeholder", () => {
  const normalized = new LeadNormalizer().enrich(new ExampleParser().parse({ email: "unnamed@example.test" }), {});
  assert.equal(normalized.name, null);
});

test("new Reason values preserve the conditional NOT_INTERESTED rule and canonical labels", () => {
  const added = [
    ["COSMETIC_PRODUCTS_AND_TREATMENTS", "Cosmetic Products & Treatments"],
    ["TRADITIONAL_CLASSICAL_HEALTHCARE_PRODUCTS", "Traditional / Classical Healthcare Products"],
    ["NUTRACEUTICALS_AND_DIETARY_SUPPLEMENTS", "Nutraceuticals & Dietary Supplements"],
    ["FREE_SAMPLE", "Free Sample"],
  ] as const;
  for (const [value, label] of added) {
    assert.equal(activityReasonSchema.safeParse(value).success, true);
    assert.equal(getActivityReasonLabel(value), label);
    assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "NOT_INTERESTED", reason: value }).success, true);
    assert.equal(leadProgressRequestSchema.safeParse({ ...validActivity, interest: "NOT_INTERESTED", reason: value }).success, true);
  }
  assert.deepEqual(added.map(([value]) => ACTIVITY_REASON_OPTIONS.some((option) => option.value === value)), [true, true, true, true]);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "POSITIVE", reason: added[0][0] }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "NOT_INTERESTED", reason: null }).success, false);
});

test("new Interest values and Call cut/Hold are accepted without changing Not Interested reason rules", () => {
  assert.equal(ACTIVITY_INTEREST_OPTIONS.find(({ value }) => value === "NOT_INTERESTED")?.label, "Not interested");
  assert.equal(ACTIVITY_INTEREST_OPTIONS.some(({ value }) => (value as string) === "INTERESTED"), false);
  for (const interest of ["DETAIL_SHARED", "POSITIVE", "ORDERED"] as const) {
    assert.ok(ACTIVITY_INTEREST_OPTIONS.some((option) => option.value === interest));
    assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest }).success, true);
    assert.equal(leadProgressRequestSchema.safeParse({ ...validActivity, interest }).success, true);
    assert.equal(manualLead({ name: "Ordered outcome", phone: "1234567890", initialActivity: { ...validActivity, interest } }).success, true);
  }
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, response: "NOT_PICKED_UP", interest: "ORDERED" }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "INTERESTED" }).success, false);
  assert.equal(activityReasonSchema.safeParse("CALL_CUT_HOLD").success, true);
  assert.equal(getActivityReasonLabel("CALL_CUT_HOLD"), "Call cut/Hold");
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "NOT_INTERESTED", reason: "CALL_CUT_HOLD" }).success, true);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "DETAIL_SHARED", reason: "CALL_CUT_HOLD" }).success, false);
  assert.equal(activityReasonSchema.safeParse("FREE_SAMPLE").success, true);
  assert.equal(getActivityReasonLabel("FREE_SAMPLE"), "Free Sample");
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "NOT_INTERESTED", reason: "FREE_SAMPLE" }).success, true);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: "POSITIVE", reason: "FREE_SAMPLE" }).success, false);
});

test("lead contact validation accepts either method, trims email, and normalizes empty optional values", () => {
  const emailOnly = manualLead({ name: "Email lead", email: "  person@example.test  ", phone: "" });
  assert.equal(emailOnly.success, true);
  if (emailOnly.success) {
    assert.equal(emailOnly.data.email, "person@example.test");
    assert.equal(emailOnly.data.phone, null);
  }

  const phoneOnly = manualLead({ name: "Phone lead", email: "", phone: "1234567890" });
  assert.equal(phoneOnly.success, true);
  if (phoneOnly.success) assert.equal(phoneOnly.data.email, null);

  assert.equal(manualLead({ name: "Contactless" }).success, false);
  assert.equal(manualLead({ name: "Bad email", email: "person at example.test", phone: "" }).success, false);

  const whitespaceOptionals = manualLead({
    name: "Whitespace optionals", email: " person@example.test ", phone: "  ", company: "  ", product: "   ",
  });
  assert.equal(whitespaceOptionals.success, true);
  if (whitespaceOptionals.success) {
    assert.equal(whitespaceOptionals.data.email, "person@example.test");
    assert.equal(whitespaceOptionals.data.phone, null);
    assert.equal(whitespaceOptionals.data.company, null);
    assert.equal(whitespaceOptionals.data.product, null);
  }
  assert.equal(manualLead({ name: "Blank contacts", email: "   ", phone: "  " }).success, false);
});

test("manual lead creation requires a valid initial contact interaction", () => {
  assert.equal(createLeadRequestSchema.safeParse({ name: "Missing activity", phone: "1234567890" }).success, false);
  assert.equal(manualLead({ name: "Invalid response", phone: "1234567890", initialActivity: { ...validActivity, response: "REPLIED" } }).success, false);
  assert.equal(manualLead({ name: "No response", phone: "1234567890", initialActivity: { ...validActivity, response: "NOT_PICKED_UP", interest: null } }).success, true);
  assert.equal(manualLead({ name: "No interest", phone: "1234567890", initialActivity: { ...validActivity, interest: null } }).success, false);
});

test("lead updates share email and phone validation without requiring contact details", () => {
  assert.equal(leadSchema.partial().safeParse({}).success, true);
  assert.equal(leadSchema.partial().safeParse({ phone: "123456789" }).success, false);
  const normalized = leadSchema.partial().safeParse({ email: " person@example.test ", phone: "" });
  assert.equal(normalized.success, true);
  if (normalized.success) {
    assert.equal(normalized.data.email, "person@example.test");
    assert.equal(normalized.data.phone, null);
  }
});

test("lead writes accept only permitted statuses while historical enum values remain representable", () => {
  for (const status of ["NEW", "CONVERTED", "OLD", "REPEATED"]) {
    assert.equal(manualLead({ name: `Create status ${status}`, phone: "1234567890", status }).success, true, `${status} is accepted by Create Lead API`);
    assert.equal(leadPatchSchema.safeParse({ status }).success, true, `${status} is accepted by Lead PATCH`);
    assert.equal(leadSchema.safeParse({ name: "Status compatibility", status }).success, true, `${status} remains valid`);
    assert.equal(leadProgressRequestSchema.safeParse({
      ...validActivity,
      status,
      scheduleFollowUp: false,
    }).success, true, `${status} is accepted by Log Activity`);
  }
  for (const status of ["LOST", "SPAM", "ON_HOLD"]) {
    assert.equal(manualLead({ name: `Create status ${status}`, phone: "1234567890", status }).success, false);
    assert.equal(leadProgressRequestSchema.safeParse({ ...validActivity, status, scheduleFollowUp: false }).success, false);
    assert.equal(leadSchema.safeParse({ name: "Existing historical status", status }).success, true);
  }
});

test("manual lead forms omit Product while legacy API input remains optional", () => {
  const editForm = readFileSync("src/components/leads/lead-edit-modal.tsx", "utf8");
  const details = readFileSync("src/components/sales/lead-info-section.tsx", "utf8");
  const adminList = readFileSync("src/components/leads/admin-leads-page-content.tsx", "utf8");
  const leadPage = readFileSync("src/app/(dashboard)/admin/leads/page.tsx", "utf8");
  const detailType = readFileSync("src/hooks/use-lead-details.ts", "utf8");
  const leadService = readFileSync("src/services/lead.service.ts", "utf8");
  const manualLeadWithoutProduct = manualLead({ name: "No Product field", email: "lead@example.test" });
  const legacyInput = leadSchema.safeParse({ name: "Legacy Product input", product: "Stored value" });

  assert.doesNotMatch(editForm, /product/i);
  assert.doesNotMatch(details, /product/i);
  assert.doesNotMatch(adminList, /product/i);
  assert.doesNotMatch(leadPage, /product/i);
  assert.doesNotMatch(detailType, /product/i);
  assert.doesNotMatch(leadService, /product:\s*true/);
  assert.equal(manualLeadWithoutProduct.success, true);
  assert.equal(legacyInput.success, true);
  if (legacyInput.success) assert.equal(legacyInput.data.product, "Stored value");
});

test("lead PATCH omission preserves the stored Product value", async () => {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/leadbridge_unit_test";
  try {
    const { LeadService } = await import("../src/services/lead.service");
    const service = new LeadService();
    const existing = {
      id: "lead-product-compatibility",
      displayName: "Legacy lead",
      company: "Before",
      product: "Persisted historical value",
      updatedAt: new Date("2026-10-01T00:00:00.000Z"),
      isDeleted: false,
    };
    let stored = { ...existing };
    let updateData: Record<string, unknown> | undefined;
    const tx = {
      lead: {
        updateMany: async ({ data }: { data: Record<string, unknown> }) => {
          updateData = data;
          stored = { ...stored, ...data };
          return { count: 1 };
        },
        findUniqueOrThrow: async () => stored,
      },
    };

    await service.updateFieldsInTransaction(tx as never, existing as never, { company: "After" }, "actor-1");

    assert.equal(updateData?.company, "After");
    assert.equal("product" in (updateData ?? {}), false);
    assert.equal(stored.product, "Persisted historical value");
  } finally {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
});

test("connector mapping, CSV export compatibility, and historical Product labels remain", () => {
  const connector = readFileSync("src/runtime/connector-runtime.ts", "utf8");
  const exporter = readFileSync("src/services/export/csv-serialization.ts", "utf8");
  const history = readFileSync("src/components/sales/daily-history.tsx", "utf8");
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const legacyProjection = resolveLeadProjection(LEGACY_EXPORT_COLUMNS.leads).select;

  assert.match(connector, /product: lead\.product \?\? null/);
  assert.equal(legacyProjection.product, undefined, "unselected optional columns are not projected");
  assert.equal(resolveLeadProjection([...LEGACY_EXPORT_COLUMNS.leads, "product"]).select.product, true);
  assert.ok(EXPORT_FIELDS.leads.some((field) => field.id === "product" && field.selectable && !field.defaultSelected));
  assert.match(exporter, /product: lead\.product/);
  assert.equal(serializeLeadCsvRow({ leadNumber: "L-9", displayName: null, company: null, email: null, phone: null,
    status: "NEW", priority: "LOW", city: null, state: null, country: null, product: "Legacy Product",
    requirement: null, createdAt: new Date("2026-01-01T00:00:00Z"), source: null,
  }, ["serialNumber", "product"], 1), "1,Legacy Product\n");
  assert.match(history, /product: "Product"/);
  assert.match(schema, /product\s+String\?/);
});

test("activity validation enforces action-specific response and conditional interest", () => {
  assert.equal(interactionActivitySchema.safeParse(validActivity).success, true);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, action: "CALL", response: "REPLIED" }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, action: "WHATSAPP", response: "PICKED_UP" }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, interest: null }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, response: "NOT_PICKED_UP", interest: null }).success, true);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, action: "WHATSAPP", response: "REPLIED" }).success, true);
  const clientIdentity = interactionActivitySchema.parse({ ...validActivity, actorId: "forged-actor", assignedUserId: "forged-assignee" });
  assert.equal("actorId" in clientIdentity, false);
  assert.equal("assignedUserId" in clientIdentity, false);
});

test("follow-up scheduling requires a valid date and follows existing actor assignment rules", () => {
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, scheduleFollowUp: true, followUpDate: null }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, scheduleFollowUp: true, followUpDate: "not-a-date" }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, scheduleFollowUp: true, followUpDate: "2026-12-01T10:00:00.000Z" }).success, true);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, scheduleFollowUp: true, followUpDate: "2026-12-01" }).success, true);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, scheduleFollowUp: true, followUpDate: "2026-12-01T10:00:00" }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, followUpDate: "2026-12-01" }).success, false);
  assert.equal(interactionActivitySchema.safeParse({ ...validActivity, scheduleFollowUp: true, followUpDate: "2026-02-30" }).success, false);
  assert.equal(leadProgressRequestSchema.safeParse({ ...validActivity, completeFollowUpId: "  task-1  " }).success, true);
  assert.equal(leadProgressRequestSchema.safeParse({ ...validActivity, category: "UNKNOWN" }).success, false);
  assert.equal(leadProgressRequestSchema.safeParse({ ...validActivity, scheduleFollowUp: true, followUpDate: "2030-01-01" }).success, true);

  assert.equal(resolveFollowUpAssignee({ id: "sales-1", role: "SALES" }), "sales-1");
  assert.throws(() => resolveFollowUpAssignee({ id: "sales-1", role: "SALES" }, "sales-2"), /only to themselves/);
  assert.equal(resolveFollowUpAssignee({ id: "admin-1", role: "ADMIN" }), "admin-1");
});

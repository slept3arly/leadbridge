import test from "node:test";
import assert from "node:assert/strict";
import { activityTreeRangeSql } from "../src/lib/activity-tree-query";
import { toUtcDatabaseTimestamp } from "../src/lib/utils";
import {
  EXPORT_CATEGORIES,
  EXPORT_CATEGORY_IDS,
  EXPORT_DATE_PRESETS,
  EXPORT_FIELDS,
  EXPORT_FILTER_COMBINATION,
  EXPORT_FORMATS,
  EXPORT_LIMITS,
  EXPORT_PREVIEW_DEFAULT_LIMIT,
  EXPORT_PREVIEW_MAX_LIMIT,
  SALES_SCOPE_RULES,
  canExportCategory,
  getDefaultExportColumns,
  getExportScopePolicy,
  isImplementedExportCategory,
  leadExportFiltersSchema,
  getMonthlyDailyActivityDateRange,
  getExportDownloadMetadata,
  exportDateRangeSchema,
  exportCountRequestSchema,
  exportDownloadRequestSchema,
  exportPreviewRequestSchema,
  exportFiltersByCategory,
  parseImplementedExportCategory,
  reportExportFiltersSchema,
  resolveExportColumns,
  resolveExportDateRange,
  userExportFiltersSchema,
} from "../src/lib/export";
import { MONTHLY_DAILY_ACTIVITY_CSV_HEADERS } from "../src/services/export/csv-serialization";

test("category registry contains the stable identifiers and current/planned availability", () => {
  assert.deepEqual(EXPORT_CATEGORY_IDS, [
    "leads", "activities", "follow-ups", "notes", "users", "providers", "connectors", "sync-history", "reports", "monthly-daily-activity",
  ]);
  assert.deepEqual(Object.keys(EXPORT_CATEGORIES), [...EXPORT_CATEGORY_IDS]);
  assert.deepEqual(MONTHLY_DAILY_ACTIVITY_CSV_HEADERS, [
    "S.No.", "Date", "Worked Leads Today", "New Lead - Follow-up", "New Lead - Created",
    "Detail Shared - Old", "Detail Shared - New", "Detail Shared - Total",
    "Positive - Old", "Positive - New", "Positive - Total",
    "Ordered - Old", "Ordered - New", "Ordered - Total",
  ]);
  assert.equal(EXPORT_CATEGORIES["monthly-daily-activity"].columnSelection, false);
  assert.equal(EXPORT_CATEGORIES["monthly-daily-activity"].kind, "aggregate");

  const implemented = EXPORT_CATEGORY_IDS.filter(isImplementedExportCategory);
  assert.deepEqual(implemented, ["leads", "users", "providers", "sync-history", "reports", "monthly-daily-activity"]);
  for (const planned of ["activities", "follow-ups", "notes", "connectors"] as const) {
    assert.equal(isImplementedExportCategory(planned), false);
    assert.equal(parseImplementedExportCategory(planned), null);
  }
  assert.equal(parseImplementedExportCategory("unknown"), null);
});

test("category authorization policy matches Admin and Sales privilege matrix", () => {
  const admin = { id: "admin-1", role: "ADMIN" } as const;
  const junior = { id: "sales-1", role: "SALES", salesPrivilege: "JUNIOR" } as const;
  const senior = { id: "sales-2", role: "SALES", salesPrivilege: "SENIOR" } as const;

  for (const category of EXPORT_CATEGORY_IDS) {
    assert.equal(canExportCategory(admin, category), true, `ADMIN should access ${category}`);
    assert.equal(canExportCategory(junior, category), false, `JUNIOR should not access ${category}`);
    assert.equal(canExportCategory(senior, category), ["leads", "activities", "follow-ups", "notes", "monthly-daily-activity"].includes(category));
  }
  assert.equal(canExportCategory({ id: "sales-3", role: "SALES" }, "leads"), false, "missing privilege defaults to JUNIOR policy");
  assert.deepEqual(getExportScopePolicy("leads"), "ORGANIZATION_NON_DELETED_LEADS");
  assert.equal(canExportCategory(senior, "monthly-daily-activity"), true);
  assert.equal(canExportCategory({ id: "sales-manager", role: "SALES", salesPrivilege: "MANAGER" }, "monthly-daily-activity"), true);
  assert.equal(canExportCategory(junior, "monthly-daily-activity"), false);
  assert.deepEqual(getExportScopePolicy("monthly-daily-activity"), "ORGANIZATION_DAILY_ACTIVITY_REPORT");
  assert.deepEqual(getExportScopePolicy("follow-ups"), "FOLLOW_UPS_FOR_VISIBLE_LEADS_ASSIGNED_TO_ACTOR");
  assert.equal(SALES_SCOPE_RULES.unassignedLeads, "DENY");
  assert.equal(SALES_SCOPE_RULES.clientSuppliedIdentityCanWidenScope, false);
});

test("date range contract validates custom boundaries and resolves consistent UTC calendar windows", () => {
  assert.deepEqual(EXPORT_DATE_PRESETS, ["all-time", "today", "this-week", "yesterday", "last-7-days", "last-30-days", "this-month", "previous-month", "custom"]);
  assert.equal(exportDateRangeSchema.parse({}).preset, "all-time");
  assert.equal(exportDateRangeSchema.safeParse({ preset: "custom" }).success, false);
  assert.equal(exportDateRangeSchema.safeParse({ preset: "custom", custom: { from: "not-a-date", to: "2026-01-02" } }).success, false);
  assert.equal(exportDateRangeSchema.safeParse({ preset: "custom", custom: { from: "2026-02-02", to: "2026-02-01" } }).success, false);
  assert.equal(exportDateRangeSchema.safeParse({ preset: "custom", custom: { from: "2026-02-02", to: "2026-02-02" } }).success, true);
  assert.equal(exportDateRangeSchema.safeParse({ preset: "custom", custom: { from: "2026-02-02", to: "2026-02-03T00:00:00Z" } }).success, false);

  const now = new Date("2026-03-15T18:45:00.000Z");
  const expected = {
    "all-time": [undefined, undefined],
    today: ["2026-03-15T00:00:00.000Z", "2026-03-16T00:00:00.000Z"],
    "this-week": ["2026-03-09T00:00:00.000Z", "2026-03-16T00:00:00.000Z"],
    yesterday: ["2026-03-14T00:00:00.000Z", "2026-03-15T00:00:00.000Z"],
    "last-7-days": ["2026-03-09T00:00:00.000Z", "2026-03-16T00:00:00.000Z"],
    "last-30-days": ["2026-02-14T00:00:00.000Z", "2026-03-16T00:00:00.000Z"],
    "this-month": ["2026-03-01T00:00:00.000Z", "2026-03-16T00:00:00.000Z"],
    "previous-month": ["2026-02-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z"],
  } as const;

  for (const [preset, [from, to]] of Object.entries(expected)) {
    const range = resolveExportDateRange({ preset: preset as keyof typeof expected }, now);
    assert.equal(range.from?.toISOString(), from);
    assert.equal(range.toExclusive?.toISOString(), to);
  }

  const dateOnly = resolveExportDateRange({ preset: "custom", custom: { from: "2026-03-01", to: "2026-03-01" } }, now);
  assert.equal(dateOnly.from?.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(dateOnly.toExclusive?.toISOString(), "2026-03-02T00:00:00.000Z");
  const timestamps = resolveExportDateRange({ preset: "custom", custom: { from: "2026-03-01T02:00:00+02:00", to: "2026-03-02T00:00:00Z" } }, now);
  assert.equal(timestamps.from?.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(timestamps.toExclusive?.toISOString(), "2026-03-02T00:00:00.000Z");
});

test("monthly daily activity defaults to current UTC month through today with one row per calendar day", () => {
  const range = getMonthlyDailyActivityDateRange(new Date("2026-12-16T23:59:59.999Z"));
  assert.equal(range.from.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(range.toExclusive.toISOString(), "2026-12-17T00:00:00.000Z");
  assert.equal(range.rowCount, 16);
  assert.equal(getMonthlyDailyActivityDateRange(new Date("2026-03-01T00:00:00.000Z")).rowCount, 1);
});

test("monthly activity buckets use UTC-naive database timestamps and half-open day boundaries", () => {
  const range = getMonthlyDailyActivityDateRange(new Date("2026-04-01T00:15:00+05:30"));
  assert.equal(range.from.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(range.toExclusive.toISOString(), "2026-04-01T00:00:00.000Z");
  assert.equal(range.rowCount, 31);

  const start = new Date("2026-12-23T00:00:00.000Z");
  const nextStart = new Date("2026-12-24T00:00:00.000Z");
  assert.equal(toUtcDatabaseTimestamp(start), "2026-12-23 00:00:00.000");
  assert.equal(toUtcDatabaseTimestamp(new Date(start.getTime() - 1)), "2026-12-22 23:59:59.999");
  assert.equal(toUtcDatabaseTimestamp(new Date(nextStart.getTime() - 1)), "2026-12-23 23:59:59.999");
  assert.equal(toUtcDatabaseTimestamp(nextStart), "2026-12-24 00:00:00.000");

  const query = activityTreeRangeSql({ from: start, toExclusive: nextStart, assignedUserIds: ["fixed-user"] });
  assert.match(query.sql, /timestamp without time zone/);
  assert.match(query.sql, /event\."occurredAt" >= days\."dayStart"/);
  assert.match(query.sql, /event\."occurredAt" < days\."dayStart" \+ INTERVAL '24 hours'/);
  assert.doesNotMatch(query.sql, /timestamptz/);
  assert.ok(query.values.includes("2026-12-23 00:00:00.000"));
});

test("download metadata preserves CSV defaults and names both monthly formats by report month", () => {
  const now = new Date("2026-12-16T23:59:59.999Z");
  assert.deepEqual(getExportDownloadMetadata("monthly-daily-activity", "csv", now), {
    filename: "monthly-daily-activity-2026-12.csv",
    contentType: "text/csv; charset=utf-8",
  });
  assert.deepEqual(getExportDownloadMetadata("monthly-daily-activity", "xlsx", now), {
    filename: "monthly-daily-activity-2026-12.xlsx",
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  assert.deepEqual(getExportDownloadMetadata("leads", "csv", now), {
    filename: "leads-2026-12-16.csv",
    contentType: "text/csv; charset=utf-8",
  });
});

test("category filter contracts reject unknown keys and unsupported date fields", () => {
  for (const [category, schema] of Object.entries(exportFiltersByCategory)) {
    assert.equal(schema.safeParse({ unexpectedContractKey: true }).success, false, `${category} should reject unknown keys`);
  }
  assert.equal(leadExportFiltersSchema.safeParse({ unknownFilter: true }).success, false);
  assert.equal(leadExportFiltersSchema.safeParse({ status: ["NOT_A_STATUS"] }).success, false);
  assert.equal(leadExportFiltersSchema.safeParse({ dateField: "updatedAt" }).success, false);
  assert.equal(reportExportFiltersSchema.safeParse({ dateField: "lastContactedAt" }).success, false);
  assert.equal(userExportFiltersSchema.safeParse({ active: "yes" }).success, false);
});

test("multi-select filters deduplicate values and define AND/OR semantics", () => {
  const parsed = leadExportFiltersSchema.parse({ status: ["NEW", "NEW", "LOST"] });
  assert.deepEqual(parsed.status, ["NEW", "LOST"]);
  assert.deepEqual(EXPORT_FILTER_COMBINATION, {
    betweenGroups: "AND",
    withinMultiSelect: "OR",
    searchAcrossFields: "OR",
    searchAgainstOtherGroups: "AND",
    dateAgainstOtherGroups: "AND",
    serverAuthorization: "AND",
    duplicateMultiSelectValues: "DEDUPLICATE_PRESERVE_FIRST_ORDER",
  });
});

test("field allowlists have deterministic defaults, optional columns, and reject restricted fields", () => {
  for (const category of EXPORT_CATEGORY_IDS) {
    const fields = EXPORT_FIELDS[category];
    const defaults = EXPORT_CATEGORIES[category].defaultFields;
    const optional = EXPORT_CATEGORIES[category].optionalFields;
    assert.ok(defaults.length > 0, `${category} has declared defaults`);
    assert.equal(new Set(defaults).size, defaults.length, `${category} defaults are unique`);
    assert.equal(new Set(optional).size, optional.length, `${category} optional columns are unique`);
    assert.deepEqual(defaults, fields.filter((item) => item.defaultSelected).map((item) => item.id));
    assert.deepEqual(optional, fields.filter((item) => !item.defaultSelected && item.selectable).map((item) => item.id));
  }
  assert.deepEqual(getDefaultExportColumns("leads"), ["serialNumber", "name", "company", "phone", "status", "city", "district", "state", "source"]);
  assert.ok(EXPORT_FIELDS.leads.some((item) => item.id === "serialNumber" && item.mandatory && item.defaultSelected));
  assert.ok(EXPORT_FIELDS.leads.some((item) => item.id === "district" && item.defaultSelected && item.selectable));
  assert.ok(EXPORT_FIELDS.leads.some((item) => item.id === "product" && !item.defaultSelected && item.selectable));
  assert.ok(EXPORT_FIELDS.leads.some((item) => item.id === "category" && !item.defaultSelected && item.selectable));
  assert.ok(EXPORT_FIELDS.users.some((item) => item.id === "salesPrivilege" && !item.defaultSelected && item.selectable));
  assert.ok(EXPORT_FIELDS.users.some((item) => item.id === "phone" && item.defaultSelected && item.selectable));
  assert.ok(EXPORT_FIELDS.users.some((item) => item.id === "banned" && !item.selectable));
  assert.ok(EXPORT_FIELDS.providers.some((item) => item.id === "description" && item.selectable));
  assert.ok(EXPORT_CATEGORIES.notes.optionalFields.includes("content"));
  assert.deepEqual(resolveExportColumns("leads", ["product", "name"]), ["serialNumber", "name", "product"]);
  assert.throws(() => resolveExportColumns("leads", ["name", "name"]), /Duplicate export columns/);
  assert.throws(() => resolveExportColumns("users", ["password"]), /Unsupported export column/);
  assert.throws(() => resolveExportColumns("users", ["banned"]), /Unsupported export column/);
  assert.throws(() => resolveExportColumns("leads", ["rawPayload"]), /Unsupported export column/);
  assert.throws(() => resolveExportColumns("leads", ["customFields"]), /Unsupported export column/);
  assert.equal(EXPORT_CATEGORIES.connectors.restrictedFields.includes("raw connector configuration and secret-bearing values"), true);
});

test("request and output contracts accept supported formats and reject unavailable or unsafe selections", () => {
  const leadRequest = exportDownloadRequestSchema.safeParse({ category: "leads", filters: {}, columns: ["name", "product"] });
  assert.equal(leadRequest.success, true);
  if (leadRequest.success) assert.deepEqual(leadRequest.data.columns, ["serialNumber", "name", "product"]);
  const reorderedRequest = exportDownloadRequestSchema.safeParse({ category: "leads", filters: {}, columns: ["product", "name"] });
  assert.equal(reorderedRequest.success, true);
  if (reorderedRequest.success) assert.deepEqual(reorderedRequest.data.columns, ["serialNumber", "name", "product"]);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "leads", filters: {}, format: "xlsx" }).success, false);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "leads", filters: { unexpected: "value" } }).success, false);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "leads", filters: {}, columns: ["rawPayload"] }).success, false);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "leads", filters: {}, columns: ["name", "name"] }).success, false);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "reports", filters: {}, columns: ["summary"] }).success, false);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "unknown", filters: {} }).success, false);
  assert.deepEqual(EXPORT_FORMATS, ["csv", "xlsx"]);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "leads", filters: {}, format: "xlsx" }).success, false);
  assert.equal(exportPreviewRequestSchema.parse({ category: "leads", filters: {} }).limit, EXPORT_PREVIEW_DEFAULT_LIMIT);
  assert.equal(exportPreviewRequestSchema.safeParse({ category: "leads", filters: {}, limit: EXPORT_PREVIEW_MAX_LIMIT + 1 }).success, false);
  assert.equal(exportCountRequestSchema.safeParse({ category: "leads", filters: {} }).success, true);
  assert.equal(exportCountRequestSchema.safeParse({ category: "leads", filters: { unrecognized: true } }).success, false);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "monthly-daily-activity", filters: {} }).success, true);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "monthly-daily-activity", filters: {}, format: "xlsx" }).success, true);
  assert.equal(exportDownloadRequestSchema.safeParse({ category: "monthly-daily-activity", filters: { from: "2026-01-01" } }).success, false);
  assert.equal(exportCountRequestSchema.safeParse({ category: "monthly-daily-activity", filters: {} }).success, true);
});

test("synchronous limits and row-grain metadata are explicit", () => {
  assert.deepEqual(EXPORT_LIMITS, {
    maxRows: 50_000,
    maxSerializedBytes: 25_000_000,
    maxExecutionMs: 30_000,
    behavior: "Reject before streaming when detectable; terminate the stream without success if a later limit is exceeded.",
  });
  assert.match(EXPORT_CATEGORIES.activities.rowGrain, /ActivityEntry/);
  assert.match(EXPORT_CATEGORIES.reports.rowGrain, /aggregate/);
});

test("lead filter contract validates activityReason and rejects contradictory response/interest/reason combinations", () => {
  assert.equal(leadExportFiltersSchema.safeParse({
    responses: ["PICKED_UP"],
    interests: ["NOT_INTERESTED"],
    reasons: ["LANGUAGE_BARRIER", "PERSONAL_USE"],
  }).success, true);

  assert.equal(leadExportFiltersSchema.safeParse({
    responses: ["NOT_PICKED_UP", "NO_RESPONSE"],
    interests: ["POSITIVE"],
  }).success, false);

  assert.equal(leadExportFiltersSchema.safeParse({
    responses: ["NOT_PICKED_UP"],
    reasons: ["LANGUAGE_BARRIER"],
  }).success, false);

  assert.equal(leadExportFiltersSchema.safeParse({
    interests: ["POSITIVE"],
    reasons: ["LANGUAGE_BARRIER"],
  }).success, false);

  assert.equal(leadExportFiltersSchema.safeParse({
    reasons: ["LANGUAGE_BARRIER"],
  }).success, false);

  assert.equal(leadExportFiltersSchema.safeParse({
    interests: ["POSITIVE", "NOT_INTERESTED"],
    reasons: ["NO_CURRENT_REQUIREMENT"],
  }).success, true);

  assert.equal(leadExportFiltersSchema.safeParse({
    responses: ["PICKED_UP"],
    interests: ["NOT_INTERESTED"],
    reasons: ["INVALID_REASON"],
  }).success, false);
});

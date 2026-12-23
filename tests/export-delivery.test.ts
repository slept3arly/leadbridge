import test from "node:test";
import assert from "node:assert/strict";
import { escapeCsv } from "../src/lib/csv";
import { exportOperationLogSchema } from "../src/lib/export/output";
import { EXPORT_CSV_HEADERS, MONTHLY_DAILY_ACTIVITY_CSV_HEADERS, getExportCsvHeaders, serializeLeadCsvRow, serializeMonthlyDailyActivityCsvRecords, serializeProviderCsvRow, serializeSyncRunCsvRow, serializeUserCsvRow } from "../src/services/export/csv-serialization";
import { createCsvByteStream, type CsvExportRecord, type ExportStreamSummary } from "../src/services/export/csv-stream";
import { ExportDeadline, awaitBeforeDeadline } from "../src/services/export/deadline";
import { assertExportRowLimit } from "../src/services/export/limits";
import { ServiceError } from "../src/lib/service-errors";
import { EXPORT_FIELDS, getDefaultExportColumns } from "../src/lib/export/fields";
import { LEGACY_EXPORT_COLUMNS } from "../src/lib/export/legacy-contract";
import { sanitizeSyncErrorDiagnostic } from "../src/lib/sync-error";
import { serializeLeadCsvRecords } from "../src/services/export/csv-serialization";
import { MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows } from "../src/lib/export/monthly-daily-activity-schema";
import { getMonthlyDailyActivityDateRange } from "../src/lib/export/monthly-daily-activity";
import { generateXlsx } from "../src/services/export/xlsx-generator";
import ExcelJS from "exceljs";

async function* source(records: CsvExportRecord[], onYield?: (index: number) => void): AsyncGenerator<CsvExportRecord> {
  try {
    for (const [index, record] of records.entries()) {
      onYield?.(index);
      yield record;
    }
  } finally {
    onYield?.(-1);
  }
}

function readText(chunk: Uint8Array): string {
  return new TextDecoder().decode(chunk);
}

function parseCsvRow(row: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '"') {
      if (quoted && row[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(cell); cell = "";
    } else if (char !== "\n" || quoted) cell += char;
  }
  cells.push(cell);
  return cells;
}

test("live export defaults, metadata chips, legacy columns, and CSV headers share one contract", () => {
  const headers = EXPORT_CSV_HEADERS;
  for (const category of ["leads", "users", "providers", "sync-history"] as const) {
    const fields = EXPORT_FIELDS[category];
    const columns = LEGACY_EXPORT_COLUMNS[category];
    const declaredHeaders = columns.map((id) => fields.find((field) => field.id === id)?.header);
    assert.ok(declaredHeaders.every(Boolean), `${category} legacy columns resolve to declared fields`);
    assert.deepEqual(getDefaultExportColumns(category), columns, `${category} defaults preserve live column order`);
    assert.deepEqual(fields.filter((field) => field.defaultSelected).map((field) => field.id), columns);
    assert.deepEqual(headers[category], declaredHeaders, `${category} chips and CSV headers agree`);
  }
  for (const category of ["users", "providers"] as const) {
    for (const field of EXPORT_FIELDS[category].filter((item) => item.kind === "boolean" && item.defaultSelected)) {
      assert.equal(field.representation, "Yes/No");
    }
  }
});

test("all live CSV categories have deterministic legacy headers and Product/Error compatibility", () => {
  assert.deepEqual(EXPORT_CSV_HEADERS.leads, ["S.No.", "Name", "Company", "Phone", "Status", "City", "District", "State", "Source"]);
  assert.deepEqual(EXPORT_CSV_HEADERS.users, ["Name", "Email", "Role", "Active", "Employee Code", "Designation", "Phone", "Created At"]);
  assert.deepEqual(EXPORT_CSV_HEADERS.providers, ["Name", "Slug", "Type", "Active", "Created At"]);
  assert.deepEqual(EXPORT_CSV_HEADERS["sync-history"], ["Run ID", "Connector", "Type", "Status", "Started At", "Completed At", "Records Seen", "Created", "Updated", "Skipped", "Error"]);

  const leadColumns = ["serialNumber", "name", "product", "district"];
  assert.deepEqual(getExportCsvHeaders("leads", leadColumns), ["S.No.", "Name", "District", "Product"]);
  const leadRow = serializeLeadCsvRow({
    leadNumber: "L-1", displayName: "Lead", company: null, email: null, phone: null,
    status: "NEW", priority: "LOW", city: null, state: null, country: "US", product: "Legacy Product",
    requirement: null, createdAt: new Date("2026-11-01T00:00:00.000Z"), assignedUser: null, source: null,
  }, leadColumns, 7);
  assert.equal(parseCsvRow(leadRow).length, leadColumns.length);
  assert.deepEqual(parseCsvRow(leadRow), ["7", "Lead", "Legacy Product", ""]);
  assert.ok(!leadRow.includes("L-1"));

  const selectedUser = parseCsvRow(serializeUserCsvRow({
    name: "A", email: "a@example.test", role: "SALES", active: true, employeeCode: null, designation: null,
    phone: "+1 555 123 4567", createdAt: new Date("2026-11-01T00:00:00.000Z"), salesPrivilege: "SENIOR",
  }, ["name", "salesPrivilege"]));
  assert.deepEqual(selectedUser, ["A", "SENIOR"]);

  const runRow = serializeSyncRunCsvRow({
    id: "run-1", connector: { name: "Mailbox", type: "GMAIL" }, status: "ERROR",
    startedAt: new Date("2026-11-01T00:00:00.000Z"), completedAt: null,
    recordsSeen: 1, recordsCreated: 0, recordsUpdated: 0, recordsSkipped: 1, errorMessage: null,
  });
  assert.equal(parseCsvRow(runRow).length, EXPORT_CSV_HEADERS["sync-history"].length);
  assert.equal(parseCsvRow(runRow).at(-1), "");
  const withError = parseCsvRow(serializeSyncRunCsvRow({
    id: "run-2", connector: { name: "Mailbox", type: "GMAIL" }, status: "ERROR",
    startedAt: new Date("2026-11-01T00:00:00.000Z"), completedAt: null,
    recordsSeen: 1, recordsCreated: 0, recordsUpdated: 0, recordsSkipped: 1,
    errorMessage: "Request failed: password=hunter2; Authorization: Bearer abc123; postgres://user:pass@db.local/app",
  }));
  assert.equal(withError.at(-1), "Request failed: password=[REDACTED]; Authorization: [REDACTED]; [REDACTED CONNECTION STRING]");
});

function monthlyActivityRow(date: string, overrides: Record<string, number> = {}) {
  const values = Object.fromEntries(
    EXPORT_FIELDS["monthly-daily-activity"]
      .filter((item) => item.id !== "serialNumber" && item.id !== "date")
      .map((item) => [item.id, overrides[item.id] ?? 0]),
  );
  return { date, ...values, ...overrides } as import("../src/lib/export/monthly-daily-activity").MonthlyDailyActivityRow;
}

test("Monthly Daily Activity CSV retains its existing flat 14-column contract and formula safety", async () => {
  assert.deepEqual(MONTHLY_DAILY_ACTIVITY_CSV_HEADERS, [
    "S.No.", "Date", "Worked Leads Today", "New Lead - Follow-up", "New Lead - Created",
    "Detail Shared - Old", "Detail Shared - New", "Detail Shared - Total",
    "Positive - Old", "Positive - New", "Positive - Total",
    "Ordered - Old", "Ordered - New", "Ordered - Total",
  ]);
  const rows = [
    monthlyActivityRow("=1+1", {
      workedLeadsToday: 4, oldLeadCount: 1, reportOnlyNewLeadFollowUp: 1, newLeadCreatedTodayCount: 2,
      detailSharedOld: 1, detailSharedNew: 2, detailSharedTotal: 3,
      positiveOld: 0, positiveNew: 1, positiveTotal: 1,
    }),
    monthlyActivityRow("2026-12-02"),
  ];
  const records: CsvExportRecord[] = [];
  for await (const record of serializeMonthlyDailyActivityCsvRecords(rows)) records.push(record);
  assert.equal(records[0]?.dataRows, 0);
  assert.deepEqual(parseCsvRow(records[0]!.csv), [...MONTHLY_DAILY_ACTIVITY_CSV_HEADERS]);
  assert.deepEqual(parseCsvRow(records[1]!.csv), ["1", "'=1+1", "4", "1", "2", "1", "2", "3", "0", "1", "1", "0", "0", "0"]);
  assert.deepEqual(parseCsvRow(records[2]!.csv).slice(0, 3), ["2", "2026-12-02", "0"]);
});

test("Monthly Daily Activity XLSX reads back the exact 16-column grouped layout and daily values", async () => {
  const rows = [
    monthlyActivityRow("2026-12-01", {
      workedLeadsToday: 4, newLeadCount: 2, oldLeadCount: 1, convertedLeadCount: 1,
      reportOnlyNewLeadFollowUp: 1, newLeadCreatedTodayCount: 2,
      detailSharedOld: 1, detailSharedNew: 2, detailSharedTotal: 3,
      positiveOld: 0, positiveNew: 1, positiveTotal: 1,
      orderedOld: 1, orderedNew: 2, orderedTotal: 3,
    }),
    monthlyActivityRow("2026-12-02"),
  ];
  assert.equal(rows[0]!.workedLeadsToday, rows[0]!.newLeadCount + rows[0]!.oldLeadCount + rows[0]!.convertedLeadCount);
  const xlsx = await generateXlsx(MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows(rows));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(xlsx) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const worksheet = workbook.getWorksheet("Monthly Activity")!;

  assert.equal(worksheet.columnCount, 16);
  assert.equal(worksheet.getRow(3).cellCount, 16);
  assert.deepEqual(Array.from({ length: 16 }, (_, index) => worksheet.getCell(1, index + 1).value), [
    "S.No.", "Date", "Worked Leads Today", "Old Lead", "Converted Lead", "New Lead", "New Lead",
    "Detail Shared", "Detail Shared", "Detail Shared", "Positive", "Positive", "Positive", "Ordered", "Ordered", "Ordered",
  ]);
  assert.deepEqual(Array.from({ length: 16 }, (_, index) => worksheet.getCell(2, index + 1).value), [
    "S.No.", "Date", "Worked Leads Today", "Old Lead", "Converted Lead", "Follow-up", "Created",
    "Old", "New", "Total", "Old", "New", "Total", "Old", "New", "Total",
  ]);
  assert.deepEqual([...(worksheet.model.merges ?? [])].sort(), [
    "A1:A2", "B1:B2", "C1:C2", "D1:D2", "E1:E2", "F1:G1", "H1:J1", "K1:M1", "N1:P1",
  ]);
  assert.equal(worksheet.views[0]?.state, "frozen");
  assert.equal(worksheet.views[0]?.xSplit, 3);
  assert.equal(worksheet.views[0]?.ySplit, 2);
  assert.equal(worksheet.views[0]?.topLeftCell, "D3");

  assert.equal(worksheet.getCell("A3").value, 1);
  assert.equal(worksheet.getCell("A3").type, ExcelJS.ValueType.Number);
  assert.equal(worksheet.getCell("B3").value instanceof Date, true);
  assert.equal((worksheet.getCell("B3").value as Date).toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(worksheet.getCell("C3").value, 4);
  assert.equal(worksheet.getCell("D3").value, 1);
  assert.equal(worksheet.getCell("E3").value, 1);
  assert.equal(worksheet.getCell("D3").type, ExcelJS.ValueType.Number);
  assert.equal(worksheet.getCell("E3").type, ExcelJS.ValueType.Number);
  const fillColor = (address: string) => {
    const fill = worksheet.getCell(address).fill;
    return fill.type === "pattern" ? fill.fgColor?.argb : undefined;
  };
  for (const address of ["D3", "E3", "F3", "G3", "D4", "E4", "F4", "G4"]) {
    assert.equal(fillColor(address), "FFE2E8F0", `${address} should highlight the Old, Converted, or New Lead data columns`);
  }
  for (const address of ["A3", "B3", "C3", "H3", "I3", "J3", "K3", "L3", "M3", "N3", "O3", "P3"]) {
    assert.equal(fillColor(address), undefined, `${address} must not receive the highlight fill`);
  }
  assert.match(String(worksheet.getCell("F2").note), /Report-only metric/);
  assert.equal(worksheet.getCell("F3").value, 1);
  assert.equal(worksheet.getCell("G3").value, 2);
  assert.equal(worksheet.getCell("H3").value, 1);
  assert.equal(worksheet.getCell("I3").value, 2);
  assert.equal(worksheet.getCell("J3").value, 3);
  assert.equal(worksheet.getCell("H3").value as number + (worksheet.getCell("I3").value as number), worksheet.getCell("J3").value);
  assert.equal(worksheet.getCell("K3").value as number + (worksheet.getCell("L3").value as number), worksheet.getCell("M3").value);
  assert.equal(worksheet.getCell("N3").value as number + (worksheet.getCell("O3").value as number), worksheet.getCell("P3").value);
  assert.equal(worksheet.getCell("A4").value, 2);
  assert.equal(worksheet.getCell("C4").value, 0);
  assert.equal(worksheet.getCell("P4").value, 0);

  const csvRecords: CsvExportRecord[] = [];
  for await (const record of serializeMonthlyDailyActivityCsvRecords(rows)) csvRecords.push(record);
  const csvValues = parseCsvRow(csvRecords[1]!.csv).map((value, index) => index === 1 ? new Date(`${value}T00:00:00.000Z`).toISOString() : Number(value));
  const xlsxValues = Array.from({ length: 16 }, (_, index) => worksheet.getCell(3, index + 1).value).map((value, index) => index === 1 ? (value as Date).toISOString() : value);
  assert.deepEqual(xlsxValues.slice(0, 3), csvValues.slice(0, 3));
  assert.deepEqual(xlsxValues.slice(5, 7), csvValues.slice(3, 5));
  assert.deepEqual(xlsxValues.slice(7), csvValues.slice(5));
});

test("monthly UTC month-start and month-end bucket dates survive XLSX read-back unchanged", async () => {
  const range = getMonthlyDailyActivityDateRange(new Date("2026-04-01T00:15:00+05:30"));
  const rows = Array.from({ length: range.rowCount }, (_, index) => monthlyActivityRow(
    new Date(range.from.getTime() + index * 86_400_000).toISOString().slice(0, 10),
    index === range.rowCount - 1 ? { workedLeadsToday: 1, newLeadCount: 0, oldLeadCount: 0, convertedLeadCount: 1 } : {},
  ));
  const bytes = await generateXlsx(MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows(rows));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const worksheet = workbook.getWorksheet("Monthly Activity")!;
  assert.equal(rows.length, 31);
  assert.equal(rows[0]?.date, "2026-03-01");
  assert.equal(rows.at(-1)?.date, "2026-03-31");
  assert.equal((worksheet.getCell("B3").value as Date).toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal((worksheet.getCell("B33").value as Date).toISOString(), "2026-03-31T00:00:00.000Z");
  assert.equal(worksheet.getCell("C33").value, 1, "the UTC-today activity remains assigned to the UTC-today row");
  assert.equal(worksheet.getCell("E33").value, 1);
  assert.equal(new Set(rows.map((row) => row.date)).size, rows.length, "adjacent dates are neither duplicated nor omitted");
});

test("fixed UTC midnight and month-transition activities land in adjacent XLSX date buckets", async () => {
  const activityInstants = [
    "2026-12-31T23:59:59.999Z",
    "2027-01-01T00:00:00.000Z",
    "2027-01-01T23:59:59.999Z",
    "2027-01-02T00:00:00.000Z",
  ].map((value) => new Date(value));
  const counts = new Map<string, number>();
  for (const occurredAt of activityInstants) {
    const date = occurredAt.toISOString().slice(0, 10);
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  const rows = ["2026-12-31", "2027-01-01", "2027-01-02"].map((date) => monthlyActivityRow(date, {
    workedLeadsToday: counts.get(date) ?? 0,
  }));
  const bytes = await generateXlsx(MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA, toMonthlyDailyActivityExportRows(rows));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const worksheet = workbook.getWorksheet("Monthly Activity")!;

  assert.deepEqual(rows.map((row) => row.workedLeadsToday), [1, 2, 1]);
  assert.deepEqual([3, 4, 5].map((row) => (worksheet.getCell(row, 2).value as Date).toISOString().slice(0, 10)), [
    "2026-12-31", "2027-01-01", "2027-01-02",
  ]);
  assert.deepEqual([3, 4, 5].map((row) => worksheet.getCell(row, 3).value), [1, 2, 1]);
  assert.equal(rows.reduce((sum, row) => sum + row.workedLeadsToday, 0), activityInstants.length);
});

test("Leads S.No. begins at one and stays sequential across streamed query batches", async () => {
  const rowsFromBatches = async function* () {
    for (let index = 0; index < 251; index++) {
      yield {
        leadNumber: `L-${index + 1000}`, displayName: `Lead ${index + 1}`, company: null, email: null, phone: null,
        status: "NEW", priority: "LOW", city: null, state: null, country: null, product: null, requirement: null,
        createdAt: new Date("2026-01-01T00:00:00Z"), source: null,
      };
    }
  };
  const rows: string[][] = [];
  for await (const record of serializeLeadCsvRecords(rowsFromBatches(), ["serialNumber", "name"])) {
    rows.push(parseCsvRow(record.csv));
  }
  assert.deepEqual(rows[0], ["S.No.", "Name"]);
  assert.deepEqual(rows[1], ["1", "Lead 1"]);
  assert.deepEqual(rows[250], ["250", "Lead 250"]);
  assert.deepEqual(rows[251], ["251", "Lead 251"]);
  assert.equal(rows.flat().some((cell) => cell.startsWith("L-")), false);
});

test("CSV encoding preserves quoting, CRLF, Unicode, nulls and phone numbers while neutralizing formulas", () => {
  const row = serializeProviderCsvRow({ name: "Acme, \"Global\"\r\n世界", slug: "acme", sourceType: "WEB", active: true, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  assert.ok(row.startsWith("\"Acme, \"\"Global\"\"\r\n世界\",acme,WEB,Yes,"));
  assert.ok(row.endsWith("2026-11-01T00:00:00.000Z\n"));

  const user = serializeUserCsvRow({ name: "=HYPERLINK(\"x\")", email: "é@example.test", role: "ADMIN", active: false, employeeCode: null, designation: null, phone: null, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  assert.ok(user.startsWith("\"'=HYPERLINK(\"\"x\"\")\",é@example.test,ADMIN,No,,,"));
  assert.equal(escapeCsv("+1 (555) 123-4567", "phone"), "+1 (555) 123-4567");
  assert.equal(escapeCsv("+SUM(1,1)"), "\"'+SUM(1,1)\"");
  assert.equal(escapeCsv("-cmd"), "'-cmd");
  assert.equal(escapeCsv("@SUM(1,1)"), "\"'@SUM(1,1)\"");
  assert.equal(escapeCsv("=1+1"), "'=1+1");
  assert.equal(escapeCsv("\t=1+1"), "'\t=1+1");
  assert.equal(escapeCsv("\r=1+1"), "\"'\r=1+1\"");
  assert.equal(escapeCsv(-42), "-42");
  assert.equal(escapeCsv("-42", "number"), "-42");
  assert.equal(escapeCsv("-cmd", "number"), "'-cmd");
  assert.equal(escapeCsv("=bad,\"value\"\nnext"), "\"'=bad,\"\"value\"\"\nnext\"");
  assert.equal(escapeCsv(42), "42");
  assert.equal(escapeCsv(null), "");
  assert.equal(escapeCsv(""), "");

  const phoneUser = parseCsvRow(serializeUserCsvRow({ name: "A", email: "a@example.test", role: "SALES", active: true, employeeCode: null, designation: null, phone: "+1 555 123 4567", createdAt: new Date("2026-11-01T00:00:00.000Z") }));
  assert.equal(phoneUser.length, EXPORT_CSV_HEADERS.users.length);
  assert.equal(phoneUser[3], "Yes");
  assert.equal(phoneUser[6], "+1 555 123 4567");
});

test("sync diagnostics are safe for display and preserve absent or ordinary errors", () => {
  assert.equal(sanitizeSyncErrorDiagnostic(null), "");
  assert.equal(sanitizeSyncErrorDiagnostic("Remote returned 503"), "Remote returned 503");
  assert.equal(sanitizeSyncErrorDiagnostic("api_key=abc123"), "api_key=[REDACTED]");
  assert.equal(sanitizeSyncErrorDiagnostic("X-API-Key: abc123"), "X-API-Key: [REDACTED]");
  assert.equal(sanitizeSyncErrorDiagnostic("failed with Bearer abc123"), "failed with [REDACTED]");
});

test("stream pulls rows incrementally without buffering the complete export", async () => {
  const yielded: number[] = [];
  const complete: ExportStreamSummary[] = [];
  const startedAt = Date.now();
  const deadline = new ExportDeadline(startedAt);
  const stream = createCsvByteStream(source([
    { csv: "Header\n", dataRows: 0 },
    { csv: "one\n" },
    { csv: "two\n" },
  ], (index) => yielded.push(index)), deadline, (summary) => complete.push(summary));
  const reader = stream.getReader();

  assert.equal(readText((await reader.read()).value!), "Header\n");
  assert.deepEqual(yielded, [0]);
  assert.equal(readText((await reader.read()).value!), "one\n");
  assert.deepEqual(yielded, [0, 1]);
  assert.equal(readText((await reader.read()).value!), "two\n");
  assert.equal((await reader.read()).done, true);
  assert.equal(complete[0]?.outcome, "SUCCESS");
  assert.equal(complete[0]?.rowCount, 2);
  assert.equal(complete[0]?.byteCount, new TextEncoder().encode("Header\none\ntwo\n").byteLength);
});

test("stream cancellation stops source iteration and reports cancellation", async () => {
  const events: number[] = [];
  const complete: ExportStreamSummary[] = [];
  const deadline = new ExportDeadline(Date.now());
  const stream = createCsvByteStream(source([
    { csv: "Header\n", dataRows: 0 }, { csv: "one\n" }, { csv: "two\n" },
  ], (index) => events.push(index)), deadline, (summary) => complete.push(summary));
  const reader = stream.getReader();
  await reader.read();
  await reader.cancel();
  assert.deepEqual(events, [0, -1]);
  assert.equal(complete[0]?.outcome, "CANCELLED");
  assert.equal(deadline.signal.aborted, true);
});

test("row and byte limits terminate the stream without reporting success", async () => {
  const rowComplete: ExportStreamSummary[] = [];
  const rowDeadline = new ExportDeadline(Date.now());
  const rowStream = createCsvByteStream(source([{ csv: "h\n", dataRows: 0 }, { csv: "1\n" }, { csv: "2\n" }]), rowDeadline, (summary) => rowComplete.push(summary), { maxRows: 1, maxSerializedBytes: 100 });
  const rowReader = rowStream.getReader();
  await rowReader.read();
  await rowReader.read();
  await assert.rejects(() => rowReader.read(), /Export stream failed/);
  assert.equal(rowComplete[0]?.outcome, "LIMIT_EXCEEDED");
  assert.equal(rowComplete[0]?.reasonCode, "ROW_LIMIT");

  const byteComplete: ExportStreamSummary[] = [];
  const byteDeadline = new ExportDeadline(Date.now());
  const byteStream = createCsvByteStream(source([{ csv: "h\n", dataRows: 0 }, { csv: "1234\n" }]), byteDeadline, (summary) => byteComplete.push(summary), { maxRows: 10, maxSerializedBytes: 2 });
  const byteReader = byteStream.getReader();
  assert.equal(readText((await byteReader.read()).value!), "h\n");
  await assert.rejects(() => byteReader.read(), /Export stream failed/);
  assert.equal(byteComplete[0]?.reasonCode, "BYTE_LIMIT");
});

test("query and serialization failures error the body without appending diagnostics", async () => {
  async function* failed() {
    yield { csv: "header\n", dataRows: 0 };
    throw new Error("secret query and SQL details");
  }
  const complete: ExportStreamSummary[] = [];
  const stream = createCsvByteStream(failed(), new ExportDeadline(Date.now()), (summary) => complete.push(summary));
  const reader = stream.getReader();
  assert.equal(readText((await reader.read()).value!), "header\n");
  await assert.rejects(() => reader.read(), /Export stream failed/);
  assert.equal(complete[0]?.outcome, "FAILED");
  assert.equal(complete[0]?.reasonCode, "QUERY_FAILED");

  assert.throws(() => assertExportRowLimit(50_001), (error) => error instanceof ServiceError && error.status === 413);
  assert.doesNotThrow(() => assertExportRowLimit(50_000));
});

test("accountability callback failure does not corrupt a complete CSV", async () => {
  const stream = createCsvByteStream(source([{ csv: "header\n", dataRows: 0 }, { csv: "row\n" }]), new ExportDeadline(Date.now()), () => { throw new Error("logging backend details"); });
  const reader = stream.getReader();
  assert.equal(readText((await reader.read()).value!), "header\n");
  assert.equal(readText((await reader.read()).value!), "row\n");
  assert.equal((await reader.read()).done, true);
});

test("execution deadline rejects pre-stream work and logs remain redacted", async () => {
  const deadline = new ExportDeadline(Date.now(), 20);
  await assert.rejects(() => awaitBeforeDeadline(new Promise<string>(() => undefined), deadline), /EXPORT_TIMEOUT/);
  deadline.dispose();
  assert.equal(exportOperationLogSchema.safeParse({
    actorId: "user-1", actorRole: "ADMIN", category: "leads", startedAt: new Date().toISOString(), durationMs: 12,
    outcome: "CANCELLED", rowCount: 1, byteCount: 20, safeMetadata: { activeFilterGroups: ["search"] },
  }).success, true);
  assert.equal(exportOperationLogSchema.safeParse({
    actorId: "user-1", actorRole: "ADMIN", category: "leads", startedAt: new Date().toISOString(), durationMs: 12,
    outcome: "FAILED", safeMetadata: { searchTerm: "customer@example.test" },
  }).success, false);
});

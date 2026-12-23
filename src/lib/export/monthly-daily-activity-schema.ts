import { EXPORT_FIELDS } from "@/lib/export/fields";
import type { ExportSchema } from "@/lib/export/schema";
import type { MonthlyDailyActivityRow } from "@/lib/export/monthly-daily-activity";

export type MonthlyDailyActivityExportRow = MonthlyDailyActivityRow & { serialNumber: number };

const monthlyDailyActivityFields = EXPORT_FIELDS["monthly-daily-activity"];

export const MONTHLY_DAILY_ACTIVITY_EXPORT_SCHEMA: ExportSchema<MonthlyDailyActivityExportRow> = {
  id: "monthly-daily-activity",
  worksheet: { name: "Monthly Activity", freezeHeaderRows: 2, freezeColumns: 3 },
  columns: monthlyDailyActivityFields.map((field) => ({
    id: field.id,
    header: field.header,
    dataType: field.kind,
    value: (row) => row[field.id as keyof MonthlyDailyActivityExportRow] as string | number,
    ...(field.spreadsheet ? { spreadsheet: field.spreadsheet } : {}),
  })),
};

export function toMonthlyDailyActivityExportRows(rows: readonly MonthlyDailyActivityRow[]): MonthlyDailyActivityExportRow[] {
  return rows.map((row, index) => ({ serialNumber: index + 1, ...row }));
}

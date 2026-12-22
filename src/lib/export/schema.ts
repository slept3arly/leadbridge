import type { ExportValueKind, ExportSpreadsheetPresentation } from "@/lib/export/fields";

export type ExportCellValue = string | number | boolean | Date | null;

export type ExportColumnSchema<Row> = {
  id: string;
  header: string;
  dataType: ExportValueKind;
  value: (row: Row, index: number) => ExportCellValue;
  spreadsheet?: ExportSpreadsheetPresentation;
};

export type ExportWorksheetSchema<Row> = {
  name: string;
  columns: readonly ExportColumnSchema<Row>[];
  freezeHeaderRows?: number;
  freezeColumns?: number;
};

export type ExportSchema<Row> = {
  id: string;
  columns: readonly ExportColumnSchema<Row>[];
  worksheets?: readonly ExportWorksheetSchema<Row>[];
  worksheet?: {
    name: string;
    freezeHeaderRows?: number;
    freezeColumns?: number;
  };
};

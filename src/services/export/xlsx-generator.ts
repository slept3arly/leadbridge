import ExcelJS from "exceljs";
import type { ExportSchema } from "@/lib/export/schema";

const thinBorder = { style: "thin" as const, color: { argb: "FFD7DEE8" } };
const groupBorder = { style: "medium" as const, color: { argb: "FFB8C4D2" } };
const highlightedDataFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFE2E8F0" } };

function setCellValue(cell: ExcelJS.Cell, value: unknown, dataType: string): void {
  if (dataType === "date" && typeof value === "string") {
    cell.value = new Date(`${value}T00:00:00.000Z`);
    cell.numFmt = "yyyy-mm-dd";
    return;
  }
  if (dataType === "number" && typeof value === "number") {
    cell.value = value;
    cell.numFmt = "0";
    return;
  }
  cell.value = value as ExcelJS.CellValue;
}

/** Document-model generation is intended for bounded, presentation-heavy exports. */
export async function generateXlsx<Row>(schema: ExportSchema<Row>, rows: readonly Row[]): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LeadBridge";
  workbook.subject = schema.id;
  const worksheets = schema.worksheets ?? [{
    name: schema.worksheet?.name ?? schema.id,
    columns: schema.columns,
    freezeHeaderRows: schema.worksheet?.freezeHeaderRows ?? 1,
    freezeColumns: schema.worksheet?.freezeColumns ?? 0,
  }];

  for (const worksheetSchema of worksheets) {
    const worksheet = workbook.addWorksheet(worksheetSchema.name);
    const columns = worksheetSchema.columns;
    const headerRows = worksheetSchema.freezeHeaderRows ?? 1;
    const freezeColumns = worksheetSchema.freezeColumns ?? 0;

    worksheet.columns = columns.map((column) => ({
      key: column.id,
      width: column.spreadsheet?.width ?? Math.max(12, Math.min(32, column.header.length + 2)),
    }));
    worksheet.views = [{
      state: "frozen",
      xSplit: freezeColumns,
      ySplit: headerRows,
      topLeftCell: `${worksheet.getColumn(freezeColumns + 1).letter}${headerRows + 1}`,
      showGridLines: false,
    }];

    const top = worksheet.getRow(1);
    const sub = headerRows > 1 ? worksheet.getRow(2) : undefined;
    let columnOffset = 0;
    while (columnOffset < columns.length) {
      const column = columns[columnOffset]!;
      const columnNumber = columnOffset + 1;
      const group = column.spreadsheet?.group;
      if (!group || headerRows < 2) {
        if (headerRows > 1) worksheet.mergeCells(1, columnNumber, headerRows, columnNumber);
        top.getCell(columnNumber).value = column.header;
        columnOffset += 1;
        continue;
      }

      let groupEndOffset = columnOffset + 1;
      while (groupEndOffset < columns.length && columns[groupEndOffset]?.spreadsheet?.group?.id === group.id) {
        groupEndOffset += 1;
      }
      const groupStartColumn = columnOffset + 1;
      const groupEndColumn = groupEndOffset;
      if (groupStartColumn < groupEndColumn) worksheet.mergeCells(1, groupStartColumn, 1, groupEndColumn);
      top.getCell(groupStartColumn).value = group.label;
      for (let groupOffset = columnOffset; groupOffset < groupEndOffset; groupOffset += 1) {
        const groupedColumn = columns[groupOffset]!;
        const subheaderCell = sub!.getCell(groupOffset + 1);
        subheaderCell.value = groupedColumn.spreadsheet?.group?.subheader ?? groupedColumn.header;
        if (groupedColumn.spreadsheet?.note) subheaderCell.note = groupedColumn.spreadsheet.note;
      }
      columnOffset = groupEndOffset;
    }

    for (const row of [top, ...(sub ? [sub] : [])]) {
      row.height = row.number === 1 ? 25 : 22;
      row.font = { bold: true, color: { argb: "FF243447" } };
      row.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      row.eachCell({ includeEmpty: true }, (cell, index) => {
        const column = columns[index - 1];
        const isGroupEnd = column?.spreadsheet?.group && columns[index]?.spreadsheet?.group?.id !== column.spreadsheet.group.id;
        cell.border = {
          top: thinBorder,
          bottom: thinBorder,
          left: thinBorder,
          right: isGroupEnd ? groupBorder : thinBorder,
        };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: row.number === 1 ? "FFF1F5F9" : "FFF8FAFC" } };
      });
    }

    for (const [rowIndex, record] of rows.entries()) {
      const worksheetRow = worksheet.getRow(headerRows + rowIndex + 1);
      columns.forEach((column, index) => {
        const cell = worksheetRow.getCell(index + 1);
        setCellValue(cell, column.value(record, rowIndex), column.dataType);
        if (column.spreadsheet?.highlight) cell.fill = highlightedDataFill;
        cell.alignment = { vertical: "middle", horizontal: column.dataType === "number" ? "right" : "left" };
        cell.border = {
          bottom: thinBorder,
          right: column.spreadsheet?.group && columns[index + 1]?.spreadsheet?.group?.id !== column.spreadsheet.group.id ? groupBorder : thinBorder,
        };
      });
      worksheetRow.commit();
    }
    top.commit();
    sub?.commit();
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const copy = Uint8Array.from(buffer as unknown as Iterable<number>);
  return copy.buffer;
}

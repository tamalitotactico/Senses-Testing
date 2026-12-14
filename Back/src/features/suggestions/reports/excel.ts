import ExcelJS from "exceljs";
import type { SuggestionReport } from "./types";
import { reportHeader, reportTables, type ReportCell } from "./presentation";

export async function renderSuggestionReportExcel(report: SuggestionReport): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SENSES - Recursos Humanos";
  workbook.created = new Date(report.generatedAt);
  const sheets = new Map<string, ExcelJS.Worksheet>();
  for (const name of ["Resumen", "Distribuciones", "Prioridades", "Pendientes", "Acciones", "Recurrencia", "Tendencia"]) {
    const sheet = workbook.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1 }],
      pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.columns = [{ width: 60 }, ...Array.from({ length: 4 }, () => ({ width: 22 }))];
    const title = sheet.addRow([`SENSES | ${name} del buzón`]);
    title.font = { name: "Calibri", size: 15, bold: true, color: { argb: "FF155E63" } };
    title.height = 30;
    sheet.headerFooter.oddFooter = "Uso interno HR | Página &P de &N";
    sheets.set(name, sheet);
  }
  const summary = sheets.get("Resumen")!;
  for (const line of reportHeader(report)) {
    const row = summary.addRow([line]);
    summary.mergeCells(row.number, 1, row.number, 5);
    row.alignment = { wrapText: true, vertical: "middle" };
    row.height = Math.max(30, Math.ceil(line.length / 120) * 18);
  }
  const addCell = (cell: ExcelJS.Cell, source: ReportCell) => {
    if (source !== null && typeof source === "object") {
      cell.value = source.value === null ? "No aplica" : source.format === "percentage" ? source.value / 100 : source.value;
      cell.numFmt = source.format === "percentage" ? "0.00%" : "0.00";
    } else {
      cell.value = source === null ? "No aplica" : source;
      if (typeof source === "number") cell.numFmt = "0";
    }
    cell.font = { name: "Calibri", size: 11 };
    cell.alignment = { wrapText: true, vertical: "middle" };
  };
  for (const table of reportTables(report)) {
    const sheet = sheets.get(table.sheet)!;
    sheet.addRow([]);
    const title = sheet.addRow([table.title]);
    title.font = { name: "Calibri", size: 12, bold: true, color: { argb: "FF155E63" } };
    title.height = 25;
    const header = sheet.addRow(table.headers);
    header.height = 34;
    header.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF155E63" } };
      cell.font = { name: "Calibri", bold: true, color: { argb: "FFFFFFFF" } };
      cell.alignment = { wrapText: true, vertical: "middle" };
    });
    table.rows.forEach((values, index) => {
      const row = sheet.addRow([]);
      row.height = 32;
      values.forEach((value, column) => {
        const cell = row.getCell(column + 1);
        addCell(cell, value);
        if (index % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      });
    });
    if (!table.rows.length) sheet.addRow(["Sin registros"]);
  }
  summary.addRow([]);
  summary.addRow(["Metodología y denominadores"]).font = { bold: true, color: { argb: "FF155E63" } };
  for (const note of [...report.methodology.notes,
    "Porcentajes generales: recibidos; prioridades: alta/crítica; recurrencia: recurrentes; pendientes: abiertos; resultados: acciones evaluadas.",
    `Límites: ${report.methodology.limits.cases} casos, ${report.methodology.limits.actions} acciones, ${report.methodology.limits.months} meses.`]) {
    const row = summary.addRow([note]);
    summary.mergeCells(row.number, 1, row.number, 5);
    row.alignment = { wrapText: true, vertical: "middle" };
    row.height = Math.ceil(note.length / 120) * 18 + 12;
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

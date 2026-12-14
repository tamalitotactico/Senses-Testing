import ExcelJS from "exceljs";
import { AttendanceMonthlyReport } from "./types";

export async function renderAttendanceReportExcel(
  report: AttendanceMonthlyReport
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SENSES - Recursos Humanos";
  workbook.created = new Date();

  // -------------------------------------------------------------
  // HOJA 1: RESUMEN POR COLABORADOR
  // -------------------------------------------------------------
  const summarySheet = workbook.addWorksheet("Resumen de Personal", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  // Título
  summarySheet.mergeCells("A1:O1");
  const title1 = summarySheet.getCell("A1");
  title1.value = `SENSES | REPORTE MENSUAL DE ASISTENCIA - ${report.month}`;
  title1.font = { name: "Calibri", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  title1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF155E63" } };
  title1.alignment = { vertical: "middle", horizontal: "center" };
  summarySheet.getRow(1).height = 28;

  // Subtítulo
  summarySheet.mergeCells("A2:O2");
  const subTitle1 = summarySheet.getCell("A2");
  subTitle1.value = `Generado el: ${new Date(report.generatedAt).toLocaleString("es-PE")} | Total colaboradores: ${report.totals.totalEmployees}`;
  subTitle1.font = { name: "Calibri", size: 10, italic: true };
  subTitle1.alignment = { vertical: "middle", horizontal: "center" };
  summarySheet.getRow(2).height = 18;

  // Cabeceras
  const headers1 = [
    "DNI",
    "Colaborador",
    "Rol(es)",
    "Días Programados",
    "Días Asistidos",
    "Puntuales",
    "Tardanzas",
    "Min. Tardanza",
    "Salidas Anticipadas",
    "Min. Anticipados",
    "Ausencias",
    "Justificadas",
    "Permisos",
    "Sin Salida",
    "Horas Trabajadas",
  ];

  const headerRow1 = summarySheet.getRow(4);
  headerRow1.values = headers1;
  headerRow1.height = 26;
  headerRow1.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF155E63" } };
    cell.font = { name: "Calibri", bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  let rowNum1 = 5;
  for (const person of report.people) {
    const row = summarySheet.getRow(rowNum1);
    const workedHours = (person.workedMinutes / 60).toFixed(1);
    row.values = [
      person.dni,
      person.fullName,
      person.roles.join(", "),
      person.scheduledDays,
      person.attendedDays,
      person.punctualDays,
      person.lateDays,
      person.totalLateMinutes,
      person.earlyLeaveDays,
      person.totalEarlyLeaveMinutes,
      person.absentDays,
      person.justifiedDays,
      person.leaveDays,
      person.incompleteDays,
      workedHours,
    ];

    if (rowNum1 % 2 === 0) {
      row.eachCell((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      });
    }

    row.eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      cell.alignment = { vertical: "middle" };
    });

    rowNum1++;
  }

  summarySheet.columns = [
    { key: "dni", width: 12 },
    { key: "name", width: 28 },
    { key: "roles", width: 18 },
    { key: "sched", width: 16 },
    { key: "att", width: 14 },
    { key: "punc", width: 12 },
    { key: "late", width: 12 },
    { key: "lateMin", width: 14 },
    { key: "early", width: 16 },
    { key: "earlyMin", width: 16 },
    { key: "abs", width: 12 },
    { key: "just", width: 14 },
    { key: "leave", width: 12 },
    { key: "incomp", width: 12 },
    { key: "hours", width: 16 },
  ];

  // -------------------------------------------------------------
  // HOJA 2: DETALLE DIARIO
  // -------------------------------------------------------------
  const detailSheet = workbook.addWorksheet("Detalle Diario", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  detailSheet.mergeCells("A1:L1");
  const title2 = detailSheet.getCell("A1");
  title2.value = `SENSES | DETALLE DIARIO DE ASISTENCIA - ${report.month}`;
  title2.font = { name: "Calibri", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  title2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  title2.alignment = { vertical: "middle", horizontal: "center" };
  detailSheet.getRow(1).height = 28;

  detailSheet.mergeCells("A2:L2");
  const subTitle2 = detailSheet.getCell("A2");
  subTitle2.value = `Registros evaluados del mes de ${report.month}`;
  subTitle2.font = { name: "Calibri", size: 10, italic: true };
  subTitle2.alignment = { vertical: "middle", horizontal: "center" };
  detailSheet.getRow(2).height = 18;

  const headers2 = [
    "Fecha",
    "DNI",
    "Colaborador",
    "Horario Esperado",
    "1ra Entrada",
    "Última Salida",
    "Min. Trabajados",
    "Tardanza (min)",
    "Salida Ant. (min)",
    "Estado",
    "¿Justificado?",
    "Motivo Justificación",
  ];

  const headerRow2 = detailSheet.getRow(4);
  headerRow2.values = headers2;
  headerRow2.height = 26;
  headerRow2.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    cell.font = { name: "Calibri", bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  const formatTimeOnly = (d: Date | null): string => {
    if (!d) return "-";
    const limaDate = new Date(new Date(d).getTime() - 5 * 60 * 60 * 1000);
    const hh = String(limaDate.getUTCHours()).padStart(2, "0");
    const mm = String(limaDate.getUTCMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  };

  let rowNum2 = 5;
  for (const day of report.days) {
    const row = detailSheet.getRow(rowNum2);
    const schedStr =
      day.expectedStart && day.expectedEnd
        ? `${day.expectedStart} - ${day.expectedEnd}`
        : "Sin horario";

    row.values = [
      day.date,
      day.dni,
      day.fullName,
      schedStr,
      formatTimeOnly(day.firstIn),
      formatTimeOnly(day.lastOut),
      day.workedMinutes,
      day.lateMinutes,
      day.earlyLeaveMinutes,
      day.status,
      day.isJustified ? "Sí" : "No",
      day.justification || "-",
    ];

    if (rowNum2 % 2 === 0) {
      row.eachCell((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      });
    }

    row.eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      cell.alignment = { vertical: "middle" };
    });

    rowNum2++;
  }

  detailSheet.columns = [
    { key: "date", width: 13 },
    { key: "dni", width: 12 },
    { key: "name", width: 28 },
    { key: "sched", width: 18 },
    { key: "firstIn", width: 14 },
    { key: "lastOut", width: 14 },
    { key: "worked", width: 16 },
    { key: "late", width: 16 },
    { key: "early", width: 16 },
    { key: "status", width: 18 },
    { key: "just", width: 14 },
    { key: "reason", width: 28 },
  ];

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

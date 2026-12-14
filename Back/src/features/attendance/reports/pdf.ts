import PDFDocument from "pdfkit";
import { AttendanceMonthlyReport } from "./types";

export function renderAttendanceReportPdf(report: AttendanceMonthlyReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 36,
      bufferPages: true,
      info: {
        Title: `SENSES - Reporte de Asistencia ${report.month}`,
        Author: "SENSES - Recursos Humanos",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      const pageWidth = doc.page.width;
      const contentWidth = pageWidth - 72;
      const bottom = doc.page.height - 45;
      let y = 36;

      const pageHeader = () => {
        doc.font("Helvetica-Bold").fontSize(14).fillColor("#155E63").text("SENSES | Control de Asistencia del Personal", 36, 30);
        doc
          .font("Helvetica")
          .fontSize(9)
          .fillColor("#475569")
          .text(`Reporte Mensual: ${report.month} | Total Colaboradores: ${report.totals.totalEmployees} | Generado: ${new Date(report.generatedAt).toLocaleDateString("es-PE")}`, 36, 48);
        y = 68;
      };

      const newPage = () => {
        doc.addPage();
        pageHeader();
      };

      pageHeader();

      // Mini tarjeta de métricas globales
      doc.rect(36, y, contentWidth, 36).fill("#F1F5F9");
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#1E293B");
      const statY = y + 8;
      const statWidth = contentWidth / 6;
      doc.text(`DÍAS PROG: ${report.totals.totalScheduledDays}`, 42, statY);
      doc.text(`ASISTENCIAS: ${report.totals.totalAttendedDays}`, 42 + statWidth, statY);
      doc.text(`TARDANZAS: ${report.totals.totalLateDays}`, 42 + statWidth * 2, statY);
      doc.text(`AUSENCIAS: ${report.totals.totalAbsentDays}`, 42 + statWidth * 3, statY);
      doc.text(`JUSTIFICADAS: ${report.totals.totalJustifiedDays}`, 42 + statWidth * 4, statY);
      doc.text(`TOTAL HORAS: ${report.totals.totalWorkedHours} h`, 42 + statWidth * 5, statY);

      y += 48;

      // Tabla de Resumen por Persona
      doc.font("Helvetica-Bold").fontSize(11).fillColor("#155E63").text("Resumen por Colaborador", 36, y);
      y += 18;

      const headers = [
        "DNI",
        "Colaborador",
        "Prog",
        "Asist",
        "Punt",
        "Tard",
        "Min.Tard",
        "Sal.Ant",
        "Aus",
        "Just",
        "Perm",
        "Horas",
      ];
      const colWidths = [
        contentWidth * 0.10, // DNI
        contentWidth * 0.28, // Nombre
        contentWidth * 0.06, // Prog
        contentWidth * 0.06, // Asist
        contentWidth * 0.06, // Punt
        contentWidth * 0.06, // Tard
        contentWidth * 0.08, // Min.Tard
        contentWidth * 0.06, // Sal.Ant
        contentWidth * 0.06, // Aus
        contentWidth * 0.06, // Just
        contentWidth * 0.06, // Perm
        contentWidth * 0.06, // Horas
      ];

      const drawRow = (cells: string[], isHeader = false, isAlternate = false) => {
        doc.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(8);
        const rowHeight = 18;
        if (y + rowHeight > bottom) {
          newPage();
          drawRow(headers, true);
        }

        doc.rect(36, y, contentWidth, rowHeight).fill(isHeader ? "#155E63" : isAlternate ? "#F8FAFC" : "#FFFFFF");
        let x = 36;
        cells.forEach((text, i) => {
          doc
            .fillColor(isHeader ? "#FFFFFF" : "#1E293B")
            .text(text, x + 4, y + 4, { width: colWidths[i] - 8, lineBreak: false });
          x += colWidths[i];
        });
        y += rowHeight;
      };

      drawRow(headers, true);

      report.people.forEach((p, idx) => {
        const workedHours = (p.workedMinutes / 60).toFixed(1);
        const cells = [
          p.dni,
          p.fullName,
          String(p.scheduledDays),
          String(p.attendedDays),
          String(p.punctualDays),
          String(p.lateDays),
          `${p.totalLateMinutes} m`,
          String(p.earlyLeaveDays),
          String(p.absentDays),
          String(p.justifiedDays),
          String(p.leaveDays),
          `${workedHours} h`,
        ];
        drawRow(cells, false, idx % 2 === 0);
      });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

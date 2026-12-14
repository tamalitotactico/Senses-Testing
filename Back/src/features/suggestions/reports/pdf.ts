import PDFDocument from "pdfkit";
import type { SuggestionReport } from "./types";
import { cellText, reportHeader, reportTables } from "./presentation";

export function renderSuggestionReportPdf(report: SuggestionReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 42, bufferPages: true,
      info: { Title: "SENSES - Reporte del buzón", Author: "SENSES - Recursos Humanos" } });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      const width = doc.page.width - 84;
      const bottom = doc.page.height - 57;
      let y = 42;
      const pageHeader = () => {
        doc.font("Helvetica-Bold").fontSize(15).fillColor("#155E63").text("SENSES | Buzón del personal", 42, 40);
        doc.font("Helvetica").fontSize(9).fillColor("#475569").text("Reporte de Recursos Humanos - datos agregados", 42, 61);
        y = 85;
      };
      const newPage = () => { doc.addPage(); pageHeader(); };
      const paragraph = (text: string, size = 9) => {
        doc.font("Helvetica").fontSize(size);
        const height = doc.heightOfString(text, { width });
        if (y + height + 8 > bottom) newPage();
        doc.fillColor("#334155").text(text, 42, y, { width });
        y += height + 8;
      };
      pageHeader();
      for (const line of reportHeader(report)) paragraph(line);
      for (const table of reportTables(report)) {
        if (y + 80 > bottom) newPage();
        doc.font("Helvetica-Bold").fontSize(11).fillColor("#155E63").text(table.title, 42, y);
        y += 23;
        const widths = table.headers.length === 2 ? [width * 0.77, width * 0.23]
          : [width * 0.43, ...Array(table.headers.length - 1).fill(width * 0.57 / (table.headers.length - 1))];
        const drawRow = (cells: string[], header = false, alternate = false) => {
          doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(8);
          const height = Math.max(...cells.map((text, index) => doc.heightOfString(text, { width: widths[index] - 12 })), 10) + 12;
          doc.rect(42, y, width, height).fill(header ? "#155E63" : alternate ? "#F1F5F9" : "#FFFFFF");
          let x = 42;
          cells.forEach((text, index) => {
            doc.fillColor(header ? "#FFFFFF" : "#1E293B").text(text, x + 6, y + 6, { width: widths[index] - 12 });
            x += widths[index];
          });
          y += height;
        };
        drawRow(table.headers, true);
        table.rows.forEach((row, index) => {
          const cells = row.map(cellText);
          doc.font("Helvetica").fontSize(8);
          const height = Math.max(...cells.map((text, column) => doc.heightOfString(text, { width: widths[column] - 12 })), 10) + 12;
          if (y + height > bottom) { newPage(); drawRow(table.headers, true); }
          drawRow(cells, false, index % 2 === 0);
        });
        if (!table.rows.length) paragraph("Sin registros");
        y += 18;
      }
      if (y + 70 > bottom) newPage();
      doc.font("Helvetica-Bold").fontSize(11).fillColor("#155E63").text("Metodología y denominadores", 42, y);
      y += 24;
      for (const note of report.methodology.notes) paragraph(note);
      paragraph("Porcentajes generales: recibidos. Prioridades por estado: total alta/crítica. Recurrencia por área: total recurrentes. Pendientes por área: total pendientes. Resultados de acciones: implementadas evaluadas.");
      paragraph(`Límites: ${report.methodology.limits.cases} casos, ${report.methodology.limits.actions} acciones y ${report.methodology.limits.months} meses.`);
      const range = doc.bufferedPageRange();
      for (let index = range.start; index < range.start + range.count; index++) {
        doc.switchToPage(index);
        // Footers live outside the body margin; prevent PDFKit creating a new page.
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        doc.font("Helvetica").fontSize(8).fillColor("#64748B")
          .text(`Uso interno HR | Página ${index + 1} de ${range.count}`, 42, doc.page.height - 35,
            { width, align: "right", lineBreak: false });
        doc.page.margins.bottom = bottomMargin;
      }
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}

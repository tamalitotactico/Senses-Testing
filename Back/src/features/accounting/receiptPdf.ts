import PDFDocument from "pdfkit";
import type {
  AccountingIncomeAllocationStatus,
  AccountingIncomeStatus,
  AccountingPaymentMethod,
  AppointmentType,
  Prisma,
} from "@prisma/client";

const CLINIC_NAME = "Senses Psicólogos S.A.C.";
const CLINIC_RUC = "20609694671";
const INTERNAL_RECEIPT_NOTICE =
  "COMPROBANTE INTERNO - SIN VALIDEZ ANTE SUNAT";

type ReceiptPdfIncome = {
  receiptCode: string;
  paidAt: Date;
  clientName: string;
  clientDocument: string;
  clientPhone: string;
  patientNameSnapshot: string;
  patientDocumentSnapshot: string;
  clinicalHistoryNumberSnapshot: number | null;
  paymentMethod: AccountingPaymentMethod;
  subtotal: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  effectiveAmount: Prisma.Decimal;
  status: AccountingIncomeStatus;
  allocations: Array<{
    amount: Prisma.Decimal;
    refundedAmount: Prisma.Decimal;
    status: AccountingIncomeAllocationStatus;
    serviceNameSnapshot: string;
    psychologistNameSnapshot: string;
    appointmentTypeSnapshot: AppointmentType;
    appointment: {
      startDate: Date;
      office: {
        name: string;
        location: { name: string; address: string };
      };
    };
  }>;
};

const paymentMethodLabels: Record<AccountingPaymentMethod, string> = {
  YAPE: "Yape",
  PLIN: "Plin",
  CASH: "Efectivo",
  BANK_TRANSFER: "Transferencia bancaria",
  CARD: "Tarjeta",
};

const appointmentTypeLabels: Record<AppointmentType, string> = {
  PARTICULAR: "Particular",
  SOCIAL: "Social",
  AGREEMENT: "Convenio",
};

const statusLabels: Record<AccountingIncomeStatus, string> = {
  ISSUED: "Emitido",
  CANCELLATION_REQUESTED: "Anulación solicitada",
  CORRECTION_REQUESTED: "Corrección solicitada",
  PARTIALLY_REFUNDED: "Devuelto parcialmente",
  CANCELED: "Anulado",
  CORRECTED: "Corregido",
  REFUNDED: "Devuelto",
};

const formatDateTime = (date: Date) =>
  new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);

const money = (value: Prisma.Decimal) => `S/ ${value.toFixed(2)}`;

const writeLabelValue = (
  doc: PDFKit.PDFDocument,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number
) => {
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#252525").text(label, x, y, {
    width,
    continued: true,
  });
  doc.font("Helvetica").text(value, { width });
};

const drawAllocationHeader = (doc: PDFKit.PDFDocument) => {
  const y = doc.y;
  const columns = [
    { label: "Fecha", x: 50, width: 75 },
    { label: "Servicio", x: 125, width: 135 },
    { label: "Psicólogo", x: 260, width: 120 },
    { label: "Atención", x: 380, width: 80 },
    { label: "Importe", x: 460, width: 85 },
  ];

  doc.rect(50, y, 495, 22).fill("#284B63");
  columns.forEach(({ label, x, width }) => {
    doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .fillColor("#FFFFFF")
      .text(label, x + 4, y + 7, { width: width - 8 });
  });
  doc.y = y + 22;
};

const drawAllocationRow = (
  doc: PDFKit.PDFDocument,
  allocation: ReceiptPdfIncome["allocations"][number],
  index: number
) => {
  if (doc.y > doc.page.height - 165) {
    doc.addPage();
    drawAllocationHeader(doc);
  }

  const y = doc.y;
  const rowHeight = 36;
  if (index % 2 === 1) {
    doc.rect(50, y, 495, rowHeight).fill("#F3F6F8");
  }

  const amount = allocation.amount.minus(allocation.refundedAmount);
  const cells = [
    {
      value: formatDateTime(allocation.appointment.startDate),
      x: 50,
      width: 75,
    },
    { value: allocation.serviceNameSnapshot, x: 125, width: 135 },
    { value: allocation.psychologistNameSnapshot, x: 260, width: 120 },
    {
      value: appointmentTypeLabels[allocation.appointmentTypeSnapshot],
      x: 380,
      width: 80,
    },
    { value: money(amount), x: 460, width: 85 },
  ];

  cells.forEach(({ value, x, width }) => {
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor("#252525")
      .text(value, x + 4, y + 7, {
        width: width - 8,
        height: rowHeight - 10,
        ellipsis: true,
      });
  });
  doc.y = y + rowHeight;
};

export const buildIncomeReceiptPdf = (income: ReceiptPdfIncome) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({
      size: "A4",
      margin: 50,
      info: {
        Title: `Comprobante interno ${income.receiptCode}`,
        Author: CLINIC_NAME,
        Subject: INTERNAL_RECEIPT_NOTICE,
      },
    });

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc
      .font("Helvetica-Bold")
      .fontSize(18)
      .fillColor("#1D3442")
      .text(CLINIC_NAME, 50, 48, { width: 300 });
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#404040")
      .text(`RUC: ${CLINIC_RUC}`, 50, 74)
      .text("Centro de atención psicológica", 50, 88);

    doc
      .roundedRect(365, 48, 180, 68, 4)
      .lineWidth(1)
      .strokeColor("#284B63")
      .stroke();
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#284B63")
      .text("COMPROBANTE INTERNO", 375, 60, {
        width: 160,
        align: "center",
      });
    doc
      .fontSize(14)
      .fillColor("#1D3442")
      .text(income.receiptCode, 375, 82, { width: 160, align: "center" });

    doc
      .rect(50, 130, 495, 28)
      .fill("#FDECEC")
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#9B1C1C")
      .text(INTERNAL_RECEIPT_NOTICE, 60, 139, {
        width: 475,
        align: "center",
      });

    writeLabelValue(doc, "Fecha de pago: ", formatDateTime(income.paidAt), 50, 176, 245);
    writeLabelValue(doc, "Estado: ", statusLabels[income.status], 300, 176, 245);
    writeLabelValue(
      doc,
      "Método de pago: ",
      paymentMethodLabels[income.paymentMethod],
      50,
      194,
      245
    );

    doc.moveTo(50, 220).lineTo(545, 220).strokeColor("#D5DCE0").stroke();
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#1D3442")
      .text("Datos del cliente", 50, 234);
    writeLabelValue(doc, "Nombre: ", income.clientName, 50, 254, 495);
    writeLabelValue(doc, "DNI/Documento: ", income.clientDocument, 50, 272, 245);
    writeLabelValue(doc, "Celular: ", income.clientPhone, 300, 272, 245);

    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#1D3442")
      .text("Datos del paciente", 50, 304);
    writeLabelValue(doc, "Nombre: ", income.patientNameSnapshot, 50, 324, 495);
    writeLabelValue(
      doc,
      "DNI: ",
      income.patientDocumentSnapshot,
      50,
      342,
      245
    );
    writeLabelValue(
      doc,
      "HCL: ",
      income.clinicalHistoryNumberSnapshot?.toString() ?? "Sin HCL",
      300,
      342,
      245
    );

    const locations = Array.from(
      new Set(
        income.allocations.map(
          ({ appointment }) =>
            `${appointment.office.location.name} - ${appointment.office.location.address}`
        )
      )
    ).join("; ");
    writeLabelValue(doc, "Sede(s): ", locations, 50, 370, 495);

    doc.y = 404;
    drawAllocationHeader(doc);
    income.allocations.forEach((allocation, index) =>
      drawAllocationRow(doc, allocation, index)
    );

    if (doc.y > doc.page.height - 205) {
      doc.addPage();
    }

    const totalsY = doc.y + 18;
    const totals = [
      ["Subtotal", money(income.subtotal)],
      [`IGV (${income.taxRate.toFixed(0)}%)`, money(income.taxAmount)],
      ["Total pagado", money(income.totalAmount)],
      ["Importe vigente", money(income.effectiveAmount)],
    ];

    totals.forEach(([label, value], index) => {
      const y = totalsY + index * 20;
      doc
        .font(index >= 2 ? "Helvetica-Bold" : "Helvetica")
        .fontSize(index >= 2 ? 10 : 9)
        .fillColor("#252525")
        .text(label, 345, y, { width: 100, align: "right" })
        .text(value, 455, y, { width: 90, align: "right" });
    });

    const noticeY = totalsY + 102;
    doc
      .moveTo(50, noticeY)
      .lineTo(545, noticeY)
      .strokeColor("#D5DCE0")
      .stroke();
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor("#555555")
      .text(
        "Este documento registra un pago interno de la clínica. No constituye comprobante de pago electrónico ni tiene validez tributaria ante SUNAT.",
        50,
        noticeY + 12,
        { width: 495, align: "center" }
      );

    doc.end();
  });

import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import http from "http";
import path from "path";
import { initSocket } from "./src/lib/socket";

import "dotenv/config";

// Error handling middleware
import { errorHandler } from "./src/common/middlewares/errorHandler";

// Routes
import { ItemRouter } from "./src/features/items";
import { UserRouter } from "./src/features/users";
import { AuthRouter } from "./src/auth";
import { RolesRouter } from "./src/features/roles";
import { LocationRouter } from "./src/features/locations";
import { RegionRouter } from "./src/features/regions";
import { ProvinceRouter } from "./src/features/provinces";
import { DistrictRouter } from "./src/features/districts";
import { PatientRouter } from "./src/features/patients";
import { ClinicalHistoryRouter } from "./src/features/clinicalHistories";
import { OfficeRouter } from "./src/features/offices";
import { AppointmentRouter } from "./src/features/appointment";
import { EmployeeLeaveRouter } from "./src/features/employeeLeaves";
import { ItemInstanceRouter } from "./src/features/itemInstances";
import { WorkScheduleRouter } from "./src/features/workSchedules";
import { DocumentRouter } from "./src/features/documents";
import { TestRouter } from "./src/features/tests";
import { EvaluationRouter } from "./src/features/evaluations";
import { PatientTestRouter } from "./src/features/patientTests";
import { DashboardRouter } from "./src/features/dashboard";
import { startEmployeeLeaveReactivationScheduler } from "./src/lib/employeeLeaveScheduler";
import { StorageRouter } from "./src/cloudStorage";
import { setupSwagger } from "./src/swagger";
import { FormTemplateRouter } from "./src/features/formTemplates";
import { FormSubmissionRouter } from "./src/features/formSubmissions";
import { PatientIntakeCatalogRouter } from "./src/features/patientIntakeCatalog";
import { ReminderRouter } from "./src/features/reminders";
import { NotificationRouter } from "./src/features/notifications";
import { SuggestionRouter } from "./src/features/suggestions";
import { AccountingExpenseRouter } from "./src/features/accountingExpenses";
import { CommissionRouter } from "./src/features/commissions";
import { AccountingAuditRouter } from "./src/features/accountingAudit";
import { AccountingRouter } from "./src/features/accounting";
import { InventoryRouter } from "./src/features/inventory";
import { AttendanceRouter } from "./src/features/attendance";
import { startAttendanceDayCloseScheduler } from "./src/features/attendance/scheduler";
import { restoreReminderScheduler } from "./src/lib/reminderScheduler";
import { startNotificationCleanupScheduler } from "./src/lib/notificationScheduler";
import prisma from "./src/lib/prisma";
import { env } from "./src/common/config";
import { startAppointmentReminderScheduler } from "./src/features/appointmentReminders/scheduler";
import { createConfirmationRouter } from "./src/features/appointmentConfirmations/router";
import { AppointmentConfirmationService } from "./src/features/appointmentConfirmations/service";
import { confirmationConfig } from "./src/features/appointmentConfirmations/config";
import { optionalMetaWhatsAppConfig, usesMetaWhatsApp } from "./src/features/whatsapp/config";
import { createMetaWhatsAppWebhook } from "./src/features/whatsapp/webhook";

const app = express();
if (env.TRUST_PROXY_HOPS > 0) {
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
}
// Signature verification requires the exact bytes, before the global JSON parser.
app.use("/webhooks/whatsapp", createMetaWhatsAppWebhook(prisma, usesMetaWhatsApp() ? optionalMetaWhatsAppConfig() : null));

// Isolated public capability route, before parsers/verbose error handlers. JWT
// middleware on authenticated API routes is unchanged. The sub-app parses its small yes/no form locally.
app.use("/c", createConfirmationRouter(new AppointmentConfirmationService(prisma), confirmationConfig()));

// Same list as the Google login origin check (requireGoogleOrigin).
const corsOptions = {
  origin: env.corsOrigins,
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
};

app.use(cors(corsOptions));

// The suggestion box owns its parser and error handling to protect anonymous
// submissions from payload logging by the global error handler.
app.use("/api/v1/suggestions", SuggestionRouter);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

setupSwagger(app);

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "unavailable" });
  }
});
app.use("/auth", AuthRouter);

app.use("/api/v1", UserRouter);

app.use("/api/v1", ItemRouter);

app.use("/api/v1", RolesRouter);

app.use("/api/v1", LocationRouter);

app.use("/api/v1", ItemInstanceRouter);

app.use("/api/v1", RegionRouter);
app.use("/api/v1", ProvinceRouter);
app.use("/api/v1", DistrictRouter);
app.use("/api/v1", PatientRouter);
app.use("/api/v1", ClinicalHistoryRouter);
app.use("/api/v1", OfficeRouter);
app.use("/api/v1", AppointmentRouter);
app.use("/api/v1", EmployeeLeaveRouter);
app.use("/api/v1", WorkScheduleRouter);
app.use("/api/v1", DocumentRouter);
app.use("/api/v1", TestRouter);
app.use("/api/v1", EvaluationRouter);
app.use("/api/v1", PatientTestRouter);
app.use("/api/v1", DashboardRouter);
app.use("/api/v1", StorageRouter);
app.use("/api/v1", FormTemplateRouter);
app.use("/api/v1", FormSubmissionRouter);
app.use("/api/v1", PatientIntakeCatalogRouter);
app.use("/api/v1", ReminderRouter);
app.use("/api/v1", NotificationRouter);
app.use("/api/v1/accounting-expenses", AccountingExpenseRouter);
app.use("/api/v1", AccountingRouter);
app.use("/api/v1/accounting/commissions", CommissionRouter);
app.use("/api/v1", AccountingAuditRouter);
app.use("/api/v1/inventory", InventoryRouter);
app.use("/api/v1/attendance", AttendanceRouter);

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

const httpServer = http.createServer(app);
initSocket(httpServer);

httpServer.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  startEmployeeLeaveReactivationScheduler();
  restoreReminderScheduler();
  startNotificationCleanupScheduler();
  startAppointmentReminderScheduler();
  startAttendanceDayCloseScheduler();
});

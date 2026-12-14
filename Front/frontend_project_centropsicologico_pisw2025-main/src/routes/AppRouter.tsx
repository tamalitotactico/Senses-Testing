import { Routes, Route, Navigate } from "react-router";
import { AuthLayout } from "@/app/layouts/AuthLayout";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { ModulesLayout } from "@/app/layouts/ModulesLayout";
import { SystemUsersList } from "@/features/systemUsers/pages/SystemUsersList";
import { SystemUserInformation } from "@/features/systemUsers/pages/SystemUserInformation";
import { SelectRolePage } from "@/features/auth/pages/SelectRolePage";
import { useAuth } from "@/store/auth/auth.store";
import { useBootstrapAuth } from "@/features/auth/hooks/";
import { useSpinner } from "@/shared/hooks/useSpinner";
import { LocationsList } from "@/features/locations/pages/LocationsList";
// import { LocationForm } from "@/features/locations/components/LocationForm";
import { LocationInformation } from "@/features/locations/pages/LocationInformation";
import { CreateLocation } from "@/features/locations/pages/CreateLocation";
import { ClinicalHistoriesList } from "@/features/clinical-histories/pages/ClinicalHistoriesList";
import { ProtectedRoute } from "@/shared/components/ProtectedRoute";
import { AccessDenied } from "@/shared/components/AccessDenied";
import { NotFound } from "@/shared/components/NotFound";
import { ClinicalHistoryInformation } from "@/features/clinical-histories/pages/ClinicalHistoryInformation";
import { PatientInformation } from "@/features/patients/pages/PatientInformation";
import { CreatePatient } from "@/features/patients/pages/CreatePatient";
import { PatientsList } from "@/features/patients/pages/PatientsList";
import { MyPatientsList } from "@/features/my-patients/pages/MyPatientsList";
import { Dashboard } from "@/features/dashboard/pages/Dashboard";
import { SchedulesList } from "@/features/schedules/pages/SchedulesList";
import { PsychologistSchedule } from "@/features/schedules/pages/PsychologistSchedule";
import { OfficeSchedule } from "@/features/schedules/pages/OfficeSchedule";
import { InventoryPage } from "@/features/inventory/pages/InventoryPage";
import { AssetForm } from "@/features/inventory/pages/AssetForm";
import { ItemInformation } from "@/features/inventory/pages/ItemInformation";
import { AppointmentsList } from "@/features/appointments/pages/AppointmentsList";
import { CreateAppointment } from "@/features/appointments/pages/CreateAppointment";
import { ViewAppointment } from "@/features/appointments/pages/ViewAppointment";
import { OfficesList } from "@/features/offices/pages/OfficesList";
import { OfficeInformation } from "@/features/offices/pages/OfficeInformation";
import { CreateOffice } from "@/features/offices/pages/CreateOffice";
import { EvaluationsList } from "@/features/evaluations/pages/EvaluationsList";
import { ViewEvaluation } from "@/features/evaluations/pages/ViewEvaluation";
import { CreateEvaluation } from "@/features/evaluations/pages/CreateEvaluation";
import { EditEvaluation } from "@/features/evaluations/pages/EditEvaluation";
import { EditAppointment } from "@/features/appointments/pages/EditAppointment";
import { EmployeeLeavesList } from "@/features/employeeLeaves/pages/EmployeeLeavesList";
import { CreateEmployeeLeave } from "@/features/employeeLeaves/pages/CreateEmployeeLeave";
import { ViewEmployeeLeave } from "@/features/employeeLeaves/pages/ViewEmployeeLeave";
import { EditEmployeeLeave } from "@/features/employeeLeaves/pages/EditEmployeeLeave";
import { AnnouncementManagementPage } from "@/features/announcements/pages/AnnouncementManagementPage";

import { ActivateAccount } from "@/features/auth/pages/ActivateAccount";
import { RequestPasswordReset } from "@/features/auth/pages/RequestPasswordReset";
import { ResetPassword } from "@/features/auth/pages/ResetPassword";

import { MySchedule } from "@/features/schedules/pages/MySchedule";
import { MyAppointmentsList } from "@/features/my-appointments/pages/MyAppointmentsList";
import { MyAppointmentInformation } from "@/features/my-appointments/pages/MyAppointmentInformation";
import { MyExpensesPage } from "@/features/accounting/pages/MyExpensesPage";
import { AdminExpensesPage } from "@/features/accounting/pages/AdminExpensesPage";
import { IngresosList, CreateIngreso, IncomeReportByPsychologist } from "@/features/ingresos";
import { FinancialDashboard } from "@/features/financial-dashboard/pages/FinancialDashboard";
import { ReportsPage } from "@/features/reports/pages/ReportsPage";
import { CommissionsPage } from "@/features/commissions";
import { AuditPage } from "@/features/audit/pages/AuditPage";
import { AppointmentNotificationsPage } from "@/features/appointment-notifications/pages/AppointmentNotificationsPage";
import { AppointmentConfirmationPage } from "@/features/appointment-notifications/pages/AppointmentConfirmationPage";
import { SuggestionsPage, SuggestionsInboxPage, SuggestionDetailPage, SuggestionReportPage, PublicSuggestionPage } from "@/features/suggestions/pages/SuggestionsPage";
import { AttendanceStationPage } from "@/features/attendance/pages/AttendanceStationPage";
import { AttendanceManagementPage } from "@/features/attendance/pages/AttendanceManagementPage";
import { MyAttendancePage } from "@/features/attendance/pages/MyAttendancePage";

// import { CreateLocation } from "@/features/locations/pages/CreateLocation";

export const AppRouter = () => {
  const accessToken = useAuth((state) => state.accessToken);
  const roleNameSelected = useAuth((state) => state.roleSelected);
  const isAuthBootstrapped = useAuth((state) => state.isAuthBootstrapped);
  const { Spinner } = useSpinner({ initialLoading: true });
  useBootstrapAuth();
  if (window.location.pathname.replace(/\/+$/, "") === "/buzon") {
    return <PublicSuggestionPage />;
  }
  if (!isAuthBootstrapped) {
    return <Spinner />;
  }

  return (
    <Routes>
      <Route path="/auth">
        <Route
          index
          element={
            accessToken && !roleNameSelected ? (
              <Navigate to="/auth/select" replace />
            ) : accessToken && roleNameSelected ? (
              <Navigate to="/" replace />
            ) : (
              <LoginPage />
            )
          }
        />
        <Route element={<AuthLayout />}>
          <Route path="select" element={<SelectRolePage />} />
          <Route path="activate-account" element={<ActivateAccount />} />
          <Route
            path="request-password-reset"
            element={<RequestPasswordReset />}
          />
          <Route path="reset-password" element={<ResetPassword />} />
        </Route>
      </Route>

      <Route path="/access-denied" element={<AccessDenied />} />
      <Route path="/confirmar-cita/:token" element={<AppointmentConfirmationPage />} />

      {accessToken ? (
        !roleNameSelected ? (
          <Route path="*" element={<Navigate to="/auth/select" replace />} />
        ) : (
          <Route path="/" element={<ModulesLayout />}>
            {" "}
            //sidebar
            <>
              {/* Redirección por defecto según el rol */}
              <Route
                index
                element={
                  roleNameSelected === "ADMIN" ? (
                    <Navigate to="/dashboard" replace />
                  ) : roleNameSelected === "ADMISSION" ? (
                    <Navigate to="/patients" replace />
                  ) : roleNameSelected === "CASHIER" ? (
                    <Navigate to="/ingresos" replace />
                  ) : roleNameSelected === "HR" ? (
                    <Navigate to="/system-users" replace />
                  ) :                   roleNameSelected === "PSYCHOLOGIST" ||
                    roleNameSelected === "INTERNAL" ? (
                    <Navigate to="/my-patients" replace />
                  ) : roleNameSelected === "AUDITOR" ? (
                    <Navigate to="/ingresos" replace />
                  ) : (
                    <Navigate to="/not-found" replace />
                  )
                }
              />

              <Route element={<ProtectedRoute allowedRoles={["ADMISSION", "HR", "ADMIN"]} />}>
                <Route path="attendance/station" element={<AttendanceStationPage />} />
              </Route>
              <Route element={<ProtectedRoute allowedRoles={["HR", "ADMIN"]} />}>
                <Route path="attendance" element={<AttendanceManagementPage />} />
              </Route>
              <Route element={<ProtectedRoute allowedRoles={["PSYCHOLOGIST", "INTERNAL", "ADMISSION", "CASHIER", "HR"]} />}>
                <Route path="attendance/me" element={<MyAttendancePage />} />
              </Route>

              {/* Rutas exclusivas de Recursos Humanos */}
              <Route element={<ProtectedRoute allowedRoles={["HR"]} />}>
                <Route path="suggestions" element={<SuggestionsInboxPage />} />
                <Route path="suggestions/:id" element={<SuggestionDetailPage />} />
                <Route path="suggestions/report" element={<SuggestionReportPage />} />
              </Route>

              {/* Rutas exclusivas de Gerencia */}
              <Route element={<ProtectedRoute allowedRoles={["ADMIN"]} />}>
                <Route path="dashboard/" element={<Dashboard />} />
                <Route path="audit-logs/" element={<AuditPage />} />

                <Route
                  path="clinical-histories/"
                  element={<ClinicalHistoriesList />}
                />
                <Route
                  path="clinical-histories/:id"
                  element={<ClinicalHistoryInformation />}
                />
                {/* <Route path="clinical-history/create" element={<CreateClinicalHistory />} /> */}

                <Route path="evaluations/" element={<EvaluationsList />} />
                <Route path="evaluations/:id" element={<ViewEvaluation />} />
                <Route
                  path="evaluations/create"
                  element={<CreateEvaluation />}
                />
                <Route
                  path="evaluations/:id/edit"
                  element={<EditEvaluation />}
                />

                <Route path="offices/" element={<OfficesList />} />
                <Route path="offices/:id" element={<OfficeInformation />} />
                <Route path="offices/create" element={<CreateOffice />} />

                <Route path="locations/" element={<LocationsList />} />
                <Route path="location/:id" element={<LocationInformation />} />
                <Route path="locations/create" element={<CreateLocation />} />

                <Route path="financial-dashboard/" element={<FinancialDashboard />} />
                <Route path="create-user" element={<SystemUserInformation />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={["PSYCHOLOGIST", "INTERNAL", "ADMISSION", "CASHIER"]} />}>
                <Route path="suggestions/new" element={<SuggestionsPage />} />
              </Route>

              {/* Rutas para admisión y gerencia */}
              <Route element={<ProtectedRoute allowedRoles={["ADMISSION", "ADMIN"]} />}>
                <Route path="patients/" element={<PatientsList />} />
                <Route path="patient/:id" element={<PatientInformation />} />
              </Route>

              {/* Operaciones de admisión */}
              <Route element={<ProtectedRoute allowedRoles={["ADMISSION"]} />}>
                <Route path="patients/create" element={<CreatePatient />} />
                <Route path="appointments/" element={<AppointmentsList />} />
                <Route path="appointment/:id" element={<ViewAppointment />} />
                <Route
                  path="appointment/:id/edit"
                  element={<EditAppointment />}
                />
                <Route
                  path="create-appointment"
                  element={<CreateAppointment />}
                />
              </Route>

              {/* Rutas compartidas por Gerencia y Recursos Humanos */}
              <Route element={<ProtectedRoute allowedRoles={["ADMIN", "HR"]} />}>
                <Route path="commissions/" element={<CommissionsPage />} />
                <Route path="announcements/" element={<AnnouncementManagementPage />} />
                <Route path="system-users/" element={<SystemUsersList />} />
                <Route path="user-information/:id" element={<SystemUserInformation />} />
              </Route>

              {/* Gestión de licencias habilitada para Gerencia y Recursos Humanos */}
              <Route element={<ProtectedRoute allowedRoles={["ADMIN", "HR"]} />}>
                <Route path="employee-leaves/" element={<EmployeeLeavesList />} />
                <Route path="employee-leave/:id" element={<ViewEmployeeLeave />} />
                <Route path="employee-leave/:id/edit" element={<EditEmployeeLeave />} />
                <Route path="create-employee-leave" element={<CreateEmployeeLeave />} />
              </Route>

              {/* Rutas para admision y admin */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={["ADMIN", "ADMISSION"]} />
                }
              >
                <Route path="appointment-notifications" element={<AppointmentNotificationsPage />} />
                <Route
                  path="schedules/psychologist/:id"
                  element={<PsychologistSchedule />}
                />
                <Route path="schedules/" element={<SchedulesList />} />
                <Route
                  path="schedules/office/:id"
                  element={<OfficeSchedule />}
                />
              </Route>

              {/* Consultas de ingresos */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={["ADMIN", "CASHIER", "AUDITOR"]} />
                }
              >
                <Route path="ingresos/" element={<IngresosList />} />
                <Route path="ingresos/report-by-psychologist" element={<IncomeReportByPsychologist />} />
              </Route>

              {/* Operaciones de Caja y Registro */}
              <Route element={<ProtectedRoute allowedRoles={["CASHIER"]} />}>
                <Route path="ingresos/create" element={<CreateIngreso />} />
                <Route path="inventory/create" element={<AssetForm />} />
                <Route path="inventory/:id/edit" element={<AssetForm />} />
              </Route>

              {/* Registro de egresos para admisión y caja */}
              <Route element={<ProtectedRoute allowedRoles={["ADMISSION", "CASHIER"]} />}>
                <Route path="my-expenses/" element={<MyExpensesPage />} />
              </Route>

              {/* Consultas operativas de Gerencia y gestión de Caja */}
              <Route element={<ProtectedRoute allowedRoles={["ADMIN", "CASHIER"]} />}>
                <Route path="admin-expenses" element={<AdminExpensesPage />} />
                <Route path="inventory/" element={<InventoryPage />} />
                <Route path="inventory/:id" element={<ItemInformation />} />
                <Route path="reports/" element={<ReportsPage />} />
              </Route>

              {/* Para cualquier otro rol autenticado, mostrar NotFound */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={["PSYCHOLOGIST", "INTERNAL"]} />
                }
              >
                <Route
                  path="clinical-history/:id"
                  element={<ClinicalHistoryInformation />}
                />
                <Route path="my-patients/" element={<MyPatientsList />} />
                <Route path="my-schedule/" element={<MySchedule />} />
                <Route
                  path="my-appointments/"
                  element={<MyAppointmentsList />}
                />
                <Route
                  path="my-appointments/:id"
                  element={<MyAppointmentInformation />}
                />

                <Route path="/other-roles" element={<NotFound />} />
              </Route>

              {/* Rutas solo para auditor */}
              <Route element={<ProtectedRoute allowedRoles={["AUDITOR"]} />}>
              </Route>
            </>
          </Route>
        )
      ) : (
        <Route path="*" element={<Navigate to="/auth" replace />} />
      )}

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
};

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@tanstack/react-query";
import { FaChevronLeft, FaChevronRight, FaTrashAlt } from "react-icons/fa";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/shared/components/SearchableSelect";
import { Loading } from "@/shared/components/Loading";
import { PatientSearchSelect } from "./PatientSearchSelect";
import { usePatientSearchQuery } from "@/features/patients/hooks";
import { usePsychologistSearchByNameQuery } from "@/features/systemUsers/hooks";
import { getPsychologistSchedulingApi } from "@/features/systemUsers/api/systemUsersApi";
import { getAppointmentEventsByPsychologistApi } from "@/features/schedules/api/schedulesApi";
import { getAppointmentByIdApi } from "../api/appointmentsApi";
import { useCreateAppointment, useUpdateAppointment, useUpdateAppointmentStatus } from "../hooks/useAppointmentMutations";
import { useAlert } from "@/shared/hooks/useAlert";
import type { AppointmentEvent } from "@/shared/interfaces/apiResponses/getAllAppointmentEvents";
import type { AppointmentViewResponse } from "@/shared/interfaces/apiResponses/getAppointmentByIdResponse";
import type { AppointmentStatus, AppointmentType, User } from "@/shared/interfaces/models";
import {
  createLocalIso,
  formatHour,
  formatSlotRange,
  generateMonthWeeks,
  getDateKey,
  getLongDateLabel,
  getMonthLabel,
  getWeekdayIndex,
  getWorkScheduleForWeekday,
  isSlotInsideWorkSchedule,
  normalizeWorkSchedule,
  parseDateInput,
  shiftSlots,
  weekDayNames,
  type CalendarDay,
  type NormalizedWorkSchedule,
  type Shift,
  type TimeSlot,
} from "../utils/appointmentScheduler";

type SlotStatus = "available" | "appointment" | "canceled" | "blocked" | "selected" | "empty" | "unavailable";
type AgendaFilter = "all" | "today" | "week" | "upcoming";

interface SlotState {
  status: SlotStatus;
  label?: string;
  appointmentId?: string;
}

interface AppointmentSchedulerProps {
  psychologistId?: string;
  hidePsychologistSelector?: boolean;
  readOnly?: boolean;
}

interface SelectedSlot {
  date: Date;
  dateKey: string;
  startHour: number;
  endHour: number;
  label: string;
  officeId: string;
  officeName: string;
}

interface SchedulerAppointment {
  id: string;
  dateKey: string;
  startHour: number;
  endHour: number;
  patientName: string;
  psychologistName: string;
  officeName: string;
  reason: string;
  type: AppointmentType;
  status: AppointmentStatus;
}

interface AppointmentFormState {
  patientId: string;
  patientName: string;
  patientDni: string;
  officeId: string;
  officeName: string;
  reason: string;
  type: AppointmentType;
}

interface CalendarSlotProps {
  state: SlotState;
  ariaLabel?: string;
  canDrag?: boolean;
  onClick?: () => void;
}

interface DroppableSlotData {
  date: Date;
  dateKey: string;
  startHour: number;
  endHour: number;
  label: string;
  officeId: string;
  officeName: string;
}

interface DroppableCalendarSlotProps extends CalendarSlotProps {
  disabled: boolean;
  droppableId: string;
  slotData?: DroppableSlotData;
}

const DraggableAppointmentContent = ({ appointmentId, label }: { appointmentId: string; label?: string }) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `appointment-${appointmentId}`,
    data: { appointmentId },
  });
  const style = {
    transform: CSS.Translate.toString(transform),
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`flex h-full items-center justify-center truncate rounded-sm bg-senses-primary px-1 text-[0.65rem] text-white touch-none cursor-grab active:cursor-grabbing ${
        isDragging ? "opacity-60 shadow-md" : ""
      }`}
    >
      {label}
    </div>
  );
};

const DroppableCalendarSlot = ({
  disabled,
  droppableId,
  slotData,
  state,
  ariaLabel,
  canDrag,
  onClick,
}: DroppableCalendarSlotProps) => {
  const { isOver, setNodeRef } = useDroppable({
    id: droppableId,
    data: slotData,
    disabled,
  });

  return (
    <div
      ref={setNodeRef}
      className={`h-8 w-full ${isOver && !disabled ? "ring-2 ring-senses-secondary ring-offset-1" : ""}`}
    >
      <CalendarSlot ariaLabel={ariaLabel} canDrag={canDrag} onClick={onClick} state={state} />
    </div>
  );
};

const CalendarSlot = ({ state, ariaLabel, canDrag = true, onClick }: CalendarSlotProps) => {
  if (state.status === "appointment") {
    const content = state.appointmentId && canDrag ? (
      <DraggableAppointmentContent appointmentId={state.appointmentId} label={state.label} />
    ) : (
      <div className="flex h-full items-center justify-center truncate rounded-sm bg-senses-primary px-1 text-[0.65rem] text-white">
        {state.label}
      </div>
    );

    return (
      <div className="h-8 border border-dotted border-slate-300 p-0.5">
        {onClick ? (
          <button
            aria-label={ariaLabel}
            className="h-full w-full rounded-sm focus:outline-none focus:ring-2 focus:ring-senses-secondary"
            onClick={onClick}
            type="button"
          >
            {content}
          </button>
        ) : (
          content
        )}
      </div>
    );
  }

  if (state.status === "canceled") {
    const content = (
      <div className="flex h-full items-center justify-center truncate rounded-sm bg-senses-danger/15 px-1 text-[0.65rem] font-semibold text-senses-danger line-through">
        {state.label}
      </div>
    );

    return (
      <div className="h-8 border border-dotted border-senses-danger/30 bg-senses-danger/5 p-0.5">
        {onClick ? (
          <button
            aria-label={ariaLabel}
            className="h-full w-full rounded-sm focus:outline-none focus:ring-2 focus:ring-senses-danger/40"
            onClick={onClick}
            type="button"
          >
            {content}
          </button>
        ) : (
          content
        )}
      </div>
    );
  }

  if (state.status === "blocked") {
    return (
      <div className="flex h-8 items-center justify-center border border-slate-300 bg-slate-300 text-[0.65rem] font-medium text-slate-600">
        {state.label}
      </div>
    );
  }

  if (state.status === "selected") {
    return (
      <div className="flex h-8 items-center justify-end border-2 border-senses-secondary bg-senses-secondary/20 px-1 text-[0.65rem] font-bold text-senses-primary">
        {state.label}
      </div>
    );
  }

  if (state.status === "empty") {
    return <div className="h-8 border border-dotted border-slate-200 bg-slate-50" />;
  }

  if (state.status === "unavailable") {
    return (
      <div className="flex h-8 w-full items-center justify-center border border-slate-200 bg-slate-100 text-xs text-slate-400 opacity-60 select-none">
        —
      </div>
    );
  }

  return (
    <button
      aria-label={ariaLabel}
      className="h-8 w-full border border-senses-secondary bg-senses-secondary/20 transition hover:bg-senses-secondary/35 focus:outline-none focus:ring-2 focus:ring-senses-secondary"
      onClick={onClick}
      type="button"
    />
  );
};

function getEmptyForm(selectedSlot?: SelectedSlot): AppointmentFormState {
  return {
    patientId: "",
    patientName: "",
    patientDni: "",
    officeId: selectedSlot?.officeId ?? "",
    officeName: selectedSlot?.officeName ?? "Pendiente",
    reason: "",
    type: "PARTICULAR",
  };
}

function getEventDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

function mapEventToAppointment(event: AppointmentEvent): SchedulerAppointment {
  const start = getEventDate(event.startDate);
  const end = getEventDate(event.endDate);
  return {
    id: event.resource.id,
    dateKey: getDateKey(start),
    startHour: start.getHours(),
    endHour: end.getHours(),
    patientName: event.resource.patientName,
    psychologistName: event.resource.psychologistName,
    officeName: event.resource.officeName,
    reason: event.title,
    type: event.resource.type === "SOCIAL" ? "SOCIAL" : "PARTICULAR",
    status: event.resource.status as AppointmentStatus,
  };
}

function getAppointmentPatientName(appointment: SchedulerAppointment) {
  return appointment.patientName.trim();
}

function getScheduleForSlot(schedules: NormalizedWorkSchedule[], slot: SelectedSlot) {
  return getWorkScheduleForWeekday(schedules, getWeekdayIndex(slot.date));
}

function getWeekBounds(date: Date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - getWeekdayIndex(start));

  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);

  return { start, end };
}

function isDateBetween(date: Date, start: Date, end: Date) {
  return date >= start && date <= end;
}

function getShortDateLabel(date: Date) {
  const label = date.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export const AppointmentScheduler = ({
  psychologistId,
  hidePsychologistSelector = false,
  readOnly = false,
}: AppointmentSchedulerProps = {}) => {
  const [selectedPsychologistId, setSelectedPsychologistId] = useState(psychologistId ?? "");
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [shift, setShift] = useState<Shift>("morning");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlot | null>(null);
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string | null>(null);
  const [appointmentDetailOpen, setAppointmentDetailOpen] = useState(false);
  const [copiedAppointment, setCopiedAppointment] = useState<AppointmentViewResponse | null>(null);
  const [pasteSlot, setPasteSlot] = useState<SelectedSlot | null>(null);
  const [pasteDialogOpen, setPasteDialogOpen] = useState(false);
  const [form, setForm] = useState<AppointmentFormState>(() => getEmptyForm());
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [feedback, setFeedback] = useState("");
  const [isAppointmentsPanelOpen, setIsAppointmentsPanelOpen] = useState(true);
  const [agendaFilter, setAgendaFilter] = useState<AgendaFilter>("all");
  const [appointmentToCancel, setAppointmentToCancel] = useState<SchedulerAppointment | null>(null);
  const [expandedWeekKeys, setExpandedWeekKeys] = useState<string[]>([]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  );
  const { showAlert } = useAlert();
  const patientSearch = usePatientSearchQuery();
  const psychologistSearch = usePsychologistSearchByNameQuery(!hidePsychologistSelector);
  const createAppointmentMutation = useCreateAppointment();
  const updateAppointmentMutation = useUpdateAppointment();
  const updateAppointmentStatus = useUpdateAppointmentStatus();

  useEffect(() => {
    if (psychologistId) {
      setSelectedPsychologistId(psychologistId);
      return;
    }

    if (!hidePsychologistSelector && !selectedPsychologistId && psychologistSearch.psychologists.length > 0) {
      setSelectedPsychologistId(psychologistSearch.psychologists[0].id);
    }
  }, [hidePsychologistSelector, psychologistId, psychologistSearch.psychologists, selectedPsychologistId]);

  const { data: selectedPsychologist, isLoading: psychologistLoading } = useQuery<User>({
    queryKey: ["appointment-scheduler", "psychologist", selectedPsychologistId],
    queryFn: () => getPsychologistSchedulingApi({ id: selectedPsychologistId }),
    enabled: Boolean(selectedPsychologistId),
    staleTime: 1000 * 60 * 5,
  });

  const {
    data: appointmentEvents = [],
    isLoading: appointmentsLoading,
    refetch: refetchAppointments,
  } = useQuery<AppointmentEvent[]>({
    queryKey: ["appointment-scheduler", "appointments", selectedPsychologistId],
    queryFn: () => getAppointmentEventsByPsychologistApi(selectedPsychologistId),
    enabled: Boolean(selectedPsychologistId),
    staleTime: 1000 * 30,
  });

  const { data: selectedAppointmentDetail } = useQuery<AppointmentViewResponse>({
    queryKey: ["appointment", selectedAppointmentId],
    queryFn: () => getAppointmentByIdApi(selectedAppointmentId ?? ""),
    enabled: Boolean(selectedAppointmentId),
    staleTime: 1000 * 60,
  });

  const selectedPsychologistWithSchedule = selectedPsychologist;

  const workSchedules = useMemo(
    () => normalizeWorkSchedule(selectedPsychologistWithSchedule?.workSchedule),
    [selectedPsychologistWithSchedule?.workSchedule]
  );

  const selectedPsychologistName = selectedPsychologistWithSchedule
    ? `${selectedPsychologistWithSchedule.firstName} ${selectedPsychologistWithSchedule.lastName}`
    : "Seleccione un psicólogo";

  const appointments = useMemo(
    () => appointmentEvents.map(mapEventToAppointment),
    [appointmentEvents]
  );

  const monthWeeks = generateMonthWeeks(visibleMonth);
  const visibleAppointments = appointments
    .filter((appointment) => {
      const appointmentDate = parseDateInput(appointment.dateKey);
      return (
        appointmentDate.getFullYear() === visibleMonth.getFullYear() &&
        appointmentDate.getMonth() === visibleMonth.getMonth()
      );
    })
    .sort((first, second) => {
      const dateComparison = first.dateKey.localeCompare(second.dateKey);
      return dateComparison || first.startHour - second.startHour;
    });

  const agendaToday = new Date();
  agendaToday.setHours(0, 0, 0, 0);
  const agendaTodayKey = getDateKey(agendaToday);
  const agendaWeekBounds = getWeekBounds(agendaToday);

  const weekAppointmentsCount = visibleAppointments.filter((appointment) =>
    isDateBetween(parseDateInput(appointment.dateKey), agendaWeekBounds.start, agendaWeekBounds.end)
  ).length;

  const nextAppointment = visibleAppointments.find((appointment) => {
    const appointmentDate = parseDateInput(appointment.dateKey);
    appointmentDate.setHours(appointment.startHour, 0, 0, 0);
    return appointmentDate >= new Date();
  });

  const filteredAgendaAppointments = visibleAppointments.filter((appointment) => {
    const appointmentDate = parseDateInput(appointment.dateKey);

    if (agendaFilter === "today") return appointment.dateKey === agendaTodayKey;
    if (agendaFilter === "week") return isDateBetween(appointmentDate, agendaWeekBounds.start, agendaWeekBounds.end);
    if (agendaFilter === "upcoming") {
      appointmentDate.setHours(appointment.startHour, 0, 0, 0);
      return appointmentDate >= new Date();
    }

    return true;
  });

  const groupedAgendaAppointments = filteredAgendaAppointments.reduce<
    Array<{ dateKey: string; date: Date; appointments: SchedulerAppointment[] }>
  >((groups, appointment) => {
    const existingGroup = groups.find((group) => group.dateKey === appointment.dateKey);
    if (existingGroup) {
      existingGroup.appointments.push(appointment);
      return groups;
    }

    groups.push({
      dateKey: appointment.dateKey,
      date: parseDateInput(appointment.dateKey),
      appointments: [appointment],
    });

    return groups;
  }, []);

  const getWeekKey = (weekIndex: number) =>
    `${visibleMonth.getFullYear()}-${visibleMonth.getMonth()}-${weekIndex}`;

  const toggleExpandedWeek = (weekKey: string) => {
    setExpandedWeekKeys((currentKeys) =>
      currentKeys.includes(weekKey)
        ? currentKeys.filter((currentKey) => currentKey !== weekKey)
        : [...currentKeys, weekKey]
    );
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    if (readOnly) return;

    const appointmentId = event.active.data.current?.appointmentId;
    const targetSlot = event.over?.data.current as DroppableSlotData | undefined;

    if (!appointmentId || !targetSlot || !selectedPsychologistId) return;

    const appointment = appointments.find((item) => item.id === appointmentId);
    if (
      appointment?.dateKey === targetSlot.dateKey &&
      appointment.startHour === targetSlot.startHour &&
      appointment.endHour === targetSlot.endHour
    ) {
      return;
    }

    try {
      await updateAppointmentMutation.mutateAsync({
        id: appointmentId,
        appointmentToUpdate: {
          startDate: createLocalIso(targetSlot.dateKey, targetSlot.startHour),
          endDate: createLocalIso(targetSlot.dateKey, targetSlot.endHour),
          psychologistId: selectedPsychologistId,
          officeId: targetSlot.officeId,
        },
      });
      await refetchAppointments();
      showAlert("Cita movida correctamente", "success");
    } catch (error) {
      showAlert(error instanceof Error ? error.message : "No se pudo mover la cita", "error");
    }
  };

  const updateFormField = <Key extends keyof AppointmentFormState>(
    field: Key,
    value: AppointmentFormState[Key]
  ) => {
    setForm((currentForm) => ({ ...currentForm, [field]: value }));
  };

  const getAppointmentForSlot = (dateKey: string, startHour: number) => {
    return appointments.find(
      (appointment) => appointment.dateKey === dateKey && appointment.startHour === startHour
    );
  };

  const getSlotState = (day: CalendarDay, slot: TimeSlot): SlotState => {
    const appointment = getAppointmentForSlot(day.key, slot.startHour);
    const workSchedule = getWorkScheduleForWeekday(workSchedules, day.weekdayIndex);

    if (
      selectedSlot?.dateKey === day.key &&
      selectedSlot.startHour === slot.startHour &&
      (dialogOpen || pasteDialogOpen)
    ) {
      return { status: "selected", label: "OK" };
    }

    if (appointment) {
      return {
        status: appointment.status === "CANCELED" ? "canceled" : "appointment",
        label: getAppointmentPatientName(appointment),
        appointmentId: appointment.id,
      };
    }

    if (!isSlotInsideWorkSchedule(slot, workSchedule)) {
      return { status: "unavailable" };
    }

    return { status: "available" };
  };

  const openCreateDialog = (day: CalendarDay, slot: TimeSlot) => {
    if (readOnly) return;

    const state = getSlotState(day, slot);
    if (state.status !== "available") return;

    const workSchedule = getWorkScheduleForWeekday(workSchedules, day.weekdayIndex);
    if (!workSchedule) return;

    const nextSelectedSlot = {
      date: day.date,
      dateKey: day.key,
      startHour: slot.startHour,
      endHour: slot.endHour,
      label: slot.label,
      officeId: workSchedule.officeId,
      officeName: workSchedule.officeName,
    };

    setSelectedSlot(nextSelectedSlot);
    setFeedback("");

    if (copiedAppointment) {
      setPasteSlot(nextSelectedSlot);
      setPasteDialogOpen(true);
      return;
    }

    setSelectedPatientId("");
    setForm(getEmptyForm(nextSelectedSlot));
    setDialogOpen(true);
  };

  const handleDialogOpenChange = (open: boolean) => {
    setDialogOpen(open);
    if (!open) {
      setSelectedSlot(null);
      setSelectedPatientId("");
      setFeedback("");
    }
  };

  const handleAppointmentDetailOpenChange = (open: boolean) => {
    setAppointmentDetailOpen(open);
    if (!open) {
      setSelectedAppointmentId(null);
    }
  };

  const openAppointmentDetail = (appointment: SchedulerAppointment) => {
    setSelectedAppointmentId(appointment.id);
    setAppointmentDetailOpen(true);
  };

  const handleCopyAppointment = () => {
    if (readOnly) return;
    if (!selectedAppointmentDetail) return;
    setCopiedAppointment(selectedAppointmentDetail);
    setAppointmentDetailOpen(false);
    setSelectedAppointmentId(null);
  };

  const handleCancelCopiedAppointment = () => {
    setCopiedAppointment(null);
    setPasteDialogOpen(false);
    setPasteSlot(null);
    setSelectedSlot(null);
    setFeedback("");
  };

  const handlePasteDialogOpenChange = (open: boolean) => {
    setPasteDialogOpen(open);
    if (!open) {
      setPasteSlot(null);
      setSelectedSlot(null);
      setFeedback("");
    }
  };

  const isSelectedSlotAvailable = (slot: SelectedSlot) => {
    const workSchedule = getScheduleForSlot(workSchedules, slot);
    const timeSlot = {
      startHour: slot.startHour,
      endHour: slot.endHour,
      label: slot.label,
    };

    return (
      isSlotInsideWorkSchedule(timeSlot, workSchedule) &&
      !appointments.some(
        (appointment) => appointment.dateKey === slot.dateKey && appointment.startHour === slot.startHour
      )
    );
  };

  const createAppointment = async ({
    patientId,
    dateKey,
    startHour,
    endHour,
    officeId,
    reason,
    type,
  }: {
    patientId: string;
    dateKey: string;
    startHour: number;
    endHour: number;
    officeId: string;
    reason: string;
    type: AppointmentType;
  }) => {
    if (!selectedPsychologistId) throw new Error("Seleccione un psicólogo");
    if (!officeId) throw new Error("No se encontró consultorio para este horario.");

    return createAppointmentMutation.mutateAsync({
      patientId,
      psychologistId: selectedPsychologistId,
      officeId,
      startDate: createLocalIso(dateKey, startHour),
      endDate: createLocalIso(dateKey, endHour),
      reason,
      type,
    });
  };

  const handlePasteCopiedAppointment = async () => {
    if (!copiedAppointment || !pasteSlot) return;

    if (!isSelectedSlotAvailable(pasteSlot)) {
      setFeedback("Ese horario ya no está disponible.");
      return;
    }

    try {
      await createAppointment({
        patientId: copiedAppointment.patient.id,
        dateKey: pasteSlot.dateKey,
        startHour: pasteSlot.startHour,
        endHour: pasteSlot.endHour,
        officeId: pasteSlot.officeId,
        reason: copiedAppointment.reason,
        type: copiedAppointment.type === "SOCIAL" ? "SOCIAL" : "PARTICULAR",
      });
      await refetchAppointments();
      showAlert("Cita duplicada correctamente", "success");
      setCopiedAppointment(null);
      setPasteDialogOpen(false);
      setPasteSlot(null);
      setSelectedSlot(null);
      setFeedback("");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "No se pudo duplicar la cita.");
    }
  };

  const handlePatientSelect = (patientId: string) => {
    setSelectedPatientId(patientId);

    const patient = patientSearch.patients.find((item) => item.id === patientId);
    if (!patient) return;

    setForm((currentForm) => ({
      ...currentForm,
      patientId: patient.id,
      patientName: `${patient.firstName} ${patient.lastName}`,
      patientDni: patient.dni,
    }));
  };

  const handleCreateSingleAppointment = async () => {
    if (!selectedSlot) return;

    const slotAlreadyTaken = appointments.some(
      (appointment) =>
        appointment.dateKey === selectedSlot.dateKey && appointment.startHour === selectedSlot.startHour
    );

    if (slotAlreadyTaken) {
      setFeedback("Ese horario ya no está disponible.");
      return;
    }

    try {
      await createAppointment({
        patientId: form.patientId,
        dateKey: selectedSlot.dateKey,
        startHour: selectedSlot.startHour,
        endHour: selectedSlot.endHour,
        officeId: selectedSlot.officeId,
        reason: form.reason.trim(),
        type: form.type,
      });
      await refetchAppointments();
      showAlert("La cita ha sido creada correctamente", "success");
      setDialogOpen(false);
      setSelectedSlot(null);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "No se pudo crear la cita.");
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!selectedPsychologistId) {
      setFeedback("Selecciona un psicólogo antes de agendar.");
      return;
    }

    if (!form.patientId) {
      setFeedback("Selecciona un paciente antes de agendar.");
      return;
    }

    if (!form.reason.trim()) {
      setFeedback("Ingresa el motivo de la cita.");
      return;
    }

    void handleCreateSingleAppointment();
  };

  const handleCancelAppointment = async (appointmentId: string) => {
    if (readOnly) return;

    try {
      await updateAppointmentStatus.mutateAsync({ id: appointmentId, status: "CANCELED" });
      await refetchAppointments();
      setAppointmentToCancel(null);
      showAlert("Cita cancelada", "success");
    } catch (error) {
      showAlert(error instanceof Error ? error.message : "No se pudo cancelar la cita", "error");
    }
  };

  const isBusy = psychologistLoading || appointmentsLoading;

  return (
    <>
      <div className="flex flex-1 flex-col overflow-hidden bg-slate-50">
        <div className="relative flex flex-1 flex-col gap-3 overflow-hidden p-4 xl:flex-row">
          <main className="custom-scroll flex min-h-[560px] flex-1 flex-col overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-4 border-b border-slate-200 p-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                  {!hidePsychologistSelector && (
                    <SearchableSelect
                      id="appointment-scheduler-psychologist"
                      label="Disponibilidad del psicólogo"
                      placeholder="Buscar psicólogo..."
                      value={selectedPsychologistId}
                      onValueChange={(value) => {
                        setSelectedPsychologistId(value);
                        setCopiedAppointment(null);
                        setFeedback("");
                      }}
                      onSearch={psychologistSearch.setSearchQuery}
                      options={psychologistSearch.psychologists.map((psychologist) => ({
                        value: psychologist.id,
                        label: `${psychologist.firstName} ${psychologist.lastName} - DNI: ${psychologist.dni}`,
                      }))}
                      loading={psychologistSearch.isLoading}
                      helper="Seleccione un psicólogo para ver su disponibilidad y citas programadas"
                    />
                  )}
                  {isBusy && <Loading message="Cargando horario..." />}
                </div>

                <h2 className="mt-2 text-lg font-semibold text-senses-primary">
                  Disponibilidad de {selectedPsychologistName}
                </h2>
                {readOnly && (
                  <div className="mt-2 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                    Solo visualización
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-sm border border-senses-secondary bg-senses-secondary/20" />
                    <span>Disponible según horario</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-sm bg-senses-primary" />
                    <span>Cita</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-sm bg-slate-100 text-[10px] leading-none text-slate-400 ring-1 ring-slate-200 opacity-60">—</span>
                    <span>Fuera de horario</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 self-start lg:self-center">
                <div className="flex items-center gap-2">
                  <Button
                    aria-label="Mes anterior"
                    className="h-8 w-8 border-slate-300 bg-white p-0 text-slate-600 hover:bg-slate-100"
                    onClick={() =>
                      setVisibleMonth(
                        (currentMonth) =>
                          new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1)
                      )
                    }
                    type="button"
                    variant="outline"
                  >
                    <FaChevronLeft className="h-3 w-3" />
                  </Button>
                  <span className="w-32 text-center text-sm font-semibold text-senses-primary">
                    {getMonthLabel(visibleMonth)}
                  </span>
                  <Button
                    aria-label="Mes siguiente"
                    className="h-8 w-8 border-slate-300 bg-white p-0 text-slate-600 hover:bg-slate-100"
                    onClick={() =>
                      setVisibleMonth(
                        (currentMonth) =>
                          new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1)
                      )
                    }
                    type="button"
                    variant="outline"
                  >
                    <FaChevronRight className="h-3 w-3" />
                  </Button>
                  <Button
                    className="h-8 border-senses-primary bg-white px-3 text-xs font-semibold text-senses-primary hover:bg-senses-primary/10"
                    onClick={() => setIsAppointmentsPanelOpen((currentValue) => !currentValue)}
                    type="button"
                    variant="outline"
                  >
                    {isAppointmentsPanelOpen ? "Ocultar citas" : "Citas"}
                  </Button>
                </div>

                <div className="flex rounded-md border border-slate-200 bg-slate-50 p-1">
                  <Button
                    className={`h-8 flex-1 px-3 text-xs ${
                      shift === "morning"
                        ? "bg-senses-primary text-white hover:bg-senses-primary/90"
                        : "bg-transparent text-senses-primary hover:bg-senses-primary/10"
                    }`}
                    onClick={() => setShift("morning")}
                    type="button"
                    variant="ghost"
                  >
                    Mañana
                  </Button>
                  <Button
                    className={`h-8 flex-1 px-3 text-xs ${
                      shift === "afternoon"
                        ? "bg-senses-primary text-white hover:bg-senses-primary/90"
                        : "bg-transparent text-senses-primary hover:bg-senses-primary/10"
                    }`}
                    onClick={() => setShift("afternoon")}
                    type="button"
                    variant="ghost"
                  >
                    Tarde
                  </Button>
                </div>
              </div>
            </div>

            {!readOnly && copiedAppointment && (
              <div className="mx-4 mt-4 flex flex-col gap-3 rounded-lg border border-senses-secondary/40 bg-senses-secondary/10 p-3 text-sm text-slate-700 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold text-senses-primary">
                    Cita lista para duplicar: {copiedAppointment.patient.firstName} {copiedAppointment.patient.lastName}
                  </p>
                  <p className="text-xs text-slate-500">
                    Selecciona una casilla disponible para duplicar esta cita en ese horario, o cancela para volver a agendar normalmente.
                  </p>
                </div>
                <Button
                  className="border-senses-primary bg-white text-senses-primary hover:bg-senses-primary/10"
                  onClick={handleCancelCopiedAppointment}
                  type="button"
                  variant="outline"
                >
                  Cancelar copia
                </Button>
              </div>
            )}

            {!selectedPsychologistId ? (
              <div className="m-4 rounded-md border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-500">
                Selecciona un psicólogo para visualizar su horario.
              </div>
            ) : workSchedules.length === 0 ? (
              <div className="m-4 rounded-md border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-500">
                El psicólogo seleccionado no tiene horarios configurados.
              </div>
            ) : (
              <div className="custom-scroll flex-1 overflow-x-auto p-4">
                <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
                  <div className="min-w-[900px] text-xs">
                    {monthWeeks.map((week, weekIndex) => {
                      const weekKey = getWeekKey(weekIndex);
                      const isExpandedWeek = expandedWeekKeys.includes(weekKey);
                      const weekSlots = isExpandedWeek
                        ? [...shiftSlots.morning, ...shiftSlots.afternoon]
                        : shiftSlots[shift];

                      return (
                        <div
                          className="mb-3 grid grid-cols-[74px_repeat(7,minmax(105px,1fr))] last:mb-0"
                          key={weekKey}
                        >
                          <button
                            className="flex items-center justify-center border border-slate-200 bg-senses-primary px-1 text-[0.65rem] font-semibold text-white transition hover:bg-senses-primary/90 focus:outline-none focus:ring-2 focus:ring-senses-secondary"
                            onClick={() => toggleExpandedWeek(weekKey)}
                            type="button"
                          >
                            {isExpandedWeek ? "Reducir" : "Ampliar"}
                          </button>
                          {week.map((day, dayIndex) => {
                            const workSchedule = day
                              ? getWorkScheduleForWeekday(workSchedules, day.weekdayIndex)
                              : undefined;

                            return (
                              <div
                                className={`border border-slate-200 p-1 text-center font-medium ${
                                  day && workSchedule
                                    ? "bg-senses-primary text-white"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                                key={day?.key ?? `empty-header-${weekIndex}-${dayIndex}`}
                              >
                                <div>{day ? `${weekDayNames[day.weekdayIndex]} ${day.day}` : weekDayNames[dayIndex]}</div>
                                {day && (
                                  <div
                                    className={`mt-1 rounded-sm px-1 py-0.5 text-[0.6rem] font-medium ${
                                      workSchedule ? "bg-white/15 text-white" : "bg-white text-slate-500"
                                    }`}
                                  >
                                    {workSchedule
                                      ? `${workSchedule.officeName} · ${formatSlotRange(
                                          workSchedule.startHour,
                                          workSchedule.endHour
                                        )}`
                                      : "Sin atención"}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <div className="flex flex-col">
                            {weekSlots.map((slot) => (
                              <div
                                className="flex h-8 items-center justify-center border-b border-r border-slate-200 bg-slate-50 text-[0.65rem] font-medium text-slate-500"
                                key={slot.startHour}
                              >
                                {slot.label}
                              </div>
                            ))}
                          </div>

                          {week.map((day, dayIndex) => (
                            <div
                              className="flex flex-col border-r border-slate-200"
                              key={day?.key ?? `empty-column-${weekIndex}-${dayIndex}`}
                            >
                              {weekSlots.map((slot) => {
                                if (!day) {
                                  return (
                                    <DroppableCalendarSlot
                                      disabled
                                      droppableId={`empty-${weekIndex}-${dayIndex}-${slot.startHour}`}
                                      key={slot.startHour}
                                      state={{ status: "empty" }}
                                    />
                                  );
                                }

                                const state = getSlotState(day, slot);
                                const appointment = getAppointmentForSlot(day.key, slot.startHour);
                                const workSchedule = getWorkScheduleForWeekday(workSchedules, day.weekdayIndex);
                            const targetSlot =
                              !readOnly && workSchedule && state.status === "available"
                                ? {
                                        date: day.date,
                                        dateKey: day.key,
                                        startHour: slot.startHour,
                                        endHour: slot.endHour,
                                        label: slot.label,
                                        officeId: workSchedule.officeId,
                                        officeName: workSchedule.officeName,
                                      }
                                    : undefined;

                                return (
                                  <DroppableCalendarSlot
                                    ariaLabel={
                                      appointment
                                        ? `Ver cita de ${getAppointmentPatientName(appointment)}`
                                    : readOnly
                                      ? `${getLongDateLabel(day.date)} de ${slot.label}`
                                      : `Crear cita el ${getLongDateLabel(day.date)} de ${slot.label}`
                                }
                                canDrag={!readOnly}
                                disabled={!targetSlot}
                                    droppableId={`slot-${day.key}-${slot.startHour}`}
                                    key={slot.startHour}
                                    onClick={
                                      appointment
                                        ? () => openAppointmentDetail(appointment)
                                        : !readOnly && state.status === "available"
                                          ? () => openCreateDialog(day, slot)
                                          : undefined
                                    }
                                    slotData={targetSlot}
                                    state={state}
                                  />
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </DndContext>
              </div>
            )}
          </main>

          {isAppointmentsPanelOpen && (
            <aside className="custom-scroll flex max-h-full w-full flex-col overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-sm xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:w-80 xl:shrink-0">
              <div className="flex-1 p-5">
                <div className="mb-4 border-b border-slate-200 pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-senses-primary">Agenda del mes</h2>
                      <p className="mt-1 text-sm text-slate-500">
                        {readOnly
                          ? "Consulta tus próximas citas y disponibilidad."
                          : "Revisa, filtra y administra las citas del calendario."}
                      </p>
                    </div>
                    <Button
                      aria-label="Ocultar agenda del mes"
                      className="h-8 w-8 shrink-0 border-slate-300 bg-white p-0 text-slate-600 hover:bg-slate-100"
                      onClick={() => setIsAppointmentsPanelOpen(false)}
                      type="button"
                      variant="outline"
                    >
                      <FaChevronRight className="h-3 w-3" />
                    </Button>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-md bg-senses-secondary/15 px-2 py-2 text-senses-primary">
                      <p className="text-base font-bold leading-none">{visibleAppointments.length}</p>
                      <p className="mt-1 text-[0.65rem] font-medium">Mes</p>
                    </div>
                    <div className="rounded-md bg-slate-100 px-2 py-2 text-slate-600">
                      <p className="text-base font-bold leading-none">{weekAppointmentsCount}</p>
                      <p className="mt-1 text-[0.65rem] font-medium">Semana</p>
                    </div>
                    <div className="rounded-md bg-slate-100 px-2 py-2 text-slate-600">
                      <p className="truncate text-[0.7rem] font-bold leading-none">
                        {nextAppointment ? formatHour(nextAppointment.startHour) : "-"}
                      </p>
                      <p className="mt-1 text-[0.65rem] font-medium">Próxima</p>
                    </div>
                  </div>

                  {nextAppointment && (
                    <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      Próxima: {getShortDateLabel(parseDateInput(nextAppointment.dateKey))} ·{" "}
                      {formatSlotRange(nextAppointment.startHour, nextAppointment.endHour)}
                    </p>
                  )}

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    {[
                      { value: "all", label: "Todas" },
                      { value: "today", label: "Hoy" },
                      { value: "week", label: "Semana" },
                      { value: "upcoming", label: "Próximas" },
                    ].map((filter) => (
                      <button
                        className={`rounded-full border px-2 py-1 font-semibold transition ${
                          agendaFilter === filter.value
                            ? "border-senses-primary bg-senses-primary text-white"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                        key={filter.value}
                        onClick={() => setAgendaFilter(filter.value as AgendaFilter)}
                        type="button"
                      >
                        {filter.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredAgendaAppointments.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-500">
                    No hay citas para el filtro seleccionado.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {groupedAgendaAppointments.map((group) => (
                      <section key={group.dateKey}>
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-senses-primary">
                            {getShortDateLabel(group.date)}
                          </h3>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.65rem] font-semibold text-slate-500">
                            {group.appointments.length} citas
                          </span>
                        </div>

                        <div className="space-y-2">
                          {group.appointments.map((appointment) => (
                            <div
                              className={`rounded-md border p-2 text-sm ${
                                appointment.status === "CANCELED"
                                  ? "border-senses-danger/30 bg-senses-danger/5"
                                  : "border-slate-200 bg-slate-50"
                              }`}
                              key={appointment.id}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  className="min-w-0 flex-1 text-left"
                                  onClick={() => openAppointmentDetail(appointment)}
                                  type="button"
                                >
                                  <p className="text-xs font-semibold text-slate-500">
                                    {formatSlotRange(appointment.startHour, appointment.endHour)}
                                  </p>
                                  <p
                                    className={`truncate font-semibold ${
                                      appointment.status === "CANCELED"
                                        ? "text-senses-danger line-through"
                                        : "text-senses-primary"
                                    }`}
                                  >
                                    {getAppointmentPatientName(appointment)}
                                  </p>
                                  <p className="mt-1 truncate text-[0.65rem] text-slate-500">
                                    {appointment.type === "PARTICULAR" ? "Particular" : "Caso social"} · {appointment.officeName}
                                  </p>
                                  {appointment.status === "CANCELED" && (
                                    <span className="mt-1 inline-flex rounded-full bg-senses-danger/10 px-2 py-0.5 text-[0.6rem] font-semibold text-senses-danger">
                                      Cancelada
                                    </span>
                                  )}
                                </button>
                                {!readOnly && appointment.status !== "CANCELED" && (
                                  <Button
                                    aria-label={`Cancelar cita de ${getAppointmentPatientName(appointment)}`}
                                    className="h-7 w-7 shrink-0 border-senses-danger/30 bg-white p-0 text-senses-danger hover:bg-senses-danger/10 hover:text-senses-danger"
                                    onClick={() => setAppointmentToCancel(appointment)}
                                    type="button"
                                    variant="outline"
                                  >
                                    <FaTrashAlt className="h-3 w-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      <AlertDialog open={Boolean(appointmentToCancel)} onOpenChange={(open) => !open && setAppointmentToCancel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar cita</AlertDialogTitle>
            <AlertDialogDescription>
              {appointmentToCancel
                ? `¿Deseas cancelar la cita de ${getAppointmentPatientName(appointmentToCancel)} el ${getShortDateLabel(
                    parseDateInput(appointmentToCancel.dateKey)
                  )} de ${formatSlotRange(appointmentToCancel.startHour, appointmentToCancel.endHour)}?`
                : "¿Deseas cancelar esta cita?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver</AlertDialogCancel>
            <AlertDialogAction
              className="bg-senses-danger text-white hover:bg-senses-danger/90"
              disabled={updateAppointmentStatus.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (!appointmentToCancel) return;
                void handleCancelAppointment(appointmentToCancel.id);
              }}
            >
              {updateAppointmentStatus.isPending ? "Cancelando..." : "Cancelar cita"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="custom-scroll max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-senses-primary">Nueva cita</DialogTitle>
            <DialogDescription>
              {selectedSlot
                ? `${getLongDateLabel(selectedSlot.date)} · ${selectedSlot.label}`
                : "Configura los datos de la cita."}
            </DialogDescription>
          </DialogHeader>

          <form className="space-y-5" onSubmit={handleSubmit}>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <PatientSearchSelect
                  id="scheduler-patient-search"
                  label="Paciente"
                  value={selectedPatientId}
                  onValueChange={handlePatientSelect}
                  onSearch={patientSearch.setSearchFilters}
                  options={patientSearch.patients.map((patient) => ({
                    id: patient.id,
                    name: `${patient.firstName} ${patient.lastName}`,
                    dni: patient.dni,
                  }))}
                  loading={patientSearch.isLoading}
                  helper="Busque por DNI o por nombre y apellido para llenar los datos del paciente"
                />
              </div>

              <div>
                <Label className="mb-1" htmlFor="scheduler-patient-name">
                  Paciente seleccionado
                </Label>
                <Input id="scheduler-patient-name" readOnly value={form.patientName || "Pendiente"} />
              </div>

              <div>
                <Label className="mb-1" htmlFor="scheduler-patient-dni">
                  DNI
                </Label>
                <Input id="scheduler-patient-dni" readOnly value={form.patientDni || "Pendiente"} />
              </div>

              <div>
                <Label className="mb-1" htmlFor="scheduler-psychologist-name">
                  Psicólogo a cargo
                </Label>
                <Input id="scheduler-psychologist-name" readOnly value={selectedPsychologistName} />
              </div>

              <div>
                <Label className="mb-1" htmlFor="scheduler-office-name">
                  Consultorio
                </Label>
                <Input
                  id="scheduler-office-name"
                  readOnly
                  value={form.officeName}
                />
                <p className="mt-1 text-xs text-slate-500">
                  Se asigna automáticamente según el horario del psicólogo.
                </p>
              </div>

              <div className="md:col-span-2">
                <Label className="mb-1" htmlFor="scheduler-appointment-reason">
                  Motivo
                </Label>
                <Textarea
                  className="resize-none"
                  id="scheduler-appointment-reason"
                  onChange={(event) => updateFormField("reason", event.target.value)}
                  placeholder="Ej. Evaluación de seguimiento"
                  rows={2}
                  value={form.reason}
                />
              </div>

              <div className="md:col-span-2">
                <span className="mb-2 block text-sm font-medium text-slate-700">Tipo de cita</span>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="inline-flex items-center gap-2">
                    <input
                      checked={form.type === "PARTICULAR"}
                      className="h-4 w-4 accent-senses-primary"
                      name="scheduler-appointment-type"
                      onChange={() => updateFormField("type", "PARTICULAR")}
                      type="radio"
                    />
                    Particular
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      checked={form.type === "SOCIAL"}
                      className="h-4 w-4 accent-senses-primary"
                      name="scheduler-appointment-type"
                      onChange={() => updateFormField("type", "SOCIAL")}
                      type="radio"
                    />
                    Caso social
                  </label>
                </div>
              </div>
            </div>

            {feedback && (
              <div className="rounded-md border border-senses-danger/30 bg-senses-danger/10 px-3 py-2 text-sm text-senses-danger">
                {feedback}
              </div>
            )}

            <DialogFooter>
              <Button
                className="border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                onClick={() => handleDialogOpenChange(false)}
                type="button"
                variant="outline"
              >
                Cancelar
              </Button>
              <Button
                className="bg-senses-success text-white hover:bg-senses-success/90"
                disabled={createAppointmentMutation.isPending}
                type="submit"
              >
                {createAppointmentMutation.isPending ? "Agendando..." : "Agendar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={appointmentDetailOpen} onOpenChange={handleAppointmentDetailOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-senses-primary">Detalle de cita</DialogTitle>
            <DialogDescription>
              {readOnly
                ? "Revisa la información de la cita."
                : "Revisa la información de la cita o duplícala en otro horario."}
            </DialogDescription>
          </DialogHeader>

          {selectedAppointmentDetail ? (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div>
                <span className="text-xs font-medium uppercase text-slate-500">Paciente</span>
                <p className="font-semibold text-senses-primary">
                  {selectedAppointmentDetail.patient.firstName} {selectedAppointmentDetail.patient.lastName}
                </p>
                <p className="text-xs text-slate-500">DNI: {selectedAppointmentDetail.patient.dni}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="text-xs font-medium uppercase text-slate-500">Fecha</span>
                  <p className="text-slate-700">
                    {getLongDateLabel(new Date(selectedAppointmentDetail.startDate))}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-medium uppercase text-slate-500">Hora</span>
                  <p className="text-slate-700">
                    {formatSlotRange(
                      new Date(selectedAppointmentDetail.startDate).getHours(),
                      new Date(selectedAppointmentDetail.endDate).getHours()
                    )}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-medium uppercase text-slate-500">Psicólogo</span>
                  <p className="text-slate-700">
                    {selectedAppointmentDetail.user.firstName} {selectedAppointmentDetail.user.lastName}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-medium uppercase text-slate-500">Consultorio</span>
                  <p className="text-slate-700">{selectedAppointmentDetail.office.name}</p>
                </div>
              </div>

              <div>
                <span className="text-xs font-medium uppercase text-slate-500">Motivo</span>
                <p className="text-slate-700">{selectedAppointmentDetail.reason || "Sin motivo"}</p>
              </div>

              <div>
                <span className="text-xs font-medium uppercase text-slate-500">Tipo</span>
                <p className="text-slate-700">
                  {selectedAppointmentDetail.type === "PARTICULAR" ? "Particular" : "Caso social"}
                </p>
              </div>

              <div>
                <span className="text-xs font-medium uppercase text-slate-500">Estado</span>
                <p
                  className={`font-semibold ${
                    selectedAppointmentDetail.status === "CANCELED" ? "text-senses-danger" : "text-slate-700"
                  }`}
                >
                  {selectedAppointmentDetail.status === "CANCELED" ? "Cancelada" : "Activa"}
                </p>
              </div>
            </div>
          ) : (
            <Loading message="Cargando cita..." />
          )}

          <DialogFooter>
            <Button
              className="border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              onClick={() => handleAppointmentDetailOpenChange(false)}
              type="button"
              variant="outline"
            >
              Cerrar
            </Button>
            {!readOnly && selectedAppointmentDetail?.status !== "CANCELED" && (
              <Button
                className="bg-senses-primary text-white hover:bg-senses-primary/90"
                disabled={!selectedAppointmentDetail}
                onClick={handleCopyAppointment}
                type="button"
              >
                <Copy className="h-4 w-4" />
                Duplicar cita
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pasteDialogOpen} onOpenChange={handlePasteDialogOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-senses-primary">Duplicar cita en este horario</DialogTitle>
            <DialogDescription>
              {pasteSlot
                ? `${getLongDateLabel(pasteSlot.date)} · ${pasteSlot.label}`
                : "Confirma el horario donde deseas duplicar la cita."}
            </DialogDescription>
          </DialogHeader>

          {copiedAppointment && pasteSlot && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div>
                <span className="text-xs font-medium uppercase text-slate-500">Cita a duplicar</span>
                <p className="font-semibold text-senses-primary">
                  {copiedAppointment.patient.firstName} {copiedAppointment.patient.lastName}
                </p>
                <p className="text-xs text-slate-500">DNI: {copiedAppointment.patient.dni}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="text-xs font-medium uppercase text-slate-500">Nuevo horario</span>
                  <p className="text-slate-700">{formatSlotRange(pasteSlot.startHour, pasteSlot.endHour)}</p>
                </div>
                <div>
                  <span className="text-xs font-medium uppercase text-slate-500">Nuevo consultorio</span>
                  <p className="text-slate-700">{pasteSlot.officeName}</p>
                </div>
              </div>

              <p className="text-xs text-slate-500">
                Se creará una nueva cita con el mismo paciente, motivo y tipo en la fecha, hora y consultorio seleccionados. La cita original no se modificará.
              </p>
            </div>
          )}

          {feedback && (
            <div className="rounded-md border border-senses-danger/30 bg-senses-danger/10 px-3 py-2 text-sm text-senses-danger">
              {feedback}
            </div>
          )}

          <DialogFooter>
            <Button
              className="border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              onClick={() => handlePasteDialogOpenChange(false)}
              type="button"
              variant="outline"
            >
              Cancelar
            </Button>
            <Button
              className="bg-senses-success text-white hover:bg-senses-success/90"
              disabled={createAppointmentMutation.isPending}
              onClick={() => void handlePasteCopiedAppointment()}
              type="button"
            >
              {createAppointmentMutation.isPending ? "Duplicando..." : "Duplicar cita aquí"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

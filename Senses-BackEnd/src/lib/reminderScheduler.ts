import { ReminderType, ReminderStatus } from "@prisma/client";
import prisma from "./prisma";
import { getIo } from "./socket";

// Interfaz para la data del recordatorio
export interface ScheduledReminder {
  id: string;
  title: string;
  description: string | null;
  type: ReminderType;
  eventDate: Date;
  recipients: { id: string; email: string; firstName: string }[];
}

const activeTimers = new Map<string, NodeJS.Timeout[]>();

export function scheduleReminderNotifications(reminder: ScheduledReminder) {
  // Limpiar timers anteriores si los hay
  cancelReminderTimers(reminder.id);

  const timers: NodeJS.Timeout[] = [];
  const eventMs = reminder.eventDate.getTime();
  const now = Date.now();
  const minuteMs = 60 * 1000;
  const hourMs = 60 * minuteMs;
  const dayMs = 24 * hourMs;

  const offsets = [
    { label: "inmediata", ms: 0 },
    { label: "1 día antes", ms: eventMs - dayMs - now },
    { label: "1 hora antes", ms: eventMs - hourMs - now },
    { label: "15 minutos antes", ms: eventMs - 15 * minuteMs - now },
  ];

  for (const { label, ms } of offsets) {
    if (ms < 0) {
      console.log(`[Reminders] Omitiendo notificación '${label}' para recordatorio ${reminder.id}`);
      continue;
    }
    
    const t = setTimeout(async () => {
      try {
        await createInAppNotifications(reminder, label);
      } catch (err) {
        console.error(`[Reminders] Error creando notificaciones para '${label}' del recordatorio ${reminder.id}`, err);
      }
    }, ms);
    
    timers.push(t);
  }

  activeTimers.set(reminder.id, timers);
  console.log(`[Reminders] Programadas ${timers.length} notificaciones para el recordatorio ${reminder.id}`);
}

export function cancelReminderTimers(reminderId: string) {
  const timers = activeTimers.get(reminderId);
  if (timers) {
    timers.forEach(clearTimeout);
    activeTimers.delete(reminderId);
    console.log(`[Reminders] Temporizadores cancelados para recordatorio ${reminderId}`);
  }
}

async function createInAppNotifications(reminder: ScheduledReminder, timeLabel: string) {
  const formatter = new Intl.DateTimeFormat("es-PE", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "America/Lima",
  });
  const formattedDate = formatter.format(reminder.eventDate);
  const typeLabels: Record<string, string> = {
    MEETING: "Reunión",
    TRAINING: "Capacitación",
    ADMINISTRATIVE: "Administrativo",
    OTHER: "Otro",
  };
  
  const typeLabel = typeLabels[reminder.type] || reminder.type;
  const title = `Recordatorio ${timeLabel}: ${reminder.title}`;
  const message = `Evento de tipo ${typeLabel} programado para el ${formattedDate}.${reminder.description ? ' Detalles: ' + reminder.description : ''}`;

  const notificationsData = reminder.recipients.map((user) => ({
    userId: user.id,
    title,
    message,
    type: "REMINDER",
  }));

  if (notificationsData.length > 0) {
    const createdNotifications = await prisma.$transaction(
      notificationsData.map(data => prisma.notification.create({ data }))
    );
    
    console.log(`[Reminders] ${createdNotifications.length} notificaciones in-app creadas para '${timeLabel}'`);

    // Emitir eventos en tiempo real vía WebSockets
    try {
      const io = getIo();
      for (const notification of createdNotifications) {
        io.to(`user_room_${notification.userId}`).emit("new_notification", notification);
      }
    } catch (socketError) {
      console.error("[Reminders] Error emitiendo notificación por WebSocket:", socketError);
    }
  }
}

export async function restoreReminderScheduler() {
  try {
    const now = new Date();
    
    // Buscar recordatorios futuros no cancelados
    const upcomingReminders = await prisma.reminder.findMany({
      where: {
        status: ReminderStatus.SCHEDULED,
        eventDate: { gt: now },
      },
      include: {
        recipients: {
          include: {
            user: { select: { id: true, email: true, firstName: true } }
          }
        }
      }
    });

    for (const reminder of upcomingReminders) {
      const scheduledReminder: ScheduledReminder = {
        id: reminder.id,
        title: reminder.title,
        description: reminder.description,
        type: reminder.type,
        eventDate: reminder.eventDate,
        recipients: reminder.recipients.map((r) => r.user),
      };
      
      scheduleReminderNotifications(scheduledReminder);
    }
    console.log(`[Reminders] Scheduler restaurado con ${upcomingReminders.length} recordatorios pendientes.`);
  } catch (error) {
    console.error("[Reminders] Error restaurando el scheduler de recordatorios:", error);
  }
}

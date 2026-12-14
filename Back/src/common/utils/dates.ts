import { WeekDay } from "@prisma/client";

export const DAY_OF_WEEK_MAP: Record<number, WeekDay> = {
  0: "SUNDAY",
  1: "MONDAY",
  2: "TUESDAY",
  3: "WEDNESDAY",
  4: "THURSDAY",
  5: "FRIDAY",
  6: "SATURDAY",
};

export const isValidCalendarDate = (dateStr: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [yearStr, monthStr, dayStr] = dateStr.split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  if (isNaN(year) || isNaN(month) || isNaN(day)) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  return day <= daysInMonth[month - 1];
};

/**
 * Retorna los límites de 24 horas y el día de la semana para una fecha en zona horaria America/Lima (UTC-5).
 */
export const getLimaCalendarDayRange = (dateStr: string) => {
  const dayStart = new Date(`${dateStr}T00:00:00.000-05:00`);
  const dayEnd = new Date(`${dateStr}T23:59:59.999-05:00`);

  const [year, month, day] = dateStr.split("-").map(Number);
  const midDay = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayOfWeekIndex = midDay.getUTCDay();
  const weekDay = DAY_OF_WEEK_MAP[dayOfWeekIndex];

  return { dayStart, dayEnd, weekDay };
};

/**
 * Obtiene la fecha actual (o la dada) en formato YYYY-MM-DD en la zona horaria America/Lima (UTC-5).
 */
export const getLimaDateString = (date: Date = new Date()): string => {
  const limaTime = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  const yyyy = limaTime.getUTCFullYear();
  const mm = String(limaTime.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(limaTime.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

/**
 * Formatea una hora UTC a string HH:mm (convención WorkSchedule y StaffSchedule).
 */
export const formatTimeUTC = (d: Date): string => {
  const hours = d.getUTCHours().toString().padStart(2, "0");
  const minutes = d.getUTCMinutes().toString().padStart(2, "0");
  return `${hours}:${minutes}`;
};

/**
 * Formatea una fecha/hora a string ISO con offset de Lima (-05:00).
 */
export const formatToLimaISO = (d: Date): string => {
  const limaTime = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  const yyyy = limaTime.getUTCFullYear();
  const mm = String(limaTime.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(limaTime.getUTCDate()).padStart(2, "0");
  const hh = String(limaTime.getUTCHours()).padStart(2, "0");
  const min = String(limaTime.getUTCMinutes()).padStart(2, "0");
  const ss = String(limaTime.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}-05:00`;
};

/**
 * Construye un objeto Date a partir de una fecha YYYY-MM-DD y una hora HH:mm en zona horaria America/Lima (-05:00).
 */
export const parseLimaDateTime = (dateStr: string, timeStr: string): Date => {
  const parts = timeStr.split(":");
  const hh = parts[0].padStart(2, "0");
  const mm = (parts[1] || "00").padStart(2, "0");
  const ss = (parts[2] || "00").padStart(2, "0");
  return new Date(`${dateStr}T${hh}:${mm}:${ss}-05:00`);
};

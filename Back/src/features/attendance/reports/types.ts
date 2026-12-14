export interface AttendancePersonSummary {
  userId: string;
  fullName: string;
  dni: string;
  roles: string[];
  scheduledDays: number;
  attendedDays: number;
  punctualDays: number;
  lateDays: number;
  totalLateMinutes: number;
  earlyLeaveDays: number;
  totalEarlyLeaveMinutes: number;
  absentDays: number;
  justifiedDays: number;
  leaveDays: number;
  incompleteDays: number;
  workedMinutes: number;
  expectedMinutes: number;
}

export interface AttendanceDayDetailItem {
  id: string;
  userId: string;
  fullName: string;
  dni: string;
  date: string;
  expectedStart: string | null;
  expectedEnd: string | null;
  expectedMinutes: number | null;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  status: string;
  isJustified: boolean;
  justification: string | null;
}

export interface AttendanceMonthlyReport {
  month: string;
  generatedAt: string;
  generatedBy: string;
  totals: {
    totalEmployees: number;
    totalScheduledDays: number;
    totalAttendedDays: number;
    totalLateDays: number;
    totalAbsentDays: number;
    totalJustifiedDays: number;
    totalWorkedHours: number;
  };
  people: AttendancePersonSummary[];
  days: AttendanceDayDetailItem[];
}

import { RoleType } from "@prisma/client";

// Business-level role groups. Keep endpoint capabilities here so route files do
// not drift into slightly different copies of the same role list.
export const CLINICAL_PROVIDERS = [RoleType.PSYCHOLOGIST, RoleType.INTERNAL] as const;

export const PATIENT_SEARCH_GLOBAL_READERS = [
  RoleType.ADMIN,
  RoleType.ADMISSION,
  RoleType.CASHIER,
] as const;

export const PATIENT_SEARCH_READERS = [
  ...PATIENT_SEARCH_GLOBAL_READERS,
  ...CLINICAL_PROVIDERS,
] as const;

export const FINANCIAL_READERS = [
  RoleType.ADMIN,
  RoleType.CASHIER,
] as const;

export const FINANCIAL_OPERATORS = [RoleType.CASHIER] as const;

export const INCOME_OPERATORS = [
  RoleType.ADMIN,
  RoleType.CASHIER,
] as const;

// Requesting a receipt change does not grant direct cash desk capabilities.
export const RECEIPT_CHANGE_REQUESTERS = [
  RoleType.ADMIN,
  RoleType.CASHIER,
] as const;

export const INCOME_CHANGE_REVIEWERS = [RoleType.ADMIN] as const;

export const EXPENSE_OPERATORS = [
  RoleType.CASHIER,
  RoleType.ADMISSION,
] as const;

export const INVENTORY_READERS = [
  RoleType.ADMIN,
  RoleType.CASHIER,
] as const;

export const INVENTORY_OPERATORS = [RoleType.CASHIER] as const;

export const PEOPLE_MANAGERS = [RoleType.ADMIN, RoleType.HR] as const;

export const SUGGESTION_SENDERS = [
  RoleType.PSYCHOLOGIST,
  RoleType.ADMISSION,
  RoleType.CASHIER,
] as const;

export const SUGGESTION_MANAGERS = [RoleType.HR] as const;

export const COMMUNICATION_MANAGERS = [
  RoleType.ADMIN,
  RoleType.HR,
] as const;

export const COMMISSION_READERS = [RoleType.ADMIN, RoleType.HR] as const;

export const COMMISSION_MANAGERS = [RoleType.ADMIN] as const;

export const ATTENDANCE_OPERATORS = [
  RoleType.ADMISSION,
  RoleType.HR,
  RoleType.ADMIN,
] as const;

export const ATTENDANCE_MANAGERS = [
  RoleType.ADMIN,
  RoleType.HR,
] as const;

export const ATTENDANCE_STAFF = [
  RoleType.PSYCHOLOGIST,
  RoleType.INTERNAL,
  RoleType.ADMISSION,
  RoleType.CASHIER,
  RoleType.HR,
  RoleType.ADMIN,
] as const;

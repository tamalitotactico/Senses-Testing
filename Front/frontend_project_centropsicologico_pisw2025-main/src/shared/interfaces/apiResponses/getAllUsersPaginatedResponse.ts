import type { User } from "../models";

export interface UsersPaginatedResponse {
  currentPage: number;
  totalPages: number;
  users: (User & { locations?: string[] })[];
}

export type RoleName =
  | "INTERNAL"
  | "PSYCHOLOGIST"
  | "ADMIN"
  | "ADMISSION"
  | "AUDITOR"
  | "CASHIER"
  | "HR";

import { UserRole } from "./UserRole";

type RoleType =
  | "ADMIN"
  | "ADMISSION"
  | "PSYCHOLOGIST"
  | "INTERNAL"
  | "CASHIER"
  | "HR";

export interface Role {
  id: string;
  name: RoleType;
  users: UserRole[];
}

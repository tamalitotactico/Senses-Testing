import path from "node:path"
import { TESTING } from "../../paths"

// Usuarios sembrados por Back/src/seed/seed-database.ts (password "sensespass").
export type RoleKey = "admin" | "admission" | "psychologist" | "cashier" | "hr" | "internal"
export type RoleName = "ADMIN" | "ADMISSION" | "PSYCHOLOGIST" | "CASHIER" | "HR" | "INTERNAL"

export interface SeedUser {
  email: string
  password: string
  /** Nombre del rol en el backend (enum RoleType). */
  role: RoleName
  /** Etiqueta en la pantalla "Seleccione su rol" (null: el frontend no permite elegirlo). */
  roleLabel: string | null
}

export const USERS: Record<RoleKey, SeedUser> = {
  admin: { email: "admin@gmail.com", password: "sensespass", role: "ADMIN", roleLabel: "Gerente" },
  admission: { email: "admission@gmail.com", password: "sensespass", role: "ADMISSION", roleLabel: "Admisión" },
  psychologist: { email: "psychologist@gmail.com", password: "sensespass", role: "PSYCHOLOGIST", roleLabel: "Psicólogo" },
  cashier: { email: "cashier@gmail.com", password: "sensespass", role: "CASHIER", roleLabel: "Caja y Registro" },
  hr: { email: "hr@gmail.com", password: "sensespass", role: "HR", roleLabel: "Recursos Humanos" },
  // El frontend oculta INTERNAL en la selección de rol: solo se usa en pruebas de API.
  internal: { email: "internal@gmail.com", password: "sensespass", role: "INTERNAL", roleLabel: null },
}

/** Roles que pueden iniciar sesión desde la interfaz (tienen etiqueta en SelectRolePage). */
export const UI_ROLES = (Object.keys(USERS) as RoleKey[]).filter((role) => USERS[role].roleLabel !== null)

// Sesión guardada por auth.setup.ts (cookie de refresh con el rol ya elegido).
export const storageStateFor = (role: RoleKey) => path.join(TESTING, "reports", ".auth", `${role}.json`)

import "dotenv/config";
import bcrypt from "bcrypt";
import { RoleType } from "@prisma/client";
import prisma from "../lib/prisma";

const accounts = [
  { firstName: "Admin", email: "admin@gmail.com", dni: "00000001", role: RoleType.ADMIN },
  { firstName: "Admission", email: "admission@gmail.com", dni: "00000002", role: RoleType.ADMISSION },
  { firstName: "Psychologist", email: "psychologist@gmail.com", dni: "00000003", role: RoleType.PSYCHOLOGIST },
  { firstName: "Internal", email: "internal@gmail.com", dni: "00000004", role: RoleType.INTERNAL },
  { firstName: "Cashier", email: "cashier@gmail.com", dni: "00000005", role: RoleType.CASHIER },
  { firstName: "HR", email: "hr@gmail.com", dni: "00000006", role: RoleType.HR },
] as const;

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Las cuentas de prueba no deben provisionarse en producción.");
  }

  const password = "sensespass";
  const hashedPassword = await bcrypt.hash(password, 10);

  const result = await prisma.$transaction(async (tx) => {
    let created = 0;
    let verified = 0;

    for (const account of accounts) {
      const matches = await tx.role.findMany({ where: { name: account.role } });
      if (matches.length > 1) {
        throw new Error(`Hay varios registros del rol ${account.role}; revise el catálogo antes de continuar.`);
      }
      const role = matches[0] ?? await tx.role.create({ data: { name: account.role } });
      const existing = await tx.user.findFirst({
        where: { OR: [{ email: account.email }, { dni: account.dni }] },
      });

      if (existing) {
        // Only repair known seed fixtures. Never overwrite credentials or
        // reactivate an account that may have been disabled intentionally.
        if (existing.email !== account.email || existing.dni !== account.dni
          || !existing.isActive || !await bcrypt.compare(password, existing.password)) {
          throw new Error(`La cuenta ${account.email} no coincide con el usuario de prueba activo. No se aplicaron cambios.`);
        }
        if (!existing.isEmailVerified) {
          await tx.user.update({ where: { id: existing.id }, data: { isEmailVerified: true } });
          verified++;
        }
        await tx.userRole.upsert({
          where: { userId_roleId: { userId: existing.id, roleId: role.id } },
          update: {},
          create: { userId: existing.id, roleId: role.id },
        });
      } else {
        const psychologist = account.role === RoleType.INTERNAL
          ? await tx.user.findUniqueOrThrow({ where: { email: "psychologist@gmail.com" } })
          : null;
        await tx.user.create({
          data: {
            firstName: account.firstName,
            lastName: "User",
            email: account.email,
            dni: account.dni,
            password: hashedPassword,
            isActive: true,
            isEmailVerified: true,
            ...(psychologist ? { psychologistId: psychologist.id } : {}),
            roles: { create: { role: { connect: { id: role.id } } } },
          },
        });
        created++;
      }
    }

    return { created, verified };
  }, { timeout: 20000 });

  console.log(`Cuentas de prueba listas: ${result.created} creadas, ${result.verified} verificadas. Datos existentes conservados.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "No se pudieron preparar las cuentas de prueba.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

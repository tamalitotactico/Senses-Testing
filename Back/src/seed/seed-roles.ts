import prisma from "../lib/prisma";

async function main() {
  // Crear los roles manualmente
  await prisma.role.create({ data: { name: "ADMIN" } });
  await prisma.role.create({
    data: { name: "ADMISSION" },
  });
  await prisma.role.create({
    data: { name: "PSYCHOLOGIST" },
  });
  await prisma.role.create({ data: { name: "INTERNAL" } });
  await prisma.role.create({ data: { name: "CASHIER" } });
  await prisma.role.create({ data: { name: "HR" } });

}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const CATEGORIES = [
  "Equipos Informáticos",
  "Muebles de Oficina",
  "Electrodomésticos",
  "Equipos de Comunicación",
  "Equipos de Seguridad",
  "Herramientas",
  "Vehículos",
  "Otros",
];

async function main() {
  console.log("Seeding Inventory Categories...");

  for (const catName of CATEGORIES) {
    await prisma.inventoryCategory.upsert({
      where: { name: catName },
      update: {},
      create: { name: catName },
    });
  }

  console.log("Seeding Inventory Categories completed.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

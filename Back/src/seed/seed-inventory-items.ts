import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const defaultCategories = [
  "Muebles de Oficina",
  "Equipos Informáticos",
  "Equipos de Comunicación",
  "Electrodomésticos",
  "Herramientas de Escritorio",
];

const itemsData = [
  {
    name: "SILLAS",
    categoryName: "Muebles de Oficina",
    description: "DETALLES: RESPALDO ALTO, CON BRAZOS ALTOS UNIDOS AL ESPALDAR, CON 4 PATAS",
    dimensions: "84 X 60 CM",
    brand: "NO ESPECIFICA",
    model: "NO ESPECIFICA",
    color: "NEGRO",
    quantity: 10,
    unitPrice: 42.00,
  },
  {
    name: "SILLAS GIRATORIA DE OFICINA",
    categoryName: "Muebles de Oficina",
    description: "DETALLES: MATERIAL CUERINA, RELLENO CON ESPUMA, REGULABLE, CON BRAZOS",
    dimensions: "60X55 CM",
    brand: "NO ESPECIFICA",
    model: "NO ESPECIFICA",
    color: "NEGRO",
    quantity: 6,
    unitPrice: 240.00,
  },
  {
    name: "ASIENTOS FUNCIONALES O COMODINES",
    categoryName: "Muebles de Oficina",
    description: "DETALLES: CUADRADO, CON TAPIZ EXTERIOR, MATERIAL CUERINA",
    dimensions: "30X30",
    brand: "NO ESPECIFICA",
    model: "NO ESPECIFICA",
    color: "NEGRO, MARRON Y BEIGE",
    quantity: 3,
    unitPrice: 60.00,
  },
  {
    name: "BANDEJA ORGANIZADORA DE DOCUMENTOS",
    categoryName: "Herramientas de Escritorio",
    description: "DETALLES: ACERO CON MALLA MICROPERFORADORA, TRES NIVELES",
    dimensions: "30X32X25",
    brand: "NO ESPECIFICA",
    model: "NO ESPECIFICA",
    color: "NEGRO",
    quantity: 1,
    unitPrice: 50.00,
  },
  {
    name: "GUILLOTINA DE PAPEL DE PALANCA CON BASE CUADRICULADA",
    categoryName: "Herramientas de Escritorio",
    description: "DETALLES: PLÁTICO ABS RÍGIDO CON IMORESION CUDRICULA BLANCA",
    dimensions: "50X40 CM",
    brand: "NO ESPECIFICA",
    model: "NO ESPECIFICA",
    color: "CELESTE",
    quantity: 1,
    unitPrice: 150.00,
  },
  {
    name: "MESA DE ESCRITORIO EN VIDRIO TEMPLADO, DISEÑO EN ANGULOS 90°",
    categoryName: "Muebles de Oficina",
    description: "DETALLES: MESA CON PATAS DE FIERRRO PARA ESCRITORIO MULTIFUNSIONAL",
    dimensions: "50X90",
    brand: "VIDRIO",
    model: "NO ESPECIFICA",
    color: "TRANSPARENTE",
    quantity: 2,
    unitPrice: 320.00,
  },
  {
    name: "IMPRESORA MULTIFUNCIONAL DE LA SERIE EPSON",
    categoryName: "Equipos Informáticos",
    description: "DETALLES:IMPRESORA TODO EN UNO CON FUNCIONES DE IMPRESIÓN, ESCÁNER Y COPIADORA A COLOR.",
    dimensions: "55 X 52 CM.",
    brand: "EPSON",
    model: "WorkForce Pro WF",
    color: "BLANCO",
    serialNumber: "CS210",
    quantity: 1,
    unitPrice: 3000.00,
  },
  {
    name: "CELULAR HONOR, CLIP CLARO",
    categoryName: "Equipos de Comunicación",
    description: "DETALLES: PROCESADOR SNDRAGON 6 GEN 1 RAM 8GB, BATERIA SILICIO-CARBONO 6600 MAH, PATALLA CON DESCANSO 2700 X 1221",
    dimensions: "16 CM X 8 CM",
    brand: "HONOR Magic7 Lite",
    model: "BRP-NX3",
    color: "VERDE CLARO TURQUEZA",
    serialNumber: "16",
    quantity: 1,
    unitPrice: 1599.00,
  },
  {
    name: "CELULAR REDNU NOTE 14 PRO+ 5G, CHIP CLARO",
    categoryName: "Equipos de Comunicación",
    description: "DETALLES: RAM 8.0+4.0 GB, SNAPDRAGON 7S GEN 3 MOBILE PLATFORM OCTA-CORE MAX 2.5 GHZ, ALMACENAMIENTO INTERNO TOTAL 256 GB",
    dimensions: "16 CM X 8 CM",
    brand: "Xiaomi HyperOS",
    model: "24115RA8EG",
    color: "Negro",
    serialNumber: "15 AQ3A.240912.001",
    quantity: 1,
    unitPrice: 1200.00,
  },
  {
    name: "ANILLADORA DE PALANACA PARA OFICINA",
    categoryName: "Herramientas de Escritorio",
    description: "DETALLES: CON PALANCA LATERAL, CON PUNZONES, CON GUIA DE PAPEL Y BANEJA DE DESPERDICIOS",
    dimensions: "40X25",
    brand: "BINDER",
    model: "NO ESPECIFICA",
    color: "NO ESPECIFICA",
    quantity: 1,
    unitPrice: 200.00,
  },
  {
    name: "ESTANTE PEQUEÑO DE REVISTAS",
    categoryName: "Muebles de Oficina",
    description: "DETALLES: CON 03 BANDEJAS TIPO CAJON ABIERTAS SIN TAPA, PARANTES METÁLICOS LATERALES",
    dimensions: "90X40 CM",
    brand: "NO ESPECIFICA",
    model: "NO ESPECIFICA",
    color: "MADERA Y VERDE AGUA",
    quantity: 1,
    unitPrice: 350.00,
  },
  {
    name: "ESCRITORIO DE VIDRIO",
    categoryName: "Muebles de Oficina",
    description: "DETALLES: CON 02 ESTANTES LATERALES, DE VIDRIO TEMPLADO, CON ESTRUCTURA METÁLICO",
    dimensions: "110X50",
    brand: "NO ESPECIFICA",
    model: "NO ESPECIFICA",
    color: "NEGRO",
    quantity: 6,
    unitPrice: 200.00,
  },
  {
    name: "REFRIGERADORA",
    categoryName: "Electrodomésticos",
    description: "DETALLES: CON 05 COMPATIMIENTOS Y 01 CAJON INFERIOR, LAS BANDEJAS SON REGULABLES EN ALTURAS",
    dimensions: "42X120",
    brand: "MIDEA",
    model: "NO ESPECIFICA",
    color: "NEGRO",
    quantity: 1,
    unitPrice: 900.00,
  },
  {
    name: "MICROONDAS",
    categoryName: "Electrodomésticos",
    description: "DETALLES: INCLUYE PLATO GIRATORIO DE VIDRIO. COM PANEL DIGITAL",
    dimensions: "45X29",
    brand: "ELECTROLUX",
    model: "NO ESPECIFICA",
    color: "NEGRO CON PLATEADO",
    quantity: 1,
    unitPrice: 350.00,
  },
  {
    name: "CAFETERIA",
    categoryName: "Electrodomésticos",
    description: "DETALLES: CAFETERÍA CON ESTRUCTURA DE VIDRIO, DISEÑO MODERNO Y ELEGANTE",
    dimensions: "50 X 10",
    brand: "RECCO",
    model: "NO ESPECIFICA",
    color: "NEGRO",
    quantity: 1,
    unitPrice: 150.00,
  },
];

async function main() {
  console.log("🌱 Iniciando seeder de inventario de prueba...");

  // 1. Create or fetch categories
  const categoryMap: Record<string, string> = {};
  for (const catName of defaultCategories) {
    let cat = await prisma.inventoryCategory.findUnique({
      where: { name: catName },
    });
    if (!cat) {
      cat = await prisma.inventoryCategory.create({
        data: { name: catName },
      });
      console.log(`Categoría creada: ${catName}`);
    }
    categoryMap[catName] = cat.id;
  }

  // 2. Insert items
  let count = 0;
  for (const item of itemsData) {
    // Check if it already exists to prevent duplicate runs from duplicating items
    const existing = await prisma.inventoryItem.findFirst({
      where: { name: item.name },
    });

    if (!existing) {
      await prisma.inventoryItem.create({
        data: {
          name: item.name,
          categoryId: categoryMap[item.categoryName],
          description: item.description,
          dimensions: item.dimensions,
          brand: item.brand,
          model: item.model,
          color: item.color,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.quantity * item.unitPrice,
          serialNumber: item.serialNumber,
          situation: "OPERATIVE",
          // random placeholder images based on category
          imageUrl: `https://loremflickr.com/400/400/furniture,office`,
        },
      });
      count++;
    }
  }

  console.log(`✅ ¡Seeder completado! Se han insertado ${count} nuevos ítems en la base de datos.`);
}

main()
  .catch((e) => {
    console.error("❌ Error ejecutando seeder: ", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

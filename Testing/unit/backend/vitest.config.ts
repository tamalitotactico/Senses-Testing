import path from "node:path"
import { defineProject } from "vitest/config"
import { BACK_APP } from "../../paths.ts"

// Pruebas unitarias del BACKEND (servicios, schemas) con Prisma mockeado.
//
// "@back" apunta al src del backend clonado. unit/backend/node_modules es un
// junction hacia el node_modules del backend (lo crea scripts/sync.ps1), así
// "@prisma/client", "zod", etc. resuelven a las mismas copias que usa la app.
export default defineProject({
  resolve: {
    alias: { "@back": path.join(BACK_APP, "src") },
  },
  test: {
    name: "backend",
    root: import.meta.dirname,
    globals: true,
    environment: "node",
    include: ["HU-*/**/*.{test,spec}.ts"],
  },
})

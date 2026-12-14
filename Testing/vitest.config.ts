import { defineConfig } from "vitest/config"
import { FRONT_APP, BACK_APP } from "./paths.ts"

// Ejecuta ambas suites unitarias (frontend + backend) desde Testing/.
//   npx vitest run                     -> todo
//   npx vitest run --project frontend  -> solo frontend
//   npx vitest run HU-0005             -> solo archivos de esa HU
export default defineConfig({
  test: {
    projects: ["unit/frontend", "unit/backend"],
    // "json" alimenta scripts/update-catalogs.mjs (columna "Resultado Actual" de los catálogos).
    reporters: ["default", "json"],
    outputFile: { json: "reports/unit/results.json" },
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "reports/coverage",
      allowExternal: true,
      include: [`${FRONT_APP.replace(/\\/g, "/")}/src/**`, `${BACK_APP.replace(/\\/g, "/")}/src/**`],
    },
  },
})

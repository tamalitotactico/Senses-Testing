import path from "node:path"
import { defineProject } from "vitest/config"
import react from "@vitejs/plugin-react"
import { FRONT_APP } from "../../paths.ts"

// Pruebas unitarias / de componentes del FRONTEND.
//
// Los tests viven aquí (fuera de Front/) y ejercitan el CÓDIGO REAL del clon:
//   - "@" apunta al src del frontend clonado.
//   - unit/frontend/node_modules es un junction hacia el node_modules del
//     frontend (lo crea scripts/sync.ps1), así los imports de los tests
//     (react-query, zustand...) resuelven a las MISMAS copias que usa la app.
//   - react y react-dom del node_modules raíz son enlaces "file:" a la copia de
//     la app (ver package.json): una sola instancia de React, sin "Invalid hook call".
export default defineProject({
  plugins: [react()],
  resolve: {
    alias: { "@": path.join(FRONT_APP, "src") },
  },
  test: {
    name: "frontend",
    root: import.meta.dirname,
    globals: true,
    environment: "jsdom",
    setupFiles: ["./setup.ts"],
    include: ["HU-*/**/*.{test,spec}.{ts,tsx}"],
    css: false,
  },
})

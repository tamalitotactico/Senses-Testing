import { defineConfig } from "vitest/config"

// Configuración de Vitest para el backend (entorno node, CommonJS via esbuild).
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.{test,spec}.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/features/appointment/**/*.ts", "src/features/notifications/**/*.ts"],
      exclude: ["src/**/*.{test,spec}.ts"],
    },
  },
})

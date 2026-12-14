import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

// Rutas compartidas por las configs de Vitest y Playwright.
// La fuente de verdad es senses.config.json (la misma que usa scripts/sync.ps1);
// sus rutas son relativas a la carpeta raíz (la que contiene Front/, Back/ y Testing/).
export const TESTING = path.dirname(fileURLToPath(import.meta.url))
export const WORKSPACE = path.resolve(TESTING, "..")

const config = JSON.parse(fs.readFileSync(path.join(TESTING, "senses.config.json"), "utf8"))

export const FRONT_APP = path.join(WORKSPACE, config.frontend.appDir)
export const BACK_APP = path.join(WORKSPACE, config.backend.appDir)
export const FRONT_URL: string = config.frontend.url
export const BACK_URL: string = config.backend.url

import fs from "node:fs"
import path from "node:path"
import { FRONT_APP } from "../paths"

// Lectura del CÓDIGO FUENTE del frontend clonado (Front/), compartida por Vitest y Playwright.
//  - Detecta si una funcionalidad existe (las pruebas de HU "Pendiente" se activan solas).
//  - Extrae listas de opciones de los formularios, para que las pruebas usen EXACTAMENTE
//    lo que la interfaz ofrece al usuario (si la UI cambia una opción, la prueba la sigue).

const SRC = path.join(FRONT_APP, "src")

const listSourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return listSourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : []
  })

/** true si algún archivo bajo `Front/.../src/<relDirs>` coincide con el patrón. */
export const frontSourceMatches = (pattern: RegExp, relDirs: string[] = ["."]): boolean =>
  relDirs.some((rel) => {
    const dir = path.join(SRC, rel)
    if (!fs.existsSync(dir)) return false
    const files = fs.statSync(dir).isDirectory() ? listSourceFiles(dir) : [dir]
    return files.some((file) => pattern.test(fs.readFileSync(file, "utf8")))
  })

export const readFrontFile = (relPath: string) => fs.readFileSync(path.join(SRC, relPath), "utf8")

const stringLiterals = (text: string) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1])

/** Strings de `const <name> = [ ... ];` (arreglos simples de strings). */
export const stringArrayConst = (source: string, name: string): string[] => {
  const match = source.match(new RegExp(`const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`))
  if (!match) throw new Error(`No se encontró "const ${name} = [...]" en el código del frontend`)
  return stringLiterals(match[1])
}

/** Opciones escritas en línea: `id="<id>" ... options={["A", "B"]}`. */
export const inlineOptionsFor = (source: string, id: string): string[] => {
  const match = source.match(new RegExp(`id="${id}"[\\s\\S]{0,400}?options=\\{\\[([^\\]]*)\\]\\}`))
  if (!match) throw new Error(`No se encontraron opciones en línea para id="${id}"`)
  return stringLiterals(match[1])
}

/** Funcionalidades de HU pendientes: se detectan en el código para activar sus pruebas. */
export const FRONT_FEATURES = {
  /** HU-0019: el frontend maneja la foto del paciente (imageUrl) en pacientes o historias. */
  patientPhoto: frontSourceMatches(/imageUrl/, [
    "features/patients",
    "features/clinical-histories",
    "shared/interfaces/models/Patient.ts",
  ]),
  /** HU-0019: el frontend usa la cámara web. */
  camera: frontSourceMatches(/getUserMedia/),
  /** HU-0023: el frontend consume la matriz consolidada de horarios del backend (no el prototipo). */
  consolidatedSchedule: frontSourceMatches(/consolidated-matrix/),
  /** HU-0023: existe el prototipo con datos ficticios (rama HU-023 del frontend). */
  consolidatedScheduleDemo: frontSourceMatches(/GeneralScheduleDemo/),
}

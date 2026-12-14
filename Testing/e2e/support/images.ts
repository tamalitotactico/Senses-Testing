import { createRequire } from "node:module"
import path from "node:path"
import { BACK_APP } from "../../paths"

// Imágenes de prueba generadas al vuelo con el MISMO sharp que usa el backend
// (se toma de Back/node_modules para no duplicar el binario nativo).
const requireFromBack = createRequire(path.join(BACK_APP, "package.json"))
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const sharp: any = requireFromBack("sharp")

/** Ruido pseudoaleatorio determinista: imita el peso real de una foto (no comprime casi nada). */
const noise = (width: number, height: number, channels: number, seed = 7) => {
  const buffer = Buffer.alloc(width * height * channels)
  let x = seed
  for (let i = 0; i < buffer.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    buffer[i] = (x >> 16) & 0xff
  }
  return buffer
}

export async function jpeg(opts: { width: number; height: number; quality?: number; orientation?: number }) {
  let image = sharp(noise(opts.width, opts.height, 3), { raw: { width: opts.width, height: opts.height, channels: 3 } })
  if (opts.orientation) image = image.withMetadata({ orientation: opts.orientation })
  return image.jpeg({ quality: opts.quality ?? 90 }).toBuffer() as Promise<Buffer>
}

export async function pngWithAlpha(width: number, height: number) {
  return sharp(noise(width, height, 4), { raw: { width, height, channels: 4 } }).png().toBuffer() as Promise<Buffer>
}

/** JPEG con GPS/EXIF (simula una foto de celular). */
export async function jpegWithGps(width: number, height: number) {
  return sharp(noise(width, height, 3), { raw: { width, height, channels: 3 } })
    .withExif({ IFD0: { Make: "QA-Phone", Model: "Camara-Prueba" }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "16/1 24/1 0/1" } })
    .jpeg({ quality: 85 })
    .toBuffer() as Promise<Buffer>
}

/** Rellena con ceros hasta `bytes` (los decodificadores JPEG ignoran datos tras el marcador EOI). */
export const padTo = (buffer: Buffer, bytes: number) =>
  bytes > buffer.length ? Buffer.concat([buffer, Buffer.alloc(bytes - buffer.length)]) : buffer

export async function metadataOf(buffer: Buffer) {
  return sharp(buffer).metadata() as Promise<{
    format: string
    width: number
    height: number
    exif?: Buffer
    orientation?: number
    hasAlpha?: boolean
  }>
}

/** PDF mínimo válido, para probar archivos que no son imagen. */
export const MINIMAL_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
)

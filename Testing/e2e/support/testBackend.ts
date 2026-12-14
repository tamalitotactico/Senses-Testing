import { request } from "@playwright/test"
import { BACK_URL } from "../../paths"

// Acceso a los endpoints de inspección del backend de pruebas (ver backend-preload.cjs).

export interface DriveState {
  files: { id: string; name: string; parents: string[] | null; mimeType: string | null; size: number }[]
  permissions: { fileId: string; role?: string; type?: string }[]
}

const call = async <T>(method: "get" | "post", path: string): Promise<{ status: number; body: T; raw: Buffer }> => {
  const ctx = await request.newContext({ baseURL: BACK_URL })
  try {
    const response = await ctx[method](`/__test__/drive-mock${path}`)
    const raw = await response.body()
    let body: unknown = raw
    try {
      body = JSON.parse(raw.toString("utf8"))
    } catch {
      /* binario */
    }
    return { status: response.status(), body: body as T, raw }
  } finally {
    await ctx.dispose()
  }
}

/** Falla con un mensaje claro si el backend en ejecución NO es el backend de pruebas. */
export async function expectTestBackend() {
  const { status } = await call("get", "/health")
  if (status !== 200) {
    throw new Error(
      `El backend en ${BACK_URL} no es el backend de pruebas (falta el Google Drive simulado). ` +
        "Detén el backend que levantaste a mano y vuelve a ejecutar: Playwright lo levanta solo."
    )
  }
}

export const driveState = async () => (await call<DriveState>("get", "/state")).body
export const driveReset = async () => void (await call("post", "/reset"))
export const driveFailNext = async () => void (await call("post", "/fail?on=1"))
export const driveFile = async (id: string) => (await call("get", `/files/${id}`)).raw

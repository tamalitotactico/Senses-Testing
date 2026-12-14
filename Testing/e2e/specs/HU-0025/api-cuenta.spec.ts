import { test, expect, type APIResponse } from "@playwright/test"
import { limpiarUsuariosQA,
  ClienteGoogle,
  GOOGLE_QA_WORKSPACE_DOMAIN,
  MENSAJES,
  actualizarUsuario,
  claims,
  correoInstitucional,
  correoQA,
  expectGoogleBackend,
  filaUsuario,
  firmar,
  nuevoSub,
  usuarioQA,
} from "../../support/googleIdentity"

test.afterAll(limpiarUsuariosQA)

/**
 * Catálogo de Pruebas — HU-0025 · Módulo D: la cuenta Google debe corresponder a un usuario
 * de Senses creado y activo (CA2); vinculación de la cuenta y reglas de dominio.
 *
 * Backend de pruebas con GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS = "unsa.edu.pe".
 */
const mensaje = async (r: APIResponse) => ((await r.json().catch(() => ({}))) as { message?: string }).message

let cliente: ClienteGoogle
test.beforeAll(expectGoogleBackend)
test.beforeEach(async () => {
  cliente = await ClienteGoogle.abrir()
})
test.afterEach(() => cliente.close())

test.describe("HU-0025 — Cuenta de Senses (D)", () => {
  test("TCN-PE-SSO-USR-024 — correo de Google no registrado en Senses: acceso denegado (CA2)", async () => {
    const response = await cliente.ingresarComo(correoQA())
    expect(response.status()).toBe(403)
    expect(await mensaje(response)).toBe(MENSAJES.sinUsuario)
    expect(await cliente.cookie("refreshToken"), "no se crea sesión").toBeUndefined()
  })

  test("TCN-PE-SSO-USR-025 — el correo se compara sin distinguir mayúsculas", async () => {
    const usuario = await usuarioQA()
    const response = await cliente.ingresarComo(usuario.email.toUpperCase().replace("@GMAIL.COM", "@Gmail.com"))
    expect(response.status(), await response.text()).toBe(200)
    expect((await response.json()).user.id).toBe(usuario.id)
  })

  test("TCN-PE-SSO-USR-026 — no se unifican variantes de Gmail (puntos y +alias) con otro usuario", async () => {
    const usuario = await usuarioQA() // qa.hu25.<tag>@gmail.com
    const [local] = usuario.email.split("@")
    for (const variante of [`${local.replace(/\./g, "")}@gmail.com`, `${local}+senses@gmail.com`]) {
      const response = await cliente.ingresarComo(variante)
      expect(response.status(), variante).toBe(403)
      expect(await mensaje(response), variante).toBe(MENSAJES.sinUsuario)
    }
    expect((await filaUsuario(usuario.id)).googleSub).toBeNull()
  })

  test("TCN-PE-SSO-USR-027 — usuario inactivo o sin activar su cuenta: acceso denegado y sin vincular (CA2)", async () => {
    for (const [caso, opciones] of [["inactivo", { active: false }], ["sin activar la cuenta", { verified: false }]] as const) {
      const usuario = await usuarioQA(opciones)
      const response = await cliente.ingresarComo(usuario.email)
      expect(response.status(), caso).toBe(403)
      expect(await mensaje(response), caso).toBe(MENSAJES.inactiva)
      expect((await filaUsuario(usuario.id)).googleSub, caso).toBeNull()
    }
  })

  test("TCN-PE-SSO-USR-028 — tras vincularse, la identidad es la cuenta Google (sub), aunque cambie su correo", async () => {
    const usuario = await usuarioQA()
    const sub = nuevoSub()
    expect((await cliente.ingresarComo(usuario.email, { sub })).status(), "primer ingreso: vincula").toBe(200)
    expect((await filaUsuario(usuario.id)).googleSub).toBe(sub)

    const otroCorreo = await cliente.ingresarComo(correoQA(), { sub })
    expect(otroCorreo.status(), "la cuenta Google cambió su correo").toBe(200)
    expect((await otroCorreo.json()).user.id).toBe(usuario.id)
  })

  test("TCN-PE-SSO-USR-029 — usuario ya vinculado a otra cuenta Google: conflicto y no se reemplaza", async () => {
    const original = nuevoSub()
    const usuario = await usuarioQA({ googleSub: original })
    const response = await cliente.ingresarComo(usuario.email, { sub: nuevoSub() })
    expect(response.status()).toBe(409)
    expect(await mensaje(response)).toBe(MENSAJES.vinculadoOtra)
    expect((await filaUsuario(usuario.id)).googleSub).toBe(original)
  })

  test("TCN-PE-SSO-USR-030 — desactivar a un usuario vinculado le corta el acceso con Google (CA2)", async () => {
    const sub = nuevoSub()
    const usuario = await usuarioQA({ googleSub: sub })
    expect((await cliente.ingresarComo(usuario.email, { sub })).status(), "activo").toBe(200)
    await actualizarUsuario(usuario.id, { isActive: false })
    const response = await cliente.ingresarComo(usuario.email, { sub })
    expect(response.status(), "desactivado").toBe(403)
    expect(await mensaje(response)).toBe(MENSAJES.inactiva)
  })

  test("TCN-PE-SSO-USR-031 — dos usuarios con el mismo correo en distinta capitalización: no elige uno al azar", async () => {
    const email = correoQA()
    const a = await usuarioQA({ email })
    const b = await usuarioQA({ email: email.replace("qa.hu25", "QA.hu25") })
    const response = await cliente.ingresarComo(email)
    expect(response.status()).toBe(403)
    expect((await filaUsuario(a.id)).googleSub).toBeNull()
    expect((await filaUsuario(b.id)).googleSub).toBeNull()
  })

  test("TCN-PE-SSO-USR-032 — ingresos simultáneos: la vinculación no se corrompe", async () => {
    // a) La misma cuenta Google desde dos pestañas: ambas entran.
    const usuario = await usuarioQA()
    const sub = nuevoSub()
    const otro = await ClienteGoogle.abrir()
    try {
      const [d1, d2] = await Promise.all([cliente.desafio(), otro.desafio()])
      const [t1, t2] = await Promise.all([
        firmar(claims(usuario.email, d1.nonce, { sub })),
        firmar(claims(usuario.email, d2.nonce, { sub })),
      ])
      const misma = await Promise.all([cliente.ingresar(t1), otro.ingresar(t2)])
      expect(misma.map((r) => r.status()), "misma cuenta").toEqual([200, 200])
      expect((await filaUsuario(usuario.id)).googleSub).toBe(sub)

      // b) Dos cuentas Google distintas reclamando al mismo usuario a la vez: gana una sola.
      for (let intento = 0; intento < 3; intento++) {
        const disputado = await usuarioQA()
        const subs = [nuevoSub(), nuevoSub()]
        const [e1, e2] = await Promise.all([cliente.desafio(), otro.desafio()])
        const tokens = await Promise.all([
          firmar(claims(disputado.email, e1.nonce, { sub: subs[0] })),
          firmar(claims(disputado.email, e2.nonce, { sub: subs[1] })),
        ])
        const respuestas = await Promise.all([cliente.ingresar(tokens[0]), otro.ingresar(tokens[1])])
        const estados = respuestas.map((r) => r.status())
        expect([...estados].sort(), `intento ${intento + 1}: ${estados}`).toEqual([200, 409])
        const ganador = subs[estados.indexOf(200)]
        expect((await filaUsuario(disputado.id)).googleSub, "queda la cuenta que ganó").toBe(ganador)
      }
    } finally {
      await otro.close()
    }
  })
})

test.describe("HU-0025 — Dominios permitidos (D)", () => {
  test("TCN-PE-SSO-USR-033 — solo Gmail o institucional: otros proveedores se rechazan aunque el usuario exista", async () => {
    for (const domain of ["outlook.com", "hotmail.com", "yahoo.es", "googlemail.com", "gmail.com.pe"]) {
      const usuario = await usuarioQA({ email: correoQA(domain) })
      const response = await cliente.ingresarComo(usuario.email, { hd: undefined })
      expect(response.status(), domain).toBe(401)
      expect(await mensaje(response), domain).toBe(MENSAJES.dominio)
    }
  })

  test(`TCN-PE-SSO-USR-034 — cuenta institucional autorizada (@${GOOGLE_QA_WORKSPACE_DOMAIN}) certificada por Google`, async () => {
    const usuario = await usuarioQA({ email: correoInstitucional() })
    const response = await cliente.ingresarComo(usuario.email) // hd = unsa.edu.pe
    expect(response.status(), await response.text()).toBe(200)

    const mayusculas = await usuarioQA({ email: correoInstitucional() })
    const hdMayus = await cliente.ingresarComo(mayusculas.email, { hd: GOOGLE_QA_WORKSPACE_DOMAIN.toUpperCase() })
    expect(hdMayus.status(), "hd en mayúsculas").toBe(200)
  })

  test("TCN-PE-SSO-USR-035 — correo institucional sin certificación de Google (hd ausente o distinto)", async () => {
    const usuario = await usuarioQA({ email: correoInstitucional() })
    for (const [caso, hd] of [["sin hd (cuenta Google personal con ese correo)", undefined], ["hd de otro dominio", "ucsm.edu.pe"]] as const) {
      const response = await cliente.ingresarComo(usuario.email, { hd })
      expect(response.status(), caso).toBe(401)
      expect(await mensaje(response), caso).toBe(MENSAJES.dominio)
    }
    expect((await filaUsuario(usuario.id)).googleSub).toBeNull()
  })

  test("TCN-PE-SSO-USR-036 — dominios .edu.pe no autorizados, subdominios y dominios parecidos", async () => {
    for (const domain of ["ucsm.edu.pe", `posgrado.${GOOGLE_QA_WORKSPACE_DOMAIN}`, `${GOOGLE_QA_WORKSPACE_DOMAIN}.evil.com`, `x${GOOGLE_QA_WORKSPACE_DOMAIN}`]) {
      const usuario = await usuarioQA({ email: correoQA(domain) })
      const response = await cliente.ingresarComo(usuario.email, { hd: domain })
      expect(response.status(), domain).toBe(401)
      expect(await mensaje(response), domain).toBe(MENSAJES.dominio)
    }
  })
})

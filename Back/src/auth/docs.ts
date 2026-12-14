import {
  jsonBody,
  jsonResponse,
  objectSchema,
  pathParam,
  publicEndpoint,
  ref,
  stringSchema,
  uuidSchema,
  type SwaggerModuleDoc,
} from "../swagger/helpers";

const tag = "Auth";

const roleNames = ["ADMIN", "ADMISSION", "PSYCHOLOGIST", "INTERNAL", "CASHIER", "HR"];
const roleExample = { id: "e72e0262-9dcf-4466-acae-ef2dd6ab82d5", name: "INTERNAL" };
const userExample = {
  id: "11111111-1111-4111-8111-111111111111",
  firstName: "Usuario", lastName: "Ejemplo", dni: "99000001",
  email: "usuario@gmail.com", isActive: true, isEmailVerified: true,
  csp: null, psychologistId: null,
  createdAt: "2026-11-01T12:00:00.000Z", updatedAt: "2026-11-01T12:00:00.000Z",
  roles: [{ role: roleExample }],
};
const originParameter = {
  name: "Origin", in: "header" as const, required: true,
  description: "Origen permitido en CORS_ORIGINS.",
  schema: { type: "string", example: "http://localhost:5173" },
};
const errorResponse = (description: string, message: string) => ({
  description,
  content: { "application/json": {
    schema: ref("AuthFailure"), example: { status: "error", message },
  } },
});
const refreshCookieHeader = {
  description: "Cookie refreshToken; HttpOnly; Path=/; Max-Age=604800 (7 días). Desarrollo: SameSite=Lax. Producción: Secure; SameSite=None. El navegador la administra; no viene en el JSON.",
  schema: { type: "string", example: "refreshToken=<jwt-refresh>; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax" },
};
const rateLimitResponse = {
  description: "Límite compartido: 60 solicitudes por IP cada 15 minutos entre /auth/google/nonce y /auth/google.",
  headers: { "Retry-After": { description: "Segundos hasta el próximo intento.", schema: { type: "integer" } } },
  content: { "text/plain": { schema: { type: "string" }, example: "Too many requests, please try again later." } },
};
const loginSuccessResponse = {
  ...jsonResponse("Sesión iniciada; JWT de acceso válido durante 1 hora.", ref("AuthLoginResponse")),
  headers: { "Set-Cookie": refreshCookieHeader },
};

export const authDocs: SwaggerModuleDoc = {
  tag,
  endpoints: [
    publicEndpoint("post", "/auth/google/nonce", tag, "Obtener desafío de Google", {
      params: [originParameter],
      requestBody: jsonBody("GoogleNonceRequest"),
      responses: {
        "200": {
          ...jsonResponse("Desafío creado.", ref("GoogleNonceResponse")),
          headers: {
            "Set-Cookie": { description: "googleLoginNonce firmado; HttpOnly; Path=/auth/google; Max-Age=600. SameSite=Lax en desarrollo; SameSite=None y Secure en producción.", schema: { type: "string", example: "googleLoginNonce=<desafio-firmado>; Max-Age=600; Path=/auth/google; HttpOnly; SameSite=Lax" } },
            "Cache-Control": { schema: { type: "string", example: "no-store" } },
          },
        },
        "400": errorResponse("JSON malformado.", "JSON invalido en el cuerpo de la solicitud"),
        "403": errorResponse("Origin ausente o no permitido.", "Origen no permitido para iniciar sesión con Google"),
        "415": errorResponse("Content-Type distinto de application/json.", "Se requiere Content-Type application/json"),
        "429": rateLimitResponse,
        "503": errorResponse("Falta configuración de Google o de firma del desafío.", "El inicio de sesión con Google no está configurado"),
        "500": errorResponse("Error interno.", "Error interno del servidor"),
      },
    }),
    publicEndpoint("post", "/auth/google", tag, "Ingresar con Google", {
      params: [originParameter],
      requestBody: jsonBody("GoogleLoginRequest"),
      responses: {
        "200": {
          ...loginSuccessResponse,
          headers: {
            "Set-Cookie": { ...refreshCookieHeader, description: `${refreshCookieHeader.description} Además se elimina googleLoginNonce mediante otro encabezado Set-Cookie.` },
            "Cache-Control": { schema: { type: "string", example: "no-store" } },
          },
        },
        "400": errorResponse("credential ausente, vacío, demasiado largo, JSON inválido o campos adicionales.", "Error de validación"),
        "401": errorResponse("Credencial o desafío inválido/vencido; correo no verificado o dominio institucional .edu.pe no autorizado.", "Reinicia el inicio de sesión con Google"),
        "403": errorResponse("Origen o cuenta local no habilitados.", "Esta cuenta Google no tiene un usuario habilitado en Senses"),
        "409": errorResponse("Conflicto de vinculación.", "El usuario ya está vinculado a otra cuenta de Google"),
        "415": errorResponse("Se requiere JSON.", "Se requiere Content-Type application/json"),
        "429": rateLimitResponse,
        "503": errorResponse("Google no configurado.", "El inicio de sesión con Google no está configurado"),
        "500": errorResponse("Error interno.", "Error interno del servidor"),
      },
    }),
    publicEndpoint("post", "/auth/login", tag, "Ingresar con correo y contraseña", {
      requestBody: jsonBody("LoginRequest"),
      responses: {
        "200": loginSuccessResponse,
        "400": errorResponse("Credenciales con formato inválido.", "Error de validación"),
        "401": errorResponse("Contraseña incorrecta.", "Contraseña incorrecta"),
        "403": errorResponse("Cuenta local inactiva o no verificada.", "La cuenta no está activa o verificada"),
        "404": errorResponse("Correo no registrado.", "El usuario no existe"),
        "500": errorResponse("Error interno.", "Error interno del servidor"),
      },
    }),
    publicEndpoint("post", "/auth/logout", tag, "Cerrar sesión", {
      responses: {
        "204": { description: "Cookie eliminada. Sin cuerpo de respuesta.", headers: { "Set-Cookie": { description: "Elimina refreshToken con Path=/ y las opciones de entorno originales.", schema: { type: "string", example: "refreshToken=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax" } } } },
      },
    }),
    publicEndpoint("post", "/auth/refresh-token", tag, "Restaurar o renovar la sesión de Senses", {
      responses: {
        "200": jsonResponse("Access token renovado por 1 hora.", ref("AuthRefreshResponse")),
        "401": errorResponse("Cookie ausente/vencida/inválida o cuenta no autorizada.", "Invalid refresh token"),
        "403": errorResponse("El rol seleccionado ya no pertenece al usuario.", "El rol seleccionado ya no pertenece al usuario"),
        "500": errorResponse("Error interno.", "Error interno del servidor"),
      },
    }),
    publicEndpoint(
      "post",
      "/auth/select-role-location",
      tag,
      "Seleccionar rol de la sesión",
      {
        requestBody: jsonBody("SelectRoleRequest"),
        responses: {
          "200": { ...jsonResponse("Rol seleccionado.", ref("AuthSelectedRoleResponse")), headers: { "Set-Cookie": refreshCookieHeader } },
          "401": errorResponse("Cookie ausente o cuenta no autorizada.", "No refresh token provided"),
          "403": errorResponse("El rol solicitado no pertenece al usuario.", "El rol seleccionado no pertenece al usuario"),
          "500": errorResponse("Error interno o token malformado/vencido.", "Error interno del servidor"),
        },
      }
    ),
    publicEndpoint(
      "get",
      "/auth/validate-activation/{token}",
      tag,
      "Validate account activation token",
      { params: [pathParam("token", stringSchema())] }
    ),
    publicEndpoint("post", "/auth/activate-account", tag, "Activate account", {
      requestBody: jsonBody("TokenPasswordRequest"),
    }),
    publicEndpoint(
      "post",
      "/auth/request-password-reset",
      tag,
      "Request password reset email",
      { requestBody: jsonBody("EmailRequest") }
    ),
    publicEndpoint(
      "get",
      "/auth/validate-reset-token/{token}",
      tag,
      "Validate password reset token",
      { params: [pathParam("token", stringSchema())] }
    ),
    publicEndpoint("post", "/auth/reset-password", tag, "Reset password", {
      requestBody: jsonBody("TokenPasswordRequest"),
    }),
  ],
  schemas: {
    GoogleNonceRequest: { ...objectSchema({}), example: {}, description: "Cuerpo JSON vacío recomendado; el controlador no utiliza sus campos." },
    GoogleNonceResponse: {
      ...objectSchema({ nonce: { type: "string", minLength: 64, maxLength: 64, pattern: "^[a-f0-9]{64}$", description: "Desafío válido por 10 minutos, asociado a googleLoginNonce." } }, ["nonce"]),
      example: { nonce: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" },
    },
    GoogleLoginRequest: {
      ...objectSchema({ credential: { type: "string", minLength: 1, maxLength: 16384, description: "ID token de Google con el nonce del backend." } }, ["credential"]),
      additionalProperties: false, example: { credential: "<id-token-de-google-del-callback>" },
    },
    AuthRole: objectSchema({ id: uuidSchema(), name: { type: "string", enum: roleNames } }, ["id", "name"]),
    AuthSessionUser: {
      ...objectSchema({
        id: uuidSchema(), firstName: stringSchema(), lastName: stringSchema(), dni: stringSchema(),
        email: { type: "string", format: "email" }, isActive: { type: "boolean" }, isEmailVerified: { type: "boolean" },
        csp: { type: "string", nullable: true }, psychologistId: { type: "string", format: "uuid", nullable: true },
        createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" },
        roles: { type: "array", description: "Roles asignados al usuario.", items: objectSchema({ role: ref("AuthRole") }, ["role"]) },
      }, ["id", "email", "isActive", "isEmailVerified", "roles"]),
      description: "Usuario y roles actuales.",
      example: userExample,
    },
    AuthLoginResponse: {
      ...objectSchema({ user: ref("AuthSessionUser"), token: stringSchema("JWT access de Senses. Vigencia: 1 hora. Inicialmente sin roleId explícito.") }, ["user", "token"]),
      example: { user: userExample, token: "<jwt-access-de-senses>" },
    },
    AuthSelectedRoleResponse: {
      ...objectSchema({ accessToken: stringSchema("Nuevo JWT de Senses con el roleId seleccionado."), roleSelected: { type: "string", enum: roleNames } }, ["accessToken", "roleSelected"]),
      example: { accessToken: "<jwt-access-con-rol>", roleSelected: "INTERNAL" },
    },
    AuthRefreshResponse: {
      ...objectSchema({ accessToken: stringSchema("JWT access renovado de Senses."), roleSelected: { type: "string", enum: roleNames, description: "Se omite cuando la sesión no tiene un rol seleccionado explícitamente." }, user: ref("AuthSessionUser") }, ["accessToken", "user"]),
      example: { accessToken: "<jwt-access-renovado>", roleSelected: "INTERNAL", user: userExample },
    },
    AuthFailure: {
      ...objectSchema({ status: { type: "string", enum: ["error"] }, message: stringSchema("Mensaje para mostrar al usuario. En desarrollo pueden agregarse statusCode, errors, path, timestamp y stack.") }, ["status", "message"]),
    },
    LoginRequest: {
      ...objectSchema(
        {
          email: stringSchema(),
          password: stringSchema("Minimum 6 characters"),
        },
        ["email", "password"]
      ),
      example: {
        email: "admin@gmail.com",
        password: "sensespass",
      },
    },
    SelectRoleRequest: {
      ...objectSchema({ roleId: uuidSchema() }, ["roleId"]),
      example: {
        roleId: "cb10173f-d8dc-443d-8686-f21abda08cc5",
      },
    },
    EmailRequest: {
      ...objectSchema({ email: stringSchema() }, ["email"]),
      example: {
        email: "no-registrado@example.com",
      },
    },
    TokenPasswordRequest: {
      ...objectSchema(
        {
          token: stringSchema(),
          password: stringSchema("Minimum 6 characters"),
        },
        ["token", "password"]
      ),
      example: {
        token: "token-provided-by-email",
        password: "sensespass",
      },
    },
  },
};

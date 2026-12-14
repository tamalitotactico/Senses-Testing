import { arrayOf, booleanSchema, integerSchema, jsonResponse, objectSchema, paginationParams, pathParam, queryParam, secureEndpoint, stringSchema, uuidSchema, type SwaggerModuleDoc } from "../../swagger/helpers";

const tag = "User Lookups";
const responses = {
  "200": jsonResponse("Consulta operativa", objectSchema({})),
  "401": { $ref: "#/components/responses/Unauthorized" },
  "403": jsonResponse("El rol efectivo no tiene acceso", objectSchema({ message: stringSchema() })),
  "404": { $ref: "#/components/responses/NotFound" },
};

export const userLookupDocs: SwaggerModuleDoc = {
  tag,
  endpoints: [
    secureEndpoint("get", "/api/v1/users", tag, "Listar y buscar usuarios para administración", {
      description: "**Acceso:** ADMIN y HR (rol efectivo).\n\nBusca por prefijo de DNI. Devuelve los campos de la tabla y del filtro por profesional: ID, nombres, estado y nombres de roles. La ficha del usuario se consulta por separado mediante GET /api/v1/users/{id}.",
      params: [...paginationParams(), queryParam("search", stringSchema(), false)],
      responses: {
        ...responses,
        "200": jsonResponse("Usuarios paginados", objectSchema({
          currentPage: integerSchema(),
          totalPages: integerSchema(undefined, 0),
          users: arrayOf(objectSchema({
            id: uuidSchema(), firstName: stringSchema(), lastName: stringSchema(), isActive: booleanSchema(),
            roles: arrayOf(objectSchema({ role: objectSchema({ name: stringSchema() }) })),
          })),
        })),
      },
    }),
    secureEndpoint("get", "/api/v1/users/psychologist/{id}/scheduling", tag, "Consultar nombre y horario del profesional", {
      description: "**Acceso:** ADMIN y ADMISSION pueden consultar profesionales; PSYCHOLOGIST e INTERNAL solo su propio ID.\n\nSe comprueba el rol efectivo y la pertenencia del recurso. Devuelve nombre y horario con consultorio/sede; excluye documentos del personal y datos de la cuenta.",
      params: [pathParam("id", uuidSchema(), "ID del profesional")],
      responses: { ...responses, "200": jsonResponse("Profesional y horario", objectSchema({ id: uuidSchema(), firstName: stringSchema(), lastName: stringSchema(), workSchedule: arrayOf(objectSchema({})) })) },
    }),
    secureEndpoint("get", "/api/v1/users/psychologist/search", tag, "Buscar profesionales por nombre", {
      description: "**Acceso:** ADMIN, ADMISSION y HR (rol efectivo).\n\nDevuelve únicamente ID, nombres, DNI y nombres de los roles clínicos (PSYCHOLOGIST e INTERNAL). La búsqueda no consulta ni devuelve horarios para ningún rol. El horario del profesional seleccionado se obtiene mediante GET /api/v1/users/psychologist/{id}/scheduling, con sus propias reglas de acceso. Excluye otras asignaciones de roles y datos de cuenta.",
      params: [queryParam("searchQuery", stringSchema(), false)], responses,
    }),
    secureEndpoint("get", "/api/v1/users/all-psychologist", tag, "Listar profesionales para selección y filtros", {
      description: "**Acceso:** ADMIN, ADMISSION y CASHIER (rol efectivo).\n\nCaja recibe únicamente ID y nombres; search busca por nombre o apellido, sin consultar DNI. ADMIN y ADMISSION conservan la búsqueda por prefijo de DNI y reciben además email e isActive para la lista de horarios.",
      params: [queryParam("search", stringSchema(), false)],
      responses,
    }),
  ],
};

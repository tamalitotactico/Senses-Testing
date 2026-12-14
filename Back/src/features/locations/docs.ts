import { arrayOf, booleanSchema, integerSchema, jsonResponse, objectSchema, paginationParams, pathParam, queryParam, secureEndpoint, stringSchema, uuidSchema, type SwaggerModuleDoc } from "../../swagger/helpers";

const tag = "Selector Catalogs";
const option = objectSchema({ id: uuidSchema(), name: stringSchema() });
const regionOption = objectSchema({ id: stringSchema(), name: stringSchema() });
const responses = {
  "401": { $ref: "#/components/responses/Unauthorized" },
  "403": jsonResponse("El rol efectivo no tiene acceso", objectSchema({ message: stringSchema() })),
};

export const selectorCatalogDocs: SwaggerModuleDoc = {
  tag,
  endpoints: [
    secureEndpoint("get", "/api/v1/locations", tag, "Listar sedes para tabla y filtros", {
      description: "**Acceso:** ADMIN, ADMISSION, PSYCHOLOGIST e INTERNAL. Devuelve ID, nombre y estado. El formulario consulta la dirección y el distrito mediante GET /api/v1/locations/{id}.",
      params: paginationParams(),
      responses: { ...responses, "200": jsonResponse("Sedes paginadas", objectSchema({
        currentPage: integerSchema(), totalPages: integerSchema(undefined, 0),
        locations: arrayOf(objectSchema({ id: uuidSchema(), name: stringSchema(), isActive: booleanSchema() })),
      })) },
    }),
    secureEndpoint("get", "/api/v1/offices", tag, "Listar y buscar consultorios", {
      description: "**Acceso:** ADMIN, ADMISSION, PSYCHOLOGIST e INTERNAL. Devuelve las columnas de la tabla de consultorios y horarios: ID, nombre, tipo, estado y nombre de sede. Los datos del formulario se consultan mediante GET /api/v1/offices/{id}.",
      params: [...paginationParams(), queryParam("search", stringSchema()), queryParam("locationId", uuidSchema())],
      responses: { ...responses, "200": jsonResponse("Consultorios paginados", objectSchema({
        currentPage: integerSchema(), totalPages: integerSchema(undefined, 0),
        offices: arrayOf(objectSchema({ id: uuidSchema(), name: stringSchema(), type: stringSchema(), isActive: booleanSchema(), location: objectSchema({ name: stringSchema() }) })),
      })) },
    }),
    secureEndpoint("get", "/api/v1/regions", tag, "Opciones de región", {
      description: "Requiere autenticación. Devuelve únicamente ID y nombre de cada región; las provincias se consultan al seleccionar una región.",
      responses: { ...responses, "200": jsonResponse("Regiones", arrayOf(regionOption)) },
    }),
    secureEndpoint("get", "/api/v1/provinces/region/{id}", tag, "Opciones de provincia por región", {
      description: "Requiere autenticación. Devuelve únicamente ID y nombre de cada provincia de la región seleccionada.",
      params: [pathParam("id", stringSchema(), "ID de la región")],
      responses: { ...responses, "200": jsonResponse("Provincias", arrayOf(option)) },
    }),
    secureEndpoint("get", "/api/v1/provinces/{id}", tag, "Opciones de distrito de una provincia", {
      description: "Requiere autenticación. El formulario de sedes usa esta consulta para cargar los distritos de la provincia seleccionada. Devuelve districts con ID y nombre; devuelve null si la provincia no existe.",
      params: [pathParam("id", uuidSchema(), "ID de la provincia")],
      responses: { ...responses, "200": jsonResponse("Distritos de la provincia", { ...objectSchema({ districts: arrayOf(option) }), nullable: true }) },
    }),
  ],
};

import {
  arrayOf,
  dateTimeSchema,
  enumSchema,
  integerSchema,
  jsonBody,
  jsonResponse,
  objectSchema,
  paginationParams,
  pathParam,
  queryParam,
  ref,
  secureEndpoint,
  stringSchema,
  uuidSchema,
  type SwaggerModuleDoc,
} from "../../swagger/helpers";

const tag = "Appointments";

const appointmentStatus = enumSchema([
  "PENDING",
  "CANCELED",
  "DONE",
  "IN_PROGRESS",
]);

const appointmentType = enumSchema(["PARTICULAR", "SOCIAL"]);

const nullableString = (description?: string) => ({
  ...stringSchema(description),
  nullable: true,
});

const dateRangeParams = () => [
  queryParam("from", dateTimeSchema("Start date/time filter"), false),
  queryParam("to", dateTimeSchema("End date/time filter"), false),
  ...paginationParams(),
];

const calendarDateRangeParams = () => [
  queryParam(
    "from",
    {
      ...dateTimeSchema("Inclusive lower bound for appointments that overlap the visible calendar range"),
      example: "2026-07-01T00:00:00-05:00",
    },
    false
  ),
  queryParam(
    "to",
    {
      ...dateTimeSchema("Exclusive upper bound for appointments that overlap the visible calendar range"),
      example: "2026-08-01T00:00:00-05:00",
    },
    false
  ),
];

const appointmentEventRangeResponse = {
  description: "Appointment events for the requested calendar range",
  content: {
    "application/json": {
      schema: arrayOf(ref("AppointmentEvent")),
      examples: {
        dayRange: {
          summary: "Day view",
          description:
            "Use from as the start of the selected day and to as the start of the next day.",
          value: [
            {
              title: "Demo calendario - Mateo Vargas - Sesion 9",
              startDate: "2026-06-23T15:00:00.000Z",
              endDate: "2026-06-23T16:00:00.000Z",
              resource: {
                id: "04e880ba-e1aa-49b8-8ea3-37f9d5c3c3f4",
                officeName: "Consultorio 202",
                psychologistName: "Psychologist User",
                patientName: "Mateo Vargas",
                status: "PENDING",
                type: "PARTICULAR",
              },
            },
          ],
        },
        weekRange: {
          summary: "Week view",
          description:
            "Use from as the beginning of the week and to as the beginning of the next week.",
          value: [
            {
              title: "Demo calendario - Valeria Quispe - Sesion 6",
              startDate: "2026-06-26T17:00:00.000Z",
              endDate: "2026-06-26T18:00:00.000Z",
              resource: {
                id: "6b9e0511-7b8e-41bb-bf41-debfda417065",
                officeName: "Consultorio 202",
                psychologistName: "Psychologist User",
                patientName: "Valeria Quispe",
                status: "PENDING",
                type: "PARTICULAR",
              },
            },
          ],
        },
        monthRange: {
          summary: "Month view",
          description:
            "Use from as the first day of the month and to as the first day of the next month.",
          value: [
            {
              title: "Demo calendario - Camila Rojas - Sesion 9",
              startDate: "2026-07-06T19:00:00.000Z",
              endDate: "2026-07-06T20:00:00.000Z",
              resource: {
                id: "68392893-ccf6-44a9-baab-ab086b5d0f61",
                officeName: "Consultorio 102",
                psychologistName: "Psychologist User",
                patientName: "Camila Rojas",
                status: "PENDING",
                type: "PARTICULAR",
              },
            },
          ],
        },
        yearRange: {
          summary: "Year view",
          description:
            "Use from as January 1st and to as January 1st of the following year.",
          value: [
            {
              title: "Demo calendario - Sebastian Mamani - Sesion 3",
              startDate: "2026-09-22T15:00:00.000Z",
              endDate: "2026-09-22T16:00:00.000Z",
              resource: {
                id: "dd184555-4bd6-49be-8668-aeb253d15f34",
                officeName: "Consultorio 202",
                psychologistName: "Psychologist User",
                patientName: "Sebastian Mamani",
                status: "PENDING",
                type: "PARTICULAR",
              },
            },
          ],
        },
      },
    },
  },
};

const appointmentCreateExample = {
  startDate: "2026-06-23T21:00:00.000Z",
  endDate: "2026-06-23T22:00:00.000Z",
  reason: "Consulta inicial",
  status: "PENDING",
  officeId: "11111111-1111-4111-8111-111111111111",
  psychologistId: "22222222-2222-4222-8222-222222222222",
  patientId: "33333333-3333-4333-8333-333333333333",
  type: "PARTICULAR",
};

const appointmentBulkCreateExample = {
  reason: "Bloque semanal Swagger",
  status: "PENDING",
  officeId: "866911fb-d0bc-414c-9d2c-d4a2ff8ec6ab",
  psychologistId: "08a186d7-8fbe-411b-bc5d-2fbf48feaecb",
  patientId: "7afa4811-1395-4b19-ba09-8f162e14b3c2",
  type: "PARTICULAR",
  appointments: [
    {
      startDate: "2026-12-15T18:00:00.000Z",
      endDate: "2026-12-15T19:00:00.000Z",
    },
    {
      startDate: "2026-12-22T18:00:00.000Z",
      endDate: "2026-12-22T19:00:00.000Z",
    },
    {
      startDate: "2026-12-29T18:00:00.000Z",
      endDate: "2026-12-29T19:00:00.000Z",
    },
  ],
};

const appointmentBulkJsonBody = {
  required: true,
  content: {
    "application/json": {
      schema: ref("AppointmentBulkCreateRequest"),
      example: appointmentBulkCreateExample,
    },
  },
};

const createAppointmentDescription =
  "Creates one appointment and validates patient, psychologist role, active office, " +
  "psychologist schedule conflicts, office conflicts and active employee leaves. " +
  "Seed test flow: login with psychologist@gmail.com / sensespass, get the psychologist id " +
  "from GET /api/v1/users/psychologist/search?searchQuery=Psychologist, get an existing " +
  "patient from GET /api/v1/patients?dni=11111111, get an office from " +
  "GET /api/v1/offices/search-all, then replace the UUIDs in the request example.";

const createBulkAppointmentDescription =
  "Creates multiple future appointments with the same patient, psychologist, office, reason, status and type. " +
  "Only startDate and endDate vary per appointment. The operation is transactional: if one appointment has invalid dates, " +
  "conflicts with the psychologist, conflicts with the office, or overlaps an active employee leave, no appointments are saved. " +
  "The Swagger example uses seed data: psychologist@gmail.com, DNI 11111111 and Consultorio 101. If the example was already executed once, change the dates to another future free slot.";

export const appointmentDocs: SwaggerModuleDoc = {
  tag,
  endpoints: [
    secureEndpoint("get", "/api/v1/appointments", tag, "List appointments", {
      description:
        "Returns paginated appointment rows for table views. The optional search parameter filters by patient DNI.",
      params: [
        ...paginationParams(),
        queryParam(
          "search",
          stringSchema("Patient DNI fragment used by the current service filter"),
          false
        ),
      ],
      responses: {
        "200": jsonResponse("Paginated appointments", ref("AppointmentPageResponse")),
        "401": { $ref: "#/components/responses/Unauthorized" },
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("get", "/api/v1/appointments/by_date", tag, "List active appointments by date", {
      description:
        "Returns PENDING and IN_PROGRESS appointments ordered by startDate. Intended for calendar/list filters by date range.",
      params: dateRangeParams(),
      responses: {
        "200": jsonResponse(
          "Appointments filtered by date",
          ref("AppointmentByDatePageResponse")
        ),
        "401": { $ref: "#/components/responses/Unauthorized" },
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("get", "/api/v1/appointments/{id}", tag, "Get appointment by id", {
      params: [pathParam("id", uuidSchema("Appointment id"))],
      responses: {
        "200": jsonResponse("Appointment detail", ref("AppointmentDetail")),
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("post", "/api/v1/appointments", tag, "Create appointment", {
      description: createAppointmentDescription,
      requestBody: jsonBody("AppointmentCreateRequest"),
      responses: {
        "201": jsonResponse("Appointment created", ref("AppointmentMutationResponse")),
        "400": { $ref: "#/components/responses/BadRequest" },
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "409": jsonResponse("Schedule, office or employee leave conflict", ref("ErrorResponse")),
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("post", "/api/v1/appointments/bulk", tag, "Create appointment block", {
      description: createBulkAppointmentDescription,
      requestBody: appointmentBulkJsonBody,
      responses: {
        "201": jsonResponse(
          "Appointment block created",
          ref("AppointmentBulkMutationResponse")
        ),
        "400": { $ref: "#/components/responses/BadRequest" },
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "409": jsonResponse("Schedule, office or employee leave conflict", ref("ErrorResponse")),
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("put", "/api/v1/appointments/{id}", tag, "Update appointment", {
      description:
        "Updates a non-canceled appointment. If date, office, patient or psychologist changes, the service revalidates conflicts.",
      params: [pathParam("id", uuidSchema("Appointment id"))],
      requestBody: jsonBody("AppointmentUpdateRequest"),
      responses: {
        "200": jsonResponse("Appointment updated", ref("AppointmentMutationResponse")),
        "400": { $ref: "#/components/responses/BadRequest" },
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "409": jsonResponse("Schedule, office or employee leave conflict", ref("ErrorResponse")),
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("put", "/api/v1/appointments/status/{id}", tag, "Update appointment status", {
      params: [pathParam("id", uuidSchema("Appointment id"))],
      requestBody: jsonBody("AppointmentStatusUpdateRequest"),
      responses: {
        "200": jsonResponse("Appointment status updated", ref("AppointmentStatusUpdateResponse")),
        "400": { $ref: "#/components/responses/BadRequest" },
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("get", "/api/v1/appointments/patient/{id}", tag, "Get appointments by patient", {
      description:
        "Returns calendar-ready appointments for one patient. Use optional from/to query params to load past or future appointments in a visible calendar range. The range uses overlap logic: appointments are included when startDate < to and endDate > from. If from/to are omitted, all appointments for the patient are returned.",
      params: [
        pathParam("id", uuidSchema("Patient id")),
        ...calendarDateRangeParams(),
      ],
      responses: {
        "200": appointmentEventRangeResponse,
        "400": { $ref: "#/components/responses/BadRequest" },
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint(
      "get",
      "/api/v1/appointments/psychologist/{id}",
      tag,
      "Get appointments by psychologist",
      {
        description:
          "Returns calendar-ready appointments for one psychologist. Use optional from/to query params to load the currently visible calendar range. The range uses overlap logic: appointments are included when startDate < to and endDate > from. If from/to are omitted, all appointments for the psychologist are returned. Current route protection only requires a valid Bearer token.",
        params: [
          pathParam("id", uuidSchema("Psychologist user id")),
          ...calendarDateRangeParams(),
        ],
        responses: {
          "200": appointmentEventRangeResponse,
          "400": { $ref: "#/components/responses/BadRequest" },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "404": { $ref: "#/components/responses/NotFound" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      }
    ),
    secureEndpoint("get", "/api/v1/appointments/office/{id}", tag, "Get appointments by office", {
      description:
        "Returns calendar-ready appointments for one office. Use optional from/to query params to load past or future appointments in a visible calendar range. The range uses overlap logic: appointments are included when startDate < to and endDate > from. If from/to are omitted, all appointments for the office are returned.",
      params: [
        pathParam("id", uuidSchema("Office id")),
        ...calendarDateRangeParams(),
      ],
      responses: {
        "200": appointmentEventRangeResponse,
        "400": { $ref: "#/components/responses/BadRequest" },
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
    secureEndpoint("get", "/api/v1/appointments/list/{id}", tag, "List active appointments by psychologist", {
      description:
        "Returns PENDING and IN_PROGRESS appointments for one psychologist. Use optional from/to query params to filter the compact agenda by date range. Useful for compact agenda views.",
      params: [pathParam("id", uuidSchema("Psychologist user id")), ...dateRangeParams()],
      responses: {
        "200": jsonResponse(
          "Psychologist appointment list",
          ref("AppointmentListPageResponse")
        ),
        "401": { $ref: "#/components/responses/Unauthorized" },
        "404": { $ref: "#/components/responses/NotFound" },
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
  ],
  schemas: {
    AppointmentCreateRequest: {
      ...objectSchema(
        {
          startDate: dateTimeSchema("Appointment start date/time"),
          endDate: dateTimeSchema("Appointment end date/time"),
          reason: stringSchema("Reason or appointment title"),
          status: appointmentStatus,
          officeId: uuidSchema("Active office id"),
          psychologistId: uuidSchema("Active user id with PSYCHOLOGIST role"),
          patientId: uuidSchema("Active patient id"),
          type: appointmentType,
        },
        ["startDate", "endDate", "reason", "officeId", "psychologistId", "patientId"]
      ),
      example: appointmentCreateExample,
    },
    AppointmentBulkDateInput: objectSchema(
      {
        startDate: dateTimeSchema("Appointment start date/time"),
        endDate: dateTimeSchema("Appointment end date/time"),
      },
      ["startDate", "endDate"]
    ),
    AppointmentBulkCreateRequest: {
      ...objectSchema(
        {
          reason: stringSchema("Reason or appointment title shared by all appointments"),
          status: appointmentStatus,
          officeId: uuidSchema("Active office id shared by all appointments"),
          psychologistId: uuidSchema("Active user id with PSYCHOLOGIST role"),
          patientId: uuidSchema("Active patient id shared by all appointments"),
          type: appointmentType,
          appointments: arrayOf(ref("AppointmentBulkDateInput")),
        },
        ["reason", "officeId", "psychologistId", "patientId", "appointments"]
      ),
      example: appointmentBulkCreateExample,
    },
    AppointmentUpdateRequest: {
      ...objectSchema({
        startDate: dateTimeSchema("Appointment start date/time"),
        endDate: dateTimeSchema("Appointment end date/time"),
        reason: stringSchema("Reason or appointment title"),
        status: appointmentStatus,
        officeId: uuidSchema("Active office id"),
        psychologistId: uuidSchema("Active user id with PSYCHOLOGIST role"),
        patientId: uuidSchema("Active patient id"),
      }),
      example: {
        startDate: "2026-06-24T21:00:00.000Z",
        endDate: "2026-06-24T22:00:00.000Z",
        reason: "Reprogramacion de consulta",
        officeId: "11111111-1111-4111-8111-111111111111",
      },
    },
    AppointmentStatusUpdateRequest: {
      ...objectSchema({ status: appointmentStatus }, ["status"]),
      example: { status: "CANCELED" },
    },
    AppointmentPerson: objectSchema({
      id: uuidSchema(),
      firstName: stringSchema(),
      lastName: stringSchema(),
      dni: stringSchema(),
    }),
    AppointmentOfficeLocation: objectSchema({
      id: uuidSchema(),
      name: stringSchema(),
      address: stringSchema(),
    }),
    AppointmentOffice: objectSchema({
      id: uuidSchema(),
      name: stringSchema(),
      type: stringSchema(),
      capacity: integerSchema(undefined, 0),
      location: ref("AppointmentOfficeLocation"),
    }),
    AppointmentDetail: objectSchema({
      id: uuidSchema(),
      startDate: dateTimeSchema(),
      endDate: dateTimeSchema(),
      reason: stringSchema(),
      status: appointmentStatus,
      type: appointmentType,
      patient: ref("AppointmentPerson"),
      user: ref("AppointmentPerson"),
      office: ref("AppointmentOffice"),
      createdAt: dateTimeSchema(),
      updatedAt: dateTimeSchema(),
    }),
    AppointmentMutationResponse: objectSchema({
      id: uuidSchema(),
      startDate: dateTimeSchema(),
      endDate: dateTimeSchema(),
      reason: stringSchema(),
      status: appointmentStatus,
      type: appointmentType,
      patient: ref("AppointmentPerson"),
      user: ref("AppointmentPerson"),
      office: objectSchema({
        id: uuidSchema(),
        name: stringSchema(),
        location: objectSchema({
          name: stringSchema(),
          address: stringSchema(),
        }),
      }),
    }),
    AppointmentBulkMutationResponse: objectSchema({
      count: integerSchema("Number of created appointments", 0),
      appointments: arrayOf(ref("AppointmentMutationResponse")),
    }),
    AppointmentStatusUpdateResponse: objectSchema({
      id: uuidSchema(),
      startDate: dateTimeSchema(),
      endDate: dateTimeSchema(),
      reason: stringSchema(),
      status: appointmentStatus,
      officeId: uuidSchema(),
      userId: uuidSchema(),
      patientId: uuidSchema(),
      createdAt: dateTimeSchema(),
      updatedAt: dateTimeSchema(),
      type: appointmentType,
    }),
    AppointmentTableItem: objectSchema({
      id: uuidSchema(),
      patientName: stringSchema(),
      psychologistName: stringSchema(),
      startDateTime: dateTimeSchema(),
      status: appointmentStatus,
    }),
    AppointmentPageResponse: objectSchema({
      currentPage: integerSchema(undefined, 1),
      totalPages: integerSchema(undefined, 0),
      appointments: arrayOf(ref("AppointmentTableItem")),
    }),
    AppointmentByDateItem: objectSchema({
      id: uuidSchema(),
      startDate: dateTimeSchema(),
      status: appointmentStatus,
      patientName: stringSchema(),
      psychologistName: stringSchema(),
    }),
    AppointmentByDatePageResponse: objectSchema({
      currentPage: integerSchema(undefined, 1),
      totalPages: integerSchema(undefined, 0),
      appointments: arrayOf(ref("AppointmentByDateItem")),
    }),
    AppointmentListItem: objectSchema({
      id: uuidSchema(),
      startDate: dateTimeSchema(),
      status: appointmentStatus,
      patientName: stringSchema(),
    }),
    AppointmentListPageResponse: objectSchema({
      currentPage: integerSchema(undefined, 1),
      totalPages: integerSchema(undefined, 0),
      appointments: arrayOf(ref("AppointmentListItem")),
    }),
    AppointmentEventResource: objectSchema({
      id: uuidSchema(),
      officeName: stringSchema(),
      psychologistName: stringSchema(),
      patientName: stringSchema(),
      status: appointmentStatus,
      type: appointmentType,
    }),
    AppointmentEvent: objectSchema({
      title: stringSchema(),
      startDate: dateTimeSchema(),
      endDate: dateTimeSchema(),
      resource: ref("AppointmentEventResource"),
    }),
    AppointmentSeedTestFlow: {
      ...objectSchema({
        authUser: stringSchema(),
        password: stringSchema(),
        psychologistLookup: stringSchema(),
        patientLookup: stringSchema(),
        officeLookup: stringSchema(),
        createRequest: ref("AppointmentCreateRequest"),
        notes: nullableString(),
      }),
      example: {
        authUser: "psychologist@gmail.com",
        password: "sensespass",
        psychologistLookup:
          "GET /api/v1/users/psychologist/search?searchQuery=Psychologist",
        patientLookup: "GET /api/v1/patients?dni=11111111",
        officeLookup: "GET /api/v1/offices/search-all",
        createRequest: appointmentCreateExample,
        notes:
          "Replace psychologistId, patientId and officeId with values returned by the lookup endpoints.",
      },
    },
  },
};

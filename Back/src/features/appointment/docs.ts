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

const appointmentDemoIds = {
  patient: "90000000-0000-4000-8000-000000000005",
  psychologist: "90000000-0000-4000-8000-000000000001",
  office: "90000000-0000-4000-8000-000000000003",
  appointment: "90000000-0000-4000-8000-000000000006",
  canceledAppointment: "90000000-0000-4000-8000-000000000015",
};

const uuidWithExample = (description: string, example: string) => ({
  ...uuidSchema(description),
  example,
});

const appointmentStatus = enumSchema([
  "PENDING",
  "CANCELED",
  "DONE",
  "IN_PROGRESS",
]);

const appointmentType = enumSchema(["PARTICULAR", "SOCIAL", "AGREEMENT"]);
const appointmentPaymentStatus = enumSchema([
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
  "REFUND_PENDING",
  "REFUNDED",
]);

const nullableString = (description?: string) => ({
  ...stringSchema(description),
  nullable: true,
});

const dateRangeParams = () => [
  queryParam(
    "from",
    {
      ...dateTimeSchema("Start date/time filter"),
      example: "2026-08-01T00:00:00-05:00",
    },
    false
  ),
  queryParam(
    "to",
    {
      ...dateTimeSchema("End date/time filter"),
      example: "2026-10-01T00:00:00-05:00",
    },
    false
  ),
  ...paginationParams(),
];

const calendarDateRangeParams = () => [
  queryParam(
    "from",
    {
      ...dateTimeSchema("Inclusive lower bound for appointments that overlap the visible calendar range"),
      example: "2026-08-01T00:00:00-05:00",
    },
    false
  ),
  queryParam(
    "to",
    {
      ...dateTimeSchema("Exclusive upper bound for appointments that overlap the visible calendar range"),
      example: "2026-10-01T00:00:00-05:00",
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
  startDate: "2026-08-31T08:00:00.000Z",
  endDate: "2026-08-31T09:00:00.000Z",
  reason: "Cita individual desde Swagger",
  status: "PENDING",
  officeId: appointmentDemoIds.office,
  psychologistId: appointmentDemoIds.psychologist,
  patientId: appointmentDemoIds.patient,
  type: "PARTICULAR",
};

const appointmentBulkCreateExample = {
  reason: "Bloque semanal Swagger",
  status: "PENDING",
  officeId: appointmentDemoIds.office,
  psychologistId: appointmentDemoIds.psychologist,
  patientId: appointmentDemoIds.patient,
  type: "PARTICULAR",
  appointments: [
    {
      startDate: "2026-09-07T08:00:00.000Z",
      endDate: "2026-09-07T09:00:00.000Z",
    },
    {
      startDate: "2026-09-14T08:00:00.000Z",
      endDate: "2026-09-14T09:00:00.000Z",
    },
    {
      startDate: "2026-09-21T08:00:00.000Z",
      endDate: "2026-09-21T09:00:00.000Z",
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
  "psychologist conflicts, office conflicts and active employee leaves. Pending appointments schedule " +
  "reminders 24 hours and 1 hour before the start, skipping times already passed. Enabled channels send to the patient's mobile with an attendance link that expires when the appointment starts. WhatsApp also requires consent.";

const createBulkAppointmentDescription =
  "Creates multiple future appointments with the same patient, psychologist, office, reason, status and type. " +
  "Only startDate and endDate vary per appointment. The operation is transactional: if one appointment has invalid dates, " +
  "conflicts with the psychologist, conflicts with the office, or overlaps an active employee leave, no appointments are saved. " +
  "Each pending appointment schedules its own 24-hour and 1-hour reminders and attendance link; times already passed are skipped. Messages use enabled channels, and WhatsApp requires consent.";

export const appointmentDocs: SwaggerModuleDoc = {
  tag,
  description: "Appointment scheduling and attendance.",
  endpoints: [
    secureEndpoint("get", "/api/v1/appointments/reminders", tag, "List appointment reminders", {
      description: "Paginated reminder rows for ADMIN and ADMISSION, including names, patient phone, appointment date and location needed by the notification table and preview. Filters combine with AND; from (inclusive) and to (exclusive) filter scheduledAt. Newest first. Tokens, clinical information and provider identifiers are excluded. Acceptance or delivery does not mean attendance was confirmed. New reminders are WhatsApp only; SMS rows are historical (the SMS channel was removed).",
      params: [
        queryParam("page", { type: "integer", minimum: 1, maximum: 1000000, default: 1 }),
        queryParam("take", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
        ...["appointmentId", "patientId", "psychologistId", "officeId"].map(name => queryParam(name, uuidSchema())),
        queryParam("channel", enumSchema(["SMS", "WHATSAPP"])),
        queryParam("status", enumSchema(["PENDING", "CLAIMED", "SENDING", "ACCEPTED", "DELIVERED", "UNDELIVERABLE", "SIMULATED", "CANCELED", "SKIPPED", "FAILED", "UNKNOWN"])),
        queryParam("leadMinutes", { type: "integer", enum: [60, 1440] }),
        queryParam("from", dateTimeSchema("Scheduled date lower bound, with timezone")),
        queryParam("to", dateTimeSchema("Scheduled date upper bound, with timezone")),
      ],
      responses: {
        "200": jsonResponse("Reminder page", objectSchema({
          data: arrayOf(objectSchema({
            id: uuidSchema(), appointmentId: uuidSchema(), version: integerSchema(),
            channel: enumSchema(["SMS", "WHATSAPP"]),
            status: enumSchema(["PENDING", "CLAIMED", "SENDING", "ACCEPTED", "DELIVERED", "UNDELIVERABLE", "SIMULATED", "CANCELED", "SKIPPED", "FAILED", "UNKNOWN"]),
            leadMinutes: { type: "integer", enum: [60, 1440] }, scheduledAt: dateTimeSchema(),
            attempts: integerSchema(undefined, 0),
            appointment: objectSchema({
              startDate: dateTimeSchema(),
              confirmedAt: { ...dateTimeSchema(), nullable: true }, confirmedVersion: { ...integerSchema(), nullable: true },
              patient: objectSchema({ firstName: stringSchema(), lastName: stringSchema(), phoneNumber: stringSchema() }),
              user: objectSchema({ firstName: stringSchema(), lastName: stringSchema() }),
              office: objectSchema({ name: stringSchema(), location: objectSchema({ name: stringSchema() }) }),
            }),
          })),
          total: integerSchema(undefined, 0), page: integerSchema(), take: integerSchema(), totalPages: integerSchema(undefined, 0),
        })),
        "400": { $ref: "#/components/responses/BadRequest" },
        "401": { $ref: "#/components/responses/Unauthorized" },
        "403": jsonResponse("ADMIN or ADMISSION role required", ref("ErrorResponse")),
        "500": { $ref: "#/components/responses/InternalServerError" },
      },
    }),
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
      params: [
        pathParam(
          "id",
          uuidWithExample(
            "Appointment id",
            appointmentDemoIds.appointment
          )
        ),
      ],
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
        "Updates a non-canceled appointment and revalidates schedule conflicts. Rescheduling or changing the patient recalculates reminders and resets attendance, invalidating previous links.",
      params: [
        pathParam(
          "id",
          uuidWithExample(
            "Appointment id",
            appointmentDemoIds.appointment
          )
        ),
      ],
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
      description: "Updates the appointment status. Canceling also cancels pending reminders and invalidates attendance links.",
      params: [
        pathParam(
          "id",
          uuidWithExample(
            "Appointment id",
            appointmentDemoIds.canceledAppointment
          )
        ),
      ],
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
        pathParam(
          "id",
          uuidWithExample("Patient id", appointmentDemoIds.patient)
        ),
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
          pathParam(
            "id",
            uuidWithExample(
              "Psychologist user id",
              appointmentDemoIds.psychologist
            )
          ),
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
        pathParam(
          "id",
          uuidWithExample("Office id", appointmentDemoIds.office)
        ),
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
      params: [
        pathParam(
          "id",
          uuidWithExample(
            "Psychologist user id",
            appointmentDemoIds.psychologist
          )
        ),
        ...dateRangeParams(),
      ],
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
        reason: "Cita de demostracion actualizada desde Swagger",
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
      paymentStatus: appointmentPaymentStatus,
      confirmedAt: { ...dateTimeSchema("Attendance confirmed at (UTC); independent of appointment/provider status"), nullable: true },
      confirmedVersion: { ...integerSchema("Appointment reminder version confirmed by the recipient"), nullable: true },
      declinedAt: { ...dateTimeSchema("Recipient declined attendance at (UTC); does not cancel the appointment"), nullable: true },
      declinedVersion: { ...integerSchema("Version for which the recipient declined attendance"), nullable: true },
      reminderVersion: integerSchema("Current appointment reminder version"),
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
      paymentStatus: appointmentPaymentStatus,
      confirmedAt: { ...dateTimeSchema("Attendance confirmed at (UTC); independent of appointment/provider status"), nullable: true },
      confirmedVersion: { ...integerSchema("Appointment reminder version confirmed by the recipient"), nullable: true },
      declinedAt: { ...dateTimeSchema("Recipient declined attendance at (UTC); does not cancel the appointment"), nullable: true },
      declinedVersion: { ...integerSchema("Version for which the recipient declined attendance"), nullable: true },
      reminderVersion: integerSchema("Current appointment reminder version"),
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
      paymentStatus: appointmentPaymentStatus,
      confirmedAt: { ...dateTimeSchema("Attendance confirmed at (UTC); independent of appointment/provider status"), nullable: true },
      confirmedVersion: { ...integerSchema("Appointment reminder version confirmed by the recipient"), nullable: true },
      declinedAt: { ...dateTimeSchema("Recipient declined attendance at (UTC); does not cancel the appointment"), nullable: true },
      declinedVersion: { ...integerSchema("Version for which the recipient declined attendance"), nullable: true },
      reminderVersion: integerSchema("Current appointment reminder version"),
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
      paymentStatus: appointmentPaymentStatus,
      confirmedAt: { ...dateTimeSchema("Attendance confirmed at (UTC); independent of appointment/provider status"), nullable: true },
      confirmedVersion: { ...integerSchema("Appointment reminder version confirmed by the recipient"), nullable: true },
      declinedAt: { ...dateTimeSchema("Recipient declined attendance at (UTC); does not cancel the appointment"), nullable: true },
      declinedVersion: { ...integerSchema("Version for which the recipient declined attendance"), nullable: true },
      reminderVersion: integerSchema("Current appointment reminder version"),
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

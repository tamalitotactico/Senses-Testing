import {
  arrayOf,
  binaryResponse,
  booleanSchema,
  dateTimeSchema,
  enumSchema,
  integerSchema,
  jsonResponse,
  numberSchema,
  objectSchema,
  paginationParams,
  pathParam,
  queryParam,
  ref,
  secureEndpoint,
  stringSchema,
  uuidSchema,
  type SchemaObject,
  type SwaggerModuleDoc,
} from "../../swagger/helpers";

const tag = "Accounting Incomes";

const accountingDemoIds = {
  patient: "90000000-0000-4000-8000-000000000005",
  appointment: "90000000-0000-4000-8000-000000000006",
  secondAppointment: "90000000-0000-4000-8000-000000000007",
  thirdAppointment: "90000000-0000-4000-8000-000000000008",
  service: "70000000-0000-4000-8000-000000000004",
  income: "90000000-0000-4000-8000-000000000009",
  allocation: "90000000-0000-4000-8000-000000000010",
  correctionRequest: "90000000-0000-4000-8000-000000000013",
};

const uuidWithExample = (example: string) => ({
  ...uuidSchema(),
  example,
});

const paymentMethods = ["YAPE", "PLIN", "CASH", "BANK_TRANSFER", "CARD"];
const paymentStatuses = [
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
  "REFUND_PENDING",
  "REFUNDED",
];
const incomeStatuses = [
  "ISSUED",
  "CANCELLATION_REQUESTED",
  "CORRECTION_REQUESTED",
  "PARTIALLY_REFUNDED",
  "CANCELED",
  "CORRECTED",
  "REFUNDED",
];
const changeTypes = ["CANCELLATION", "CORRECTION", "REFUND"];
const changeStatuses = ["PENDING", "APPROVED", "REJECTED"];

const moneyResponse: SchemaObject = {
  type: "string",
  pattern: "^\\d+(\\.\\d{2})$",
  example: "100.00",
  description: "Decimal amount serialized by Prisma.",
};

const signedMoneyResponse: SchemaObject = {
  ...moneyResponse,
  pattern: "^-?\\d+(\\.\\d{2})$",
  example: "5300.00",
};

const requestBodyWithExamples = (
  schemaName: string,
  examples: Record<string, { summary: string; value: unknown }>
): SchemaObject => ({
  required: true,
  content: {
    "application/json": {
      schema: ref(schemaName),
      examples,
    },
  },
});

const protectedResponses = (success: SchemaObject) => ({
  "200": success,
  "400": { $ref: "#/components/responses/BadRequest" },
  "401": { $ref: "#/components/responses/Unauthorized" },
  "403": jsonResponse("Insufficient role permissions", ref("ErrorResponse")),
  "404": { $ref: "#/components/responses/NotFound" },
  "409": jsonResponse("Accounting state conflict", ref("ErrorResponse")),
  "500": { $ref: "#/components/responses/InternalServerError" },
});

const paymentAllocationExample = {
  appointmentId: accountingDemoIds.appointment,
  amount: 30,
};

export const accountingDocs: SwaggerModuleDoc = {
  tag,
  endpoints: [
    secureEndpoint("get", "/api/v1/accounting/patients/{id}/billing-context", tag,
      "Consultar datos del paciente para registrar un ingreso", {
        description: "**Acceso:** ADMIN y CASHIER (rol efectivo).\n\nDevuelve identificación y contacto del paciente/apoderado, número de historia y citas con datos de facturación. No devuelve motivos de consulta, evaluaciones ni contenido clínico.",
        params: [pathParam("id", uuidSchema(), "ID del paciente")],
        responses: protectedResponses(jsonResponse("Datos de facturación", objectSchema({
          patient: objectSchema({
            id: uuidSchema(), firstName: stringSchema(), lastName: stringSchema(), dni: stringSchema(),
            phoneNumber: stringSchema(), parentFullName: { ...stringSchema(), nullable: true },
            parentDni: { ...stringSchema(), nullable: true }, parentPhoneNumber: { ...stringSchema(), nullable: true },
            clinicalHistoryNumber: integerSchema(),
          }),
          appointments: arrayOf(objectSchema({
            id: uuidSchema(), startDate: dateTimeSchema(), status: stringSchema(), paymentStatus: stringSchema(),
            type: stringSchema(), psychologistName: stringSchema(), serviceId: { ...uuidSchema(), nullable: true },
            serviceName: { ...stringSchema(), nullable: true }, agreedAmount: { ...numberSchema(), nullable: true },
          })),
        }))),
      }),
    secureEndpoint(
      "get",
      "/api/v1/accounting/services",
      tag,
      "List accounting services",
      {
        description:
          "Returns only id and name for the billing service selector. Active services are returned by default. ADMIN and CASHIER can access this endpoint.",
        params: [
          queryParam(
            "includeInactive",
            enumSchema(["true", "false"]),
            false,
            "Include inactive services"
          ),
        ],
        responses: protectedResponses(
          jsonResponse("Accounting service options", arrayOf(ref("AccountingServiceOption")))
        ),
      }
    ),
    secureEndpoint(
      "post",
      "/api/v1/accounting/services",
      tag,
      "Create an accounting service",
      {
        description: "Creates a billable service. Requires ADMIN role.",
        requestBody: requestBodyWithExamples("CreateAccountingServiceRequest", {
          individualTherapy: {
            summary: "Individual therapy",
            value: {
              code: "INDIVIDUAL_THERAPY",
              name: "Terapia individual",
              description: "Sesión psicológica individual",
              defaultPrice: 100,
            },
          },
        }),
        responses: {
          ...protectedResponses(
            jsonResponse("Accounting service created", ref("AccountingService"))
          ),
          "201": jsonResponse(
            "Accounting service created",
            ref("AccountingService")
          ),
        },
      }
    ),
    secureEndpoint(
      "put",
      "/api/v1/accounting/appointments/{id}/billing",
      tag,
      "Configure appointment billing",
      {
        description:
          "Assigns the service and agreed price to an appointment. The amount cannot be lower than the amount already paid.",
        params: [
          pathParam(
            "id",
            uuidWithExample(accountingDemoIds.appointment),
            "Appointment ID"
          ),
        ],
        requestBody: requestBodyWithExamples("ConfigureAppointmentBillingRequest", {
          standardPrice: {
            summary: "Configure a S/100 appointment",
            value: {
              serviceId: accountingDemoIds.service,
              agreedAmount: 180,
            },
          },
        }),
        responses: protectedResponses(
          jsonResponse(
            "Appointment billing configured",
            ref("AppointmentPaymentSummary")
          )
        ),
      }
    ),
    secureEndpoint(
      "get",
      "/api/v1/accounting/appointments/{id}/payment-summary",
      tag,
      "Get appointment payment summary",
      {
        description:
          "Returns agreed, paid, pending and refunded amounts together with every payment allocation.",
        params: [
          pathParam(
            "id",
            uuidWithExample(accountingDemoIds.appointment),
            "Appointment ID"
          ),
        ],
        responses: protectedResponses(
          jsonResponse("Payment summary", ref("AppointmentPaymentSummary"))
        ),
      }
    ),
    secureEndpoint(
      "get",
      "/api/v1/accounting/balance",
      tag,
      "Get the available accounting balance",
      {
        description:
          "Returns effective income minus approved expenses for an optional half-open date range [from, to). Omit both dates to calculate from the first recorded movement through the current time; send only from to calculate through now, or only to to calculate from the beginning. Requires ADMIN. Values reflect the current accounting state and do not use monthly-close snapshots yet.",
        params: [
          queryParam(
            "from",
            {
              ...dateTimeSchema("Inclusive movement date"),
              example: "2026-07-01T00:00:00-05:00",
            },
            false,
            "Optional inclusive start. Omit to calculate from the first record."
          ),
          queryParam(
            "to",
            {
              ...dateTimeSchema("Exclusive movement date"),
              example: "2026-08-01T00:00:00-05:00",
            },
            false,
            "Optional exclusive end. Omit to use the current server time."
          ),
        ],
        responses: protectedResponses(
          jsonResponse("Available accounting balance", ref("AccountingBalance"))
        ),
      }
    ),
    secureEndpoint("get", "/api/v1/accounting/incomes", tag, "List incomes", {
      description:
        "Searches receipts by date, patient, psychologist, payment method, receipt number or state. Returns fields used by the receipt table, export and client correction form, with the first allocation's display labels. Full allocations and change requests are available from the receipt detail endpoint.",
      params: [
        ...paginationParams(),
        queryParam("from", dateTimeSchema("Inclusive payment date")),
        queryParam("to", dateTimeSchema("Exclusive payment date")),
        queryParam("patientId", uuidSchema()),
        queryParam("psychologistId", uuidSchema()),
        queryParam("paymentMethod", enumSchema(paymentMethods)),
        queryParam("status", enumSchema(incomeStatuses)),
        queryParam("series", stringSchema()),
        queryParam("receiptNumber", integerSchema()),
        queryParam("search", stringSchema("Patient, client or document text")),
      ],
      responses: protectedResponses(
        jsonResponse("Paginated incomes", ref("AccountingIncomeList"))
      ),
    }),
    secureEndpoint(
      "post",
      "/api/v1/accounting/incomes",
      tag,
      "Register an appointment payment",
      {
        description:
          "Creates one receipt and distributes it among one or more appointments. The backend assigns the B001 series and next number, calculates subtotal and 18% IGV, and immediately adds the issued payment to the daily register. Rejects canceled appointments, overpayments, mixed patients and appointments without billing configuration.",
        requestBody: requestBodyWithExamples("CreateAccountingIncomeRequest", {
          partialPayment: {
            summary: "Partial payment of one appointment",
            value: {
              patientId: accountingDemoIds.patient,
              clientName: "Paciente Demostracion API",
              clientDocument: "90909090",
              clientPhone: "999888776",
              totalAmount: 30,
              paymentMethod: "YAPE",
              allocations: [
                {
                  appointmentId: accountingDemoIds.appointment,
                  amount: 30,
                },
              ],
            },
          },
          threeAppointments: {
            summary: "One payment for three appointments",
            value: {
              patientId: accountingDemoIds.patient,
              clientName: "Paciente Demostracion API",
              clientDocument: "90909090",
              clientPhone: "999888776",
              totalAmount: 90,
              paymentMethod: "CARD",
              allocations: [
                paymentAllocationExample,
                {
                  appointmentId: accountingDemoIds.secondAppointment,
                  amount: 30,
                },
                {
                  appointmentId: accountingDemoIds.thirdAppointment,
                  amount: 30,
                },
              ],
            },
          },
        }),
        responses: {
          ...protectedResponses(
            jsonResponse("Income created", ref("AccountingIncome"))
          ),
          "201": jsonResponse("Income created", ref("AccountingIncome")),
        },
      }
    ),
    secureEndpoint(
      "get",
      "/api/v1/accounting/incomes/daily-register",
      tag,
      "Get the daily income register",
      {
        description:
          "Returns effective issued income for one calendar day in America/Lima. Omit date to use today. Canceled, corrected and fully refunded receipts are excluded; partial refunds expose their current net paid amount.",
        params: [
          queryParam(
            "date",
            {
              type: "string",
              format: "date",
              example: "2026-07-27",
            },
            false,
            "Business date in America/Lima"
          ),
        ],
        responses: protectedResponses(
          jsonResponse("Daily income register", ref("DailyIncomeRegister"))
        ),
      }
    ),
    secureEndpoint(
      "get",
      "/api/v1/accounting/incomes/{id}/receipt.pdf",
      tag,
      "Download the internal payment receipt",
      {
        description:
          "Generates the current receipt as a PDF with clinic data, RUC 20609694671 and the explicit no-SUNAT-validity notice.",
        params: [
          pathParam(
            "id",
            uuidWithExample(accountingDemoIds.income),
            "Accounting income ID"
          ),
        ],
        responses: protectedResponses(
          binaryResponse("Internal payment receipt", "application/pdf")
        ),
      }
    ),
    secureEndpoint(
      "get",
      "/api/v1/accounting/incomes/{id}",
      tag,
      "Get income by ID",
      {
        params: [
          pathParam(
            "id",
            uuidWithExample(accountingDemoIds.income),
            "Accounting income ID"
          ),
        ],
        responses: protectedResponses(
          jsonResponse("Income details", ref("AccountingIncome"))
        ),
      }
    ),
    secureEndpoint(
      "get",
      "/api/v1/accounting/income-change-requests",
      tag,
      "List receipt change requests",
      {
        description:
          "Administrative queue for pending, approved or rejected cancellations, corrections and refunds.",
        params: [
          ...paginationParams(),
          queryParam("status", enumSchema(changeStatuses)),
          queryParam("type", enumSchema(changeTypes)),
        ],
        responses: protectedResponses(
          jsonResponse(
            "Paginated change requests",
            ref("IncomeChangeRequestList")
          )
        ),
      }
    ),
    secureEndpoint(
      "post",
      "/api/v1/accounting/incomes/{id}/change-requests",
      tag,
      "Request cancellation, correction or refund",
      {
        description:
          "Requires ADMIN or CASHIER (effective role). Creates an immutable request. REFUND targets one allocation and may be partial; CANCELLATION and CORRECTION target the entire receipt. CORRECTION is rejected with 409 if any allocation has previous refunds, to preserve the refunded balance. A CORRECTION may propose a new total with requestedAmount, including an amount greater than the original receipt. To edit client data, request a CORRECTION here and provide the new clientName, clientDocument or clientPhone in replacement when approving it.",
        params: [
          pathParam(
            "id",
            uuidWithExample(accountingDemoIds.income),
            "Accounting income ID"
          ),
        ],
        requestBody: requestBodyWithExamples("CreateIncomeChangeRequest", {
          partialRefund: {
            summary: "Request a partial refund",
            value: {
              type: "REFUND",
              reason: "El paciente canceló una de las sesiones pagadas",
              allocationId: accountingDemoIds.allocation,
              requestedAmount: 20,
            },
          },
          cancellation: {
            summary: "Request full receipt cancellation",
            value: {
              type: "CANCELLATION",
              reason: "Pago registrado por duplicado",
            },
          },
          correctionIncrease: {
            summary: "Request correction to a higher amount",
            value: {
              type: "CORRECTION",
              reason: "El monto registrado fue menor al pago real recibido",
              requestedAmount: 120,
            },
          },
        }),
        responses: {
          ...protectedResponses(
            jsonResponse("Change request created", ref("IncomeChangeRequest"))
          ),
          "201": jsonResponse(
            "Change request created",
            ref("IncomeChangeRequest")
          ),
        },
      }
    ),
    secureEndpoint(
      "put",
      "/api/v1/accounting/income-change-requests/{id}/review",
      tag,
      "Review an income change request",
      {
        description:
          "Requires ADMIN (effective role). CASHIER can request changes but cannot approve or reject them. Approving a correction atomically invalidates the original receipt and creates its replacement using the client and payment data supplied by ADMIN in replacement. Rejection preserves the original data. Approving a CORRECTION with previous refunds is rejected with 409; rejecting that request remains available and restores the original refunded balance. If replacement.paidAt is omitted, the original payment date is preserved. When requestedAmount was supplied, the replacement total must match it. A higher corrected allocation can increase the agreed amount only for appointments linked to the original receipt.",
        params: [
          pathParam(
            "id",
            uuidWithExample(accountingDemoIds.correctionRequest),
            "Change request ID"
          ),
        ],
        requestBody: requestBodyWithExamples("ReviewIncomeChangeRequest", {
          reject: {
            summary: "Reject the request",
            value: {
              status: "REJECTED",
              reviewComment: "El pago fue verificado y es correcto",
            },
          },
          approveCorrection: {
            summary: "Approve a correction and create its replacement",
            value: {
              status: "APPROVED",
              reviewComment: "Se corrige el importe a un monto mayor",
              replacement: {
                totalAmount: 70,
                paymentMethod: "CARD",
                allocations: [
                  {
                    appointmentId: accountingDemoIds.secondAppointment,
                    amount: 70,
                  },
                ],
              },
            },
          },
        }),
        responses: protectedResponses(
          jsonResponse("Reviewed request and affected incomes", {
            type: "object",
          })
        ),
      }
    ),
  ],
  schemas: {
    AccountingServiceOption: objectSchema({
      id: uuidSchema(),
      name: stringSchema(),
    }),
    AccountingService: objectSchema({
      id: uuidSchema(),
      code: stringSchema(),
      name: stringSchema(),
      description: { ...stringSchema(), nullable: true },
      defaultPrice: { ...moneyResponse, nullable: true },
      isActive: booleanSchema(),
      createdAt: dateTimeSchema(),
      updatedAt: dateTimeSchema(),
    }),
    CreateAccountingServiceRequest: objectSchema(
      {
        code: stringSchema(),
        name: stringSchema(),
        description: stringSchema(),
        defaultPrice: numberSchema(undefined, 0.01),
      },
      ["code", "name"]
    ),
    ConfigureAppointmentBillingRequest: objectSchema(
      {
        serviceId: uuidSchema(),
        agreedAmount: numberSchema(undefined, 0.01),
      },
      ["serviceId", "agreedAmount"]
    ),
    IncomeAllocationRequest: objectSchema(
      {
        appointmentId: uuidSchema(),
        amount: numberSchema(undefined, 0.01),
      },
      ["appointmentId", "amount"]
    ),
    CreateAccountingIncomeRequest: objectSchema(
      {
        patientId: uuidSchema(),
        totalAmount: numberSchema(undefined, 0.01),
        paymentMethod: enumSchema(paymentMethods),
        paidAt: dateTimeSchema(),
        clientName: stringSchema(),
        clientDocument: stringSchema(),
        clientPhone: stringSchema(),
        allocations: arrayOf(ref("IncomeAllocationRequest")),
      },
      [
        "patientId",
        "clientName",
        "clientDocument",
        "clientPhone",
        "totalAmount",
        "paymentMethod",
        "allocations",
      ]
    ),
    AccountingIncomeAllocation: objectSchema({
      id: uuidSchema(),
      amount: moneyResponse,
      refundedAmount: moneyResponse,
      status: enumSchema(["ACTIVE", "REFUND_PENDING", "REFUNDED"]),
      serviceNameSnapshot: stringSchema(),
      psychologistNameSnapshot: stringSchema(),
      appointmentTypeSnapshot: enumSchema([
        "PARTICULAR",
        "SOCIAL",
        "AGREEMENT",
      ]),
      appointment: { type: "object" },
    }),
    AccountingIncome: objectSchema({
      id: uuidSchema(),
      receiptCode: stringSchema(),
      series: stringSchema(),
      receiptNumber: integerSchema(),
      paidAt: dateTimeSchema(),
      clientName: stringSchema(),
      clientDocument: stringSchema(),
      clientPhone: stringSchema(),
      patientId: uuidSchema(),
      patientNameSnapshot: stringSchema(),
      patientDocumentSnapshot: stringSchema(),
      paymentMethod: enumSchema(paymentMethods),
      subtotal: moneyResponse,
      taxRate: moneyResponse,
      taxAmount: moneyResponse,
      totalAmount: moneyResponse,
      effectiveAmount: moneyResponse,
      pdfUrl: stringSchema("Authenticated endpoint for the generated PDF"),
      status: enumSchema(incomeStatuses),
      allocations: arrayOf(ref("AccountingIncomeAllocation")),
      changeRequests: arrayOf(ref("IncomeChangeRequest")),
      createdAt: dateTimeSchema(),
      updatedAt: dateTimeSchema(),
    }),
    AccountingIncomeListItem: objectSchema({
      id: uuidSchema(),
      series: stringSchema(),
      receiptNumber: integerSchema(),
      paidAt: dateTimeSchema(),
      clientName: stringSchema(),
      clientDocument: stringSchema(),
      clientPhone: stringSchema(),
      patientNameSnapshot: stringSchema(),
      patientDocumentSnapshot: stringSchema(),
      paymentMethod: enumSchema(paymentMethods),
      subtotal: moneyResponse,
      taxAmount: moneyResponse,
      totalAmount: moneyResponse,
      effectiveAmount: moneyResponse,
      status: enumSchema(incomeStatuses),
      createdAt: dateTimeSchema(),
      createdBy: objectSchema({
        firstName: stringSchema(),
        lastName: stringSchema(),
      }),
      allocations: {
        ...arrayOf(objectSchema({
          appointmentTypeSnapshot: enumSchema(["PARTICULAR", "SOCIAL", "AGREEMENT"]),
          serviceNameSnapshot: stringSchema(),
          psychologistNameSnapshot: stringSchema(),
        })),
        maxItems: 1,
      },
    }),
    AccountingIncomeList: objectSchema({
      page: integerSchema(),
      take: integerSchema(),
      total: integerSchema(undefined, 0),
      totalPages: integerSchema(undefined, 0),
      items: arrayOf(ref("AccountingIncomeListItem")),
    }),
    AccountingBalance: objectSchema(
      {
        currency: { ...stringSchema(), example: "PEN" },
        timeZone: { ...stringSchema(), example: "America/Lima" },
        period: objectSchema(
          {
            from: {
              ...dateTimeSchema(),
              nullable: true,
              example: "2026-07-01T00:00:00.000-05:00",
            },
            to: {
              ...dateTimeSchema(),
              example: "2026-08-01T00:00:00.000-05:00",
            },
          },
          ["from", "to"]
        ),
        totals: objectSchema(
          {
            effectiveIncome: moneyResponse,
            approvedExpenses: moneyResponse,
            availableBalance: signedMoneyResponse,
          },
          ["effectiveIncome", "approvedExpenses", "availableBalance"]
        ),
        calculatedAt: dateTimeSchema(),
      },
      ["currency", "timeZone", "period", "totals", "calculatedAt"]
    ),
    DailyIncomePsychologist: objectSchema(
      {
        id: uuidSchema(),
        name: stringSchema(),
      },
      ["id", "name"]
    ),
    DailyIncomeEntry: objectSchema(
      {
        id: uuidSchema(),
        receiptCode: stringSchema(),
        paidAt: dateTimeSchema(),
        clinicalHistoryNumber: {
          ...integerSchema(),
          nullable: true,
        },
        patientDocument: stringSchema(),
        patientName: stringSchema(),
        clientName: stringSchema(),
        paymentMethod: enumSchema(paymentMethods),
        grossAmount: moneyResponse,
        netPaidAmount: moneyResponse,
        subtotal: moneyResponse,
        taxAmount: moneyResponse,
        status: enumSchema(incomeStatuses),
        psychologists: arrayOf(ref("DailyIncomePsychologist")),
      },
      [
        "id",
        "receiptCode",
        "paidAt",
        "patientDocument",
        "patientName",
        "clientName",
        "paymentMethod",
        "grossAmount",
        "netPaidAmount",
        "subtotal",
        "taxAmount",
        "status",
        "psychologists",
      ]
    ),
    DailyIncomeRegister: objectSchema(
      {
        date: { type: "string", format: "date", example: "2026-07-02" },
        timeZone: { ...stringSchema(), example: "America/Lima" },
        from: dateTimeSchema(),
        to: dateTimeSchema(),
        count: integerSchema(undefined, 0),
        grossTotal: moneyResponse,
        netPaidTotal: moneyResponse,
        subtotalTotal: moneyResponse,
        taxTotal: moneyResponse,
        entries: arrayOf(ref("DailyIncomeEntry")),
      },
      [
        "date",
        "timeZone",
        "from",
        "to",
        "count",
        "grossTotal",
        "netPaidTotal",
        "subtotalTotal",
        "taxTotal",
        "entries",
      ]
    ),
    AppointmentPaymentSummary: objectSchema({
      appointment: objectSchema({
        id: uuidSchema(),
        status: enumSchema(["PENDING", "IN_PROGRESS", "DONE", "CANCELED"]),
        paymentStatus: enumSchema(paymentStatuses),
        agreedAmount: { ...moneyResponse, nullable: true },
        service: { type: "object", nullable: true },
      }),
      paidAmount: moneyResponse,
      pendingAmount: { ...moneyResponse, nullable: true },
      refundedAmount: moneyResponse,
      allocations: arrayOf({ type: "object" }),
    }),
    CreateIncomeChangeRequest: objectSchema(
      {
        type: enumSchema(changeTypes),
        reason: stringSchema(),
        allocationId: uuidSchema(),
        requestedAmount: numberSchema(undefined, 0.01),
      },
      ["type", "reason"]
    ),
    IncomeChangeRequest: objectSchema({
      id: uuidSchema(),
      type: enumSchema(changeTypes),
      reason: stringSchema(),
      requestedAmount: { ...moneyResponse, nullable: true },
      status: enumSchema(changeStatuses),
      incomeId: uuidSchema(),
      allocationId: { ...uuidSchema(), nullable: true },
      requestedById: uuidSchema(),
      reviewedById: { ...uuidSchema(), nullable: true },
      reviewedAt: { ...dateTimeSchema(), nullable: true },
      reviewComment: { ...stringSchema(), nullable: true },
      replacementIncomeId: { ...uuidSchema(), nullable: true },
      createdAt: dateTimeSchema(),
      updatedAt: dateTimeSchema(),
    }),
    IncomeChangeRequestList: objectSchema({
      page: integerSchema(),
      take: integerSchema(),
      total: integerSchema(undefined, 0),
      totalPages: integerSchema(undefined, 0),
      items: arrayOf(ref("IncomeChangeRequest")),
    }),
    ReviewIncomeChangeRequest: objectSchema(
      {
        status: enumSchema(["APPROVED", "REJECTED"]),
        reviewComment: stringSchema(),
        replacement: ref("CorrectionReplacementIncomeRequest"),
      },
      ["status"]
    ),
    CorrectionReplacementIncomeRequest: objectSchema(
      {
        totalAmount: numberSchema(undefined, 0.01),
        paymentMethod: enumSchema(paymentMethods),
        paidAt: dateTimeSchema(),
        clientName: stringSchema(),
        clientDocument: stringSchema(),
        clientPhone: stringSchema(),
        allocations: arrayOf(ref("IncomeAllocationRequest")),
      },
      ["totalAmount", "paymentMethod", "allocations"]
    ),
  },
};

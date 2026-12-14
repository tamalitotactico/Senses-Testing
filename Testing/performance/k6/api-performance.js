import http from "k6/http";
import { check, group, sleep } from "k6";
import { Trend } from "k6/metrics";

/**
 * Prueba de rendimiento — Backend Senses (Node/Express + Prisma + PostgreSQL)
 *
 * Dos escenarios:
 *  1) login_load: mide el rendimiento del endpoint de autenticación en sí
 *     (login fresco en cada iteración — bcrypt.compare suele ser el costo dominante).
 *  2) api_browsing: simula una sesión típica de un usuario de Admisión navegando
 *     el sistema (búsqueda de pacientes, listado paginado, citas, dashboard,
 *     consultorios, sedes) usando un token obtenido una sola vez en setup().
 *
 * Cada endpoint tiene su propia métrica Trend para poder reportar percentiles
 * individuales (no solo el promedio global de http_req_duration).
 *
 * Requiere: backend corriendo en BASE_URL con base de datos sembrada
 * (ver Testing/performance/README.md).
 */

const BASE_URL = __ENV.BASE_URL || "http://localhost:5000";
const LOGIN_EMAIL = __ENV.LOGIN_EMAIL || "admission@gmail.com";
const LOGIN_PASSWORD = __ENV.LOGIN_PASSWORD || "sensespass";

// Métricas por endpoint (ms)
const loginDuration = new Trend("endpoint_login", true);
const patientsListDuration = new Trend("endpoint_patients_list", true);
const patientsSearchDuration = new Trend("endpoint_patients_search", true);
const appointmentsDuration = new Trend("endpoint_appointments", true);
const dashboardDuration = new Trend("endpoint_dashboard_patients", true);
const officesDuration = new Trend("endpoint_offices", true);
const locationsDuration = new Trend("endpoint_locations", true);

export const options = {
  scenarios: {
    login_load: {
      executor: "constant-vus",
      vus: 5,
      duration: "20s",
      exec: "loginScenario",
      tags: { scenario: "login_load" },
    },
    api_browsing: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "10s", target: 15 }, // subida
        { duration: "40s", target: 15 }, // carga sostenida
        { duration: "10s", target: 0 },  // bajada
      ],
      exec: "browsingScenario",
      startTime: "25s", // arranca después de que termina login_load
      tags: { scenario: "api_browsing" },
    },
  },
  thresholds: {
    http_req_duration: ["p(95)<800", "p(99)<1500"],
    http_req_failed: ["rate<0.01"],
    "http_req_duration{scenario:login_load}": ["p(95)<600"],
    "http_req_duration{scenario:api_browsing}": ["p(95)<800"],
  },
};

function authHeaders(token) {
  return { headers: { Authorization: `Bearer ${token}` } };
}

// --- Setup: una sola vez, antes de arrancar los escenarios ---
export function setup() {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: LOGIN_EMAIL, password: LOGIN_PASSWORD }),
    { headers: { "Content-Type": "application/json" } }
  );
  check(res, { "setup: login exitoso (200)": (r) => r.status === 200 });
  const token = res.json("token");
  return { token };
}

// --- Escenario 1: rendimiento del login ---
export function loginScenario() {
  group("POST /auth/login", () => {
    const res = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ email: LOGIN_EMAIL, password: LOGIN_PASSWORD }),
      { headers: { "Content-Type": "application/json" } }
    );
    loginDuration.add(res.timings.duration);
    check(res, {
      "login: status 200": (r) => r.status === 200,
      "login: retorna token": (r) => !!r.json("token"),
    });
  });
  sleep(1);
}

// --- Escenario 2: navegación típica de Admisión ---
export function browsingScenario(data) {
  const token = data.token;

  group("GET /patients (paginado)", () => {
    const res = http.get(`${BASE_URL}/api/v1/patients?page=1&take=10`, authHeaders(token));
    patientsListDuration.add(res.timings.duration);
    check(res, { "patients: status 200": (r) => r.status === 200 });
  });
  sleep(0.3);

  group("GET /patients/search", () => {
    const terms = ["a", "e", "mar", "jua", "lo"];
    const term = terms[Math.floor(Math.random() * terms.length)];
    const res = http.get(`${BASE_URL}/api/v1/patients/search?firstname=${term}`, authHeaders(token));
    patientsSearchDuration.add(res.timings.duration);
    check(res, { "patients/search: status 200": (r) => r.status === 200 });
  });
  sleep(0.3);

  group("GET /appointments", () => {
    const res = http.get(`${BASE_URL}/api/v1/appointments`, authHeaders(token));
    appointmentsDuration.add(res.timings.duration);
    check(res, { "appointments: status 200": (r) => r.status === 200 });
  });
  sleep(0.3);

  group("GET /dashboard/patients", () => {
    const res = http.get(`${BASE_URL}/api/v1/dashboard/patients`, authHeaders(token));
    dashboardDuration.add(res.timings.duration);
    check(res, { "dashboard/patients: status 200": (r) => r.status === 200 });
  });
  sleep(0.2);

  group("GET /offices", () => {
    const res = http.get(`${BASE_URL}/api/v1/offices`, authHeaders(token));
    officesDuration.add(res.timings.duration);
    check(res, { "offices: status 200": (r) => r.status === 200 });
  });
  sleep(0.2);

  group("GET /locations", () => {
    const res = http.get(`${BASE_URL}/api/v1/locations`, authHeaders(token));
    locationsDuration.add(res.timings.duration);
    check(res, { "locations: status 200": (r) => r.status === 200 });
  });

  sleep(1);
}

// --- Exporta el resumen crudo para que generate-report.js lo procese ---
export function handleSummary(data) {
  return {
    "results/summary.json": JSON.stringify(data, null, 2),
    stdout: "\n(Resumen completo se guardará en Testing/performance/results/summary.json)\n",
  };
}

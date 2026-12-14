# Backend_project_centroPsicologico_Pisw2025


## Getting started

### For non-backend users 

1. Clone the project
2. Run `git checkout dev`
3. Create `.env.release` file on root directory (You must request the content from the backend team)
4. Run `docker compose -f docker-compose.release.yml up --build`
5. Wait to see `Server is running on port 5000` to start using

> **Note:** If error, be sure you have 2 applications running in backend_project_centropsicologico_pisw2025 container. Otherwise, contact the backend team.


### For backend users

1. Clone the project
2. Switch to the branch you are going to work on
3. Run `npm install` to install dependencies
4. Run `docker compose up -d` to run database service
5. Create `.env` with the configuration provided by the backend lead; reminder and confirmation settings are documented in Swagger
6. Run `npx prisma generate` to generate prisma client
7. Run Prisma migrations with `npx prisma migrate dev`
8. Run `npm run seed-regions`
9. Run `npm run seed-database`
10. Run `npm run seed-patient-intake`
11. Run `npm run dev`

On Windows PowerShell, use `npm.cmd` and `npx.cmd` if script execution policy
blocks `npm` or `npx`.

Once the server starts:

- API health: `http://localhost:5000/health`
- Swagger UI: `http://localhost:5000/api-docs`

Before a demonstration, verify the database and TypeScript project with:

```bash
npm run db:status
npm run verify
```

### Correo de activación y recuperación de contraseña

Configura `GMAIL_USER` (cuenta remitente) y `GMAIL_PASS` (contraseña de aplicación
de Gmail, sin espacios de agrupación) en el `.env` local. Los campos vacíos están
en `.env.template`; no subas credenciales reales al repositorio.
Consulta la [guía de Google para generar una contraseña de aplicación](https://support.google.com/accounts/answer/185833?hl=es).

`FRONTEND_URL` debe apuntar al frontend donde se abrirá el enlace de activación
(por ejemplo, `http://localhost:5173`). Reinicia el backend después de cambiar
estas variables. El alta normal crea una cuenta pendiente de activación y envía
un correo para establecer la contraseña; si el envío falla, la transacción
revierte la creación del usuario. Las cuentas del seed ya están verificadas.

### Login con Google

La configuración de Google, la migración y el contrato de integración del
frontend están en [GOOGLE_LOGIN.md](GOOGLE_LOGIN.md).

### Seed commands

For local development, run the seeds in this order after migrations:

```bash
npm run seed-regions
npm run seed-database
npm run seed-patient-intake
```

`seed-patient-intake` loads the patient intake catalog used by the frontend for patient extra fields, such as income ranges, intake option groups, intake options and consent types.

The region and database seeds clear and recreate development data. Do not run
them against a database whose records must be preserved. To apply new Prisma
migrations to an existing local database without resetting it, use
`npx prisma migrate dev`; in a deployed environment, use
`npx prisma migrate deploy`.


### backend users rules
1. merge is always with branch `dev`
2. feature branches have to be called like this `feature-HUXXX`

### Actualizar una instalación local existente sin borrar datos

Después de recibir estos cambios en la rama compartida, detén el backend y
ejecuta desde la raíz del proyecto, con `.env` apuntando a tu base de desarrollo:

```bash
git pull
npm install
npm run db:deploy
npm run seed-role-accounts
npm run verify
npm run dev
```

`db:deploy` aplica las migraciones pendientes y regenera Prisma.
`seed-role-accounts` crea las cuentas de prueba que falten para los seis roles
y corrige la verificación de las cuentas originales del seed. Puede repetirse:
no borra registros, no cambia contraseñas y no elimina asignaciones existentes.
Rechaza cuentas inactivas o que no coincidan con el correo, DNI y contraseña
de prueba esperados; si hay un conflicto, revierte toda la operación.
No se permite ejecutarlo con `NODE_ENV=production`.

Este comando se ejecuta en cada base de desarrollo que necesite las cuentas;
traer el código con Git no modifica automáticamente sus datos.
Para esta actualización no ejecutes `seed`, `seed-regions` ni `seed-database`,
porque sus rutinas de limpieza reinician datos.

### Users roles mock data

The following accounts are development fixtures created by `npm run seed-database`.
They are active and email-verified, so they can sign in without an activation email.
Each account has only its indicated role. The alternative `npm run seed` also
creates the CASHIER and HR accounts below, alongside its own example users.

#### Admin
```
email: admin@gmail.com
password: sensespass
```
#### Admission
```
email: admission@gmail.com
password: sensespass
```
#### Psychologist
```
email: psychologist@gmail.com
password: sensespass
```
#### Internal
```
email: internal@gmail.com
password: sensespass
```

#### Cashier (CASHIER — Caja y Registro)
```
email: cashier@gmail.com
password: sensespass
```
Operates income, expenses and inventory. Cannot manage commissions or access
the ADMIN-only financial dashboard.

#### Human Resources (HR — Recursos Humanos)
```
email: hr@gmail.com
password: sensespass
```
Manages users, role assignments, communications and employee leaves.
Can read commissions but cannot configure rates or mark commission payments.

Updating these seed files does not create or verify accounts in an existing
database on another machine. Use `npm run seed-role-accounts` to provision these
development fixtures without resetting data. Use the normal user creation and
activation flow for real accounts. These fixed credentials are for development only.

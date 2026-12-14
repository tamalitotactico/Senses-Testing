<#
.SYNOPSIS
  Prepara la base de datos local para las pruebas E2E / de rendimiento.

.DESCRIPTION
  up (por defecto):
    1. Arranca Docker Desktop si no esta corriendo.
    2. docker compose up -d en Back/ (PostgreSQL :5432).
    3. prisma migrate deploy (aplica las migraciones de la rama actual).
    4. Siembra datos si la base esta vacia (o siempre, con -Reset).
  down: detiene el contenedor de la base.

  El backend y el frontend los levanta Playwright solo (npm run e2e).
  Para levantarlos a mano:
    cd Back ; npx tsx server.ts
    cd Front/frontend_project_centropsicologico_pisw2025-main ; npx vite

.PARAMETER Action
  up | down
.PARAMETER Reset
  Vuelve a sembrar aunque la base tenga datos. seed-database BORRA y recrea
  los datos: deja la base en un estado conocido para pruebas de regresion.

.EXAMPLE
  .\scripts\stack.ps1
  .\scripts\stack.ps1 -Reset
  .\scripts\stack.ps1 down
#>
param(
  [ValidateSet("up", "down")][string]$Action = "up",
  [switch]$Reset
)

$ErrorActionPreference = "Continue"
$env:Path = "C:\Program Files\nodejs\;$env:APPDATA\npm;" + $env:Path

$Testing   = Split-Path -Parent $PSScriptRoot      # ...\Testing
$Workspace = Split-Path -Parent $Testing           # carpeta con Front\, Back\ y Testing\
$Config    = Get-Content (Join-Path $Testing "senses.config.json") -Raw | ConvertFrom-Json
$Backend   = Join-Path $Workspace $Config.backend.appDir
$DbContainer = "senses-SAC-DB"

function Write-Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }

function Test-Docker { docker info *> $null; return $LASTEXITCODE -eq 0 }

if (-not (Test-Path (Join-Path $Backend "package.json"))) {
  Write-Host "No existe el backend en $Backend. Ejecuta primero: npm run sync" -ForegroundColor Red
  exit 1
}

Push-Location $Backend
try {
  if ($Action -eq "down") {
    docker compose down
    exit $LASTEXITCODE
  }

  Write-Step "Docker"
  if (-not (Test-Docker)) {
    $desktop = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    if (-not (Test-Path $desktop)) { Write-Host "Docker no esta disponible." -ForegroundColor Red; exit 1 }
    Write-Host "   Iniciando Docker Desktop ..."
    Start-Process $desktop
    $deadline = (Get-Date).AddMinutes(3)
    while (-not (Test-Docker)) {
      if ((Get-Date) -gt $deadline) { Write-Host "Docker no respondio en 3 minutos." -ForegroundColor Red; exit 1 }
      Start-Sleep -Seconds 3
    }
  }
  Write-Host "   Docker OK" -ForegroundColor Green

  Write-Step "PostgreSQL"
  # Otro contenedor publicando el 5432 impide que arranque la base de Senses (y las migraciones
  # fallarían contra ESE servidor con un error de credenciales confuso).
  $busy = docker ps --format "{{.Names}} {{.Ports}}" | Where-Object { $_ -match ":5432->" -and $_ -notmatch "^$DbContainer " }
  if ($busy) {
    Write-Host "   El puerto 5432 lo usa otro contenedor: $(($busy -split ' ')[0])" -ForegroundColor Red
    Write-Host "   Detenlo (docker stop <nombre>) y vuelve a ejecutar npm run stack." -ForegroundColor Red
    exit 1
  }
  # cmd /c: los avisos de compose van a stderr y PS 5.1 los muestra como error.
  cmd /c "docker compose up -d 2>&1" | Where-Object { $_ -notmatch "attribute .version. is obsolete" }
  $deadline = (Get-Date).AddMinutes(1)
  $ready = $false
  do {
    docker exec $DbContainer pg_isready -U senses_admin -d senses_db *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
  } while ((Get-Date) -lt $deadline)
  if (-not $ready) { Write-Host "   La base no respondio en 1 minuto (docker logs $DbContainer)." -ForegroundColor Red; exit 1 }
  # pg_isready responde antes de que el servidor acepte conexiones externas tras el primer arranque.
  Start-Sleep -Seconds 3
  Write-Host "   Base lista en :5432" -ForegroundColor Green

  Write-Step "Migraciones"
  if ($Reset) {
    # Reconstruye la base desde cero aplicando TODAS las migraciones de la rama:
    # estado reproducible, sin restos de ramas anteriores ni de un "db push" previo.
    npx prisma migrate reset --force --skip-seed --skip-generate
    if ($LASTEXITCODE -ne 0) { Write-Host "Fallo prisma migrate reset." -ForegroundColor Red; exit 1 }
  } else {
    npx prisma migrate deploy
    if ($LASTEXITCODE -ne 0) {
      Write-Host "Fallo prisma migrate deploy. Si vienes de otra rama, reconstruye la base con: npm run stack -- -Reset" -ForegroundColor Red
      exit 1
    }
  }

  # Detecta cambios del schema.prisma que no tienen migracion (defecto de la rama).
  # Se reporta y, para poder seguir probando, se sincroniza SOLO la base local
  # con "db push" (no crea archivos ni toca el repo del backend).
  $dbUrl = ((Get-Content .env | Where-Object { $_ -match '^DATABASE_URL=' }) -replace '^DATABASE_URL=', '').Trim('"')
  $drift = npx prisma migrate diff --from-url $dbUrl --to-schema-datamodel prisma/schema.prisma --script 2>$null
  if ($LASTEXITCODE -eq 0 -and ($drift | Where-Object { $_ -match '^(ALTER|CREATE|DROP)' })) {
    Write-Host "`n   DEFECTO: schema.prisma tiene cambios SIN migracion en la rama $($Config.backend.branch):" -ForegroundColor Red
    $drift | Where-Object { $_ -match '^(ALTER|CREATE|DROP)|^\s+(ADD|DROP|ALTER) ' } | ForEach-Object { Write-Host "     $_" -ForegroundColor Red }
    Write-Host "   Sincronizando la base local con 'prisma db push' para continuar ..." -ForegroundColor Yellow
    npx prisma db push --skip-generate
  }

  # Cliente de Prisma acorde al schema de la rama. npm puede bloquear el postinstall de prisma
  # ("allow-scripts") y entonces el backend no arranca con modelos o enums nuevos.
  # En Windows falla (EPERM) si un backend en marcha tiene tomado el motor: solo se avisa.
  npx prisma generate *> $null
  if ($LASTEXITCODE -ne 0) { Write-Host "   (!) prisma generate fallo: deten el backend en marcha y ejecuta 'npx prisma generate' en Back/." -ForegroundColor Yellow }

  # \" : PS 5.1 quita las comillas dobles al pasar argumentos a un exe; sin escaparlas
  # la consulta queda "FROM User", que en PostgreSQL es current_user (siempre 1 fila).
  $users = docker exec $DbContainer psql -U senses_admin -d senses_db -tAc 'SELECT count(*) FROM \"User\"' 2>$null
  $users = [int]("0" + ($users | Out-String).Trim())
  if ($Reset -or $users -eq 0) {
    Write-Step "Datos de prueba (seeds)"
    npm run seed-regions
    npm run seed-database
    npm run seed-patient-intake
    # Seeds opcionales: solo si la rama actual los define.
    $scripts = (Get-Content package.json -Raw | ConvertFrom-Json).scripts
    foreach ($optional in "seed-inventory") {
      if ($scripts.PSObject.Properties.Name -contains $optional) { npm run $optional }
    }
  } else {
    Write-Host "`n   La base ya tiene $users usuarios; no se resiembra (usa -Reset para forzar)." -ForegroundColor Yellow
  }
} finally { Pop-Location }

Write-Host "`nListo. Ahora: npm run e2e" -ForegroundColor Cyan

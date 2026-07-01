<#
.SYNOPSIS
  Repone los archivos de pruebas (Vitest) en los proyectos frontend y backend
  tras una actualización del código que reemplaza las carpetas.

.DESCRIPTION
  Los archivos de test viven en la carpeta externa `tests-backup/` (que NO se
  borra al reemplazar las subcarpetas del proyecto). Este script:
    1. Copia los tests + configs de `tests-backup/` a cada proyecto.
    2. Inyecta los scripts de test en cada package.json.
    3. Recuerda los pasos que SÍ requieren red (instalar Vitest, prisma generate).

.PARAMETER Install
  Si se indica, además ejecuta `npm install` de las dependencias de testing
  y `npx prisma generate` en el backend.

.EXAMPLE
  .\restore-tests.ps1
  .\restore-tests.ps1 -Install
#>
param(
  [switch]$Install
)

$ErrorActionPreference = "Stop"

# --- Asegurar que node/npm estén en el PATH de esta sesión ---
$env:Path = "C:\Program Files\nodejs\;$env:APPDATA\npm;" + $env:Path

$root        = $PSScriptRoot
$backupFront = Join-Path $root "tests-backup\frontend"
$backupBack  = Join-Path $root "tests-backup\backend"
$projFront   = Join-Path $root "frontend_project_centropsicologico_pisw2025-main"
$projBack    = Join-Path $root "Senses-BackEnd"

function Copy-Tests($from, $to, $label) {
  if (-not (Test-Path $from)) { throw "No existe la carpeta de respaldo: $from" }
  if (-not (Test-Path $to))   { throw "No existe el proyecto destino: $to" }
  Write-Host "Copiando tests -> $label ..." -ForegroundColor Cyan
  Copy-Item -Path (Join-Path $from "*") -Destination $to -Recurse -Force
  Write-Host "  OK" -ForegroundColor Green
}

function Add-TestScripts($projectPath, $label) {
  $pkgPath = Join-Path $projectPath "package.json"
  $pkg = Get-Content $pkgPath -Raw | ConvertFrom-Json
  if (-not $pkg.scripts) {
    $pkg | Add-Member -NotePropertyName scripts -NotePropertyValue ([PSCustomObject]@{})
  }
  $scripts = @{
    "test"          = "vitest run"
    "test:watch"    = "vitest"
    "test:verbose"  = "vitest run --reporter=verbose"
    "test:coverage" = "vitest run --coverage"
  }
  foreach ($k in $scripts.Keys) {
    $pkg.scripts | Add-Member -NotePropertyName $k -NotePropertyValue $scripts[$k] -Force
  }
  # Escribir SIN BOM: PostCSS/JSON.parse fallan si package.json empieza con BOM.
  $json = $pkg | ConvertTo-Json -Depth 50
  [System.IO.File]::WriteAllText($pkgPath, $json, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "Scripts de test inyectados en $label/package.json" -ForegroundColor Green
}

# 1) Copiar archivos de test
Copy-Tests $backupFront $projFront "frontend"
Copy-Tests $backupBack  $projBack  "backend"

# 2) Inyectar scripts npm
Add-TestScripts $projFront "frontend"
Add-TestScripts $projBack  "backend"

# 3) Dependencias (requieren red): opcional con -Install
if ($Install) {
  Write-Host "`nInstalando dependencias de testing..." -ForegroundColor Cyan
  Push-Location $projFront
  npm install --save-dev vitest "@vitest/coverage-v8" jsdom "@testing-library/react" "@testing-library/user-event" "@testing-library/jest-dom"
  Pop-Location

  Push-Location $projBack
  npm install --save-dev vitest "@vitest/coverage-v8"
  npx prisma generate
  Pop-Location
  Write-Host "Dependencias instaladas." -ForegroundColor Green
} else {
  Write-Host "`nSi node_modules NO existe (proyecto recién reemplazado), ejecuta:" -ForegroundColor Yellow
  Write-Host "  .\restore-tests.ps1 -Install" -ForegroundColor Yellow
  Write-Host "o manualmente en cada proyecto: npm install ; (backend) npx prisma generate" -ForegroundColor Yellow
}

Write-Host "`nListo. Ejecuta los tests con:" -ForegroundColor Cyan
Write-Host "  cd frontend_project_centropsicologico_pisw2025-main ; npm test"
Write-Host "  cd Senses-BackEnd ; npm test"

<#
.SYNOPSIS
  Trae la ultima version del frontend y el backend (repos distintos) a Front/ y Back/.

.DESCRIPTION
  Para cada app definida en Testing/senses.config.json:
    1. Clona el repo si no existe (Front/ y Back/ estan ignorados por git).
    2. git fetch + checkout de la rama configurada + pull --ff-only.
       Si el clon tiene cambios locales NO lo toca (Front/ y Back/ son solo lectura).
    3. Reinstala dependencias (npm ci) solo si cambio package-lock.json,
       y en el backend regenera Prisma si cambio el schema.
    4. Repone Back/.env desde Testing/env/backend.env si falta.
    5. Crea los junctions Testing/unit/<app>/node_modules -> node_modules de la app.

  Las ramas elegidas se guardan en senses.config.json, asi queda registrado
  contra que version se corrieron las pruebas.

.PARAMETER Front
  Rama del frontend a usar (por defecto la de senses.config.json).
.PARAMETER Back
  Rama del backend a usar (por defecto la de senses.config.json).
.PARAMETER Latest
  Usa, en cada repo, la rama remota con el commit mas reciente.
.PARAMETER ListBranches
  Solo lista las ramas remotas de ambos repos, de la mas reciente a la mas antigua.
.PARAMETER SkipInstall
  No ejecuta npm ci / prisma generate.

.EXAMPLE
  .\scripts\sync.ps1                                   # actualiza las ramas configuradas
  .\scripts\sync.ps1 -Front HU-019 -Back features/HU-019
  .\scripts\sync.ps1 -Latest                           # ramas con actividad mas reciente
  .\scripts\sync.ps1 -ListBranches
#>
param(
  [string]$Front,
  [string]$Back,
  [switch]$Latest,
  [switch]$ListBranches,
  [switch]$SkipInstall
)

$ErrorActionPreference = "Continue"
$env:Path = "C:\Program Files\nodejs\;$env:APPDATA\npm;" + $env:Path

$Testing    = Split-Path -Parent $PSScriptRoot      # ...\Testing
$Workspace  = Split-Path -Parent $Testing           # carpeta con Front\, Back\ y Testing\
$ConfigPath = Join-Path $Testing "senses.config.json"
$Config     = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$Utf8NoBom  = New-Object System.Text.UTF8Encoding($false)

function Write-Step($msg)  { Write-Host "`n== $msg" -ForegroundColor Cyan }
function Write-Ok($msg)    { Write-Host "   $msg" -ForegroundColor Green }
function Write-Warn($msg)  { Write-Host "   $msg" -ForegroundColor Yellow }
function Write-Fail($msg)  { Write-Host "   $msg" -ForegroundColor Red }

function Get-AuthUrl($repo) {
  # El usuario en la URL hace que Git Credential Manager elija esa cuenta
  # (hay varias cuentas de GitHub guardadas en este equipo).
  return $repo -replace "^https://", "https://$($Config.githubUser)@"
}

function Get-FileHash256($path) {
  if (-not (Test-Path $path)) { return "" }
  return (Get-FileHash -Algorithm SHA256 $path).Hash
}

function Get-RemoteBranches($dir) {
  # rama|fecha|autor|asunto, de la mas reciente a la mas antigua
  git -C $dir for-each-ref --sort=-committerdate `
    --format="%(refname:lstrip=3)|%(committerdate:short)|%(authorname)|%(subject)" refs/remotes/origin |
    Where-Object { $_ -notmatch "^HEAD\|" }
}

function Sync-Repo($name, $app, $wanted) {
  Write-Step "$name  ($($app.dir)/)"
  $dir = Join-Path $Workspace $app.dir
  $url = Get-AuthUrl $app.repo

  if (-not (Test-Path (Join-Path $dir ".git"))) {
    Write-Host "   Clonando $($app.repo) ..."
    git clone $url $dir
    if ($LASTEXITCODE -ne 0) { Write-Fail "No se pudo clonar."; return $null }
  } else {
    git -C $dir remote set-url origin $url
  }

  git -C $dir fetch --prune origin
  if ($LASTEXITCODE -ne 0) { Write-Fail "git fetch fallo (revisa acceso/credenciales)."; return $null }

  if ($Latest) { $wanted = (Get-RemoteBranches $dir | Select-Object -First 1).Split("|")[0] }
  if (-not $wanted) { $wanted = $app.branch }

  git -C $dir show-ref --verify --quiet "refs/remotes/origin/$wanted"
  if ($LASTEXITCODE -ne 0) { Write-Fail "La rama '$wanted' no existe en origin. Usa -ListBranches."; return $null }

  $dirty = git -C $dir status --porcelain
  if ($dirty) {
    Write-Warn "El clon tiene cambios locales; no se actualiza ($($app.dir)/ no debe editarse):"
    $dirty | Select-Object -First 10 | ForEach-Object { Write-Warn "  $_" }
    Write-Warn "Revisalos con: git -C $($app.dir) status   (descartar: git -C $($app.dir) checkout -- .)"
    return $wanted
  }

  $before = git -C $dir rev-parse HEAD
  git -C $dir show-ref --verify --quiet "refs/heads/$wanted"
  if ($LASTEXITCODE -eq 0) { git -C $dir checkout --quiet $wanted }
  else { git -C $dir checkout --quiet -b $wanted --track "origin/$wanted" }
  git -C $dir merge --ff-only --quiet "origin/$wanted"
  if ($LASTEXITCODE -ne 0) { Write-Fail "No se pudo avanzar (fast-forward) a origin/$wanted."; return $wanted }

  $after = git -C $dir rev-parse HEAD
  if ($before -eq $after) { Write-Ok "Rama $wanted ya estaba al dia." }
  else {
    Write-Ok "Rama $wanted actualizada. Commits nuevos:"
    git -C $dir log --oneline "$before..$after" 2>$null | Select-Object -First 15 | ForEach-Object { Write-Host "     $_" }
  }
  return $wanted
}

function Install-Deps($name, $app, $isBackend) {
  $appDir = Join-Path $Workspace $app.appDir
  $stamp  = Join-Path $appDir "node_modules\.senses-sync"
  $lock   = Get-FileHash256 (Join-Path $appDir "package-lock.json")
  $schema = if ($isBackend) { Get-FileHash256 (Join-Path $appDir "prisma\schema.prisma") } else { "" }
  $old    = if (Test-Path $stamp) { Get-Content $stamp } else { @("", "") }

  Push-Location $appDir
  try {
    if ($old[0] -ne $lock) {
      Write-Host "   package-lock.json cambio -> npm ci ($name)"
      npm ci --no-audit --no-fund
      if ($LASTEXITCODE -ne 0) { Write-Fail "npm ci fallo en $name"; return }
    } else { Write-Ok "Dependencias de $name al dia." }

    if ($isBackend -and ($old[0] -ne $lock -or $old[1] -ne $schema)) {
      Write-Host "   Regenerando cliente Prisma ..."
      npx prisma generate
    }
    [IO.File]::WriteAllLines($stamp, @($lock, $schema), $Utf8NoBom)
  } finally { Pop-Location }
}

function Set-Junction($link, $target) {
  if (-not (Test-Path $target)) { Write-Warn "Falta $target (instala dependencias)."; return }
  # Get-ChildItem lista la entrada sin seguir el enlace (Test-Path da False si el junction quedo roto).
  $item = Get-ChildItem -Force (Split-Path $link) | Where-Object { $_.Name -eq (Split-Path $link -Leaf) }
  if ($item) {
    if ($item.LinkType -ne "Junction") { Write-Warn "$link existe y no es un junction; no se toca."; return }
    if ($item.Target -contains $target) { return }
    # Borra SOLO el enlace. Nunca Remove-Item -Recurse: en PS 5.1 entra al destino y borra su contenido.
    [IO.Directory]::Delete($link)
  }
  New-Item -ItemType Junction -Path $link -Target $target | Out-Null
  Write-Ok "Junction $link -> $target"
}

# --- Solo listar ramas -------------------------------------------------------
if ($ListBranches) {
  foreach ($name in "frontend", "backend") {
    $app = $Config.$name
    $dir = Join-Path $Workspace $app.dir
    Write-Step "$name  ($($app.repo))   configurada: $($app.branch)"
    if (-not (Test-Path (Join-Path $dir ".git"))) { Write-Warn "No clonado aun. Ejecuta sync primero."; continue }
    git -C $dir fetch --prune --quiet origin
    Get-RemoteBranches $dir | ForEach-Object {
      $b, $date, $author, $subject = $_.Split("|", 4)
      $mark = if ($b -eq $app.branch) { "*" } else { " " }
      "{0} {1,-26} {2}  {3,-16} {4}" -f $mark, $b, $date, $author, $subject
    }
  }
  exit 0
}

# --- Sincronizar -------------------------------------------------------------
$frontBranch = Sync-Repo "frontend" $Config.frontend $Front
$backBranch  = Sync-Repo "backend"  $Config.backend  $Back

function Set-ConfigBranch($name, $branch) {
  # Reemplazo puntual para conservar el formato del JSON (ConvertTo-Json de PS 5.1 lo desordena).
  if (-not $branch -or $Config.$name.branch -eq $branch) { return }
  $Config.$name.branch = $branch
  $json = [IO.File]::ReadAllText($ConfigPath)
  $json = [regex]::Replace($json, "(`"$name`"\s*:\s*\{[^}]*?`"branch`"\s*:\s*`")[^`"]*(`")", "`${1}$branch`${2}")
  [IO.File]::WriteAllText($ConfigPath, $json, $Utf8NoBom)
  Write-Ok "senses.config.json: $name -> $branch"
}
Set-ConfigBranch "frontend" $frontBranch
Set-ConfigBranch "backend"  $backBranch

# .env del backend: la copia persistente vive en Testing/env/backend.env (ignorado por git)
$envSrc = Join-Path $Testing "env\backend.env"
$envDst = Join-Path $Workspace (Join-Path $Config.backend.appDir ".env")
if (-not (Test-Path $envDst)) {
  if (Test-Path $envSrc) { Copy-Item $envSrc $envDst; Write-Ok "Copiado Testing/env/backend.env -> $($Config.backend.appDir)/.env" }
  else { Write-Warn "Falta $($Config.backend.appDir)/.env y no existe Testing/env/backend.env para reponerlo." }
}

if (-not $SkipInstall) {
  Write-Step "Dependencias"
  Install-Deps "frontend" $Config.frontend $false
  Install-Deps "backend"  $Config.backend  $true
}

Write-Step "Enlaces de tests"
Set-Junction (Join-Path $Testing "unit\frontend\node_modules") (Join-Path $Workspace "$($Config.frontend.appDir)\node_modules")
Set-Junction (Join-Path $Testing "unit\backend\node_modules")  (Join-Path $Workspace "$($Config.backend.appDir)\node_modules")
# Herramientas de prueba de Testing/ (incluye los enlaces file: de react/react-dom hacia el frontend)
if (-not (Test-Path (Join-Path $Testing "node_modules\react\package.json"))) {
  Write-Host "   Instalando herramientas de prueba de Testing ..."
  Push-Location $Testing; npm install --no-audit --no-fund; Pop-Location
}

Write-Step "Resumen"
foreach ($name in "frontend", "backend") {
  $dir = Join-Path $Workspace $Config.$name.dir
  $head = git -C $dir log -1 --format="%h %cd %s" --date=short
  "   {0,-9} {1,-20} {2}" -f $name, $Config.$name.branch, $head
}
Write-Host "`nSiguiente (desde Testing/): npm test  (unitarias)  |  npm run e2e  (Playwright)" -ForegroundColor Cyan

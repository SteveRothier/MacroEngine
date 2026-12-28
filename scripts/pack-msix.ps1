#Requires -Version 5.1
<#
.SYNOPSIS
  Assemble a sideloadable MSIX for Caster from a Tauri release build.

.DESCRIPTION
  Tauri 2 bundles NSIS/MSI only. This script stages the release exe + icons +
  AppxManifest (runFullTrust), then calls MakeAppx.exe if the Windows SDK is present.
  Identity Version is taken from package.json (major.minor.patch.0).

.PARAMETER Configuration
  Cargo profile folder under target/ (default: release)

.PARAMETER RequirePack
  Fail if MakeAppx.exe is missing (CI / GitHub Release sideload).

.PARAMETER StoreBuild
  Fail if the manifest Publisher is still the placeholder CN=SteveRothier.
  Also enabled when $env:CASTER_STORE_BUILD is 1/true.

.EXAMPLE
  npm run tauri build
  powershell -File scripts/pack-msix.ps1
#>
param(
  [string]$Configuration = "release",
  [switch]$RequirePack,
  [switch]$StoreBuild
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$tauri = Join-Path $root "src-tauri"
$exe = Join-Path $tauri "target\$Configuration\caster.exe"
$manifestSrc = Join-Path $PSScriptRoot "msix\AppxManifest.xml"
$stage = Join-Path $tauri "target\$Configuration\msix-stage"
$outDir = Join-Path $tauri "target\$Configuration\bundle\msix"

$pkg = Get-Content -Raw (Join-Path $root "package.json") | ConvertFrom-Json
$semver = [string]$pkg.version
if ($semver -notmatch '^(\d+)\.(\d+)\.(\d+)') {
  throw "package.json version must be major.minor.patch, got '$semver'"
}
$msixVersion = "$($Matches[1]).$($Matches[2]).$($Matches[3]).0"
$outMsix = Join-Path $outDir "Caster_${semver}_x64.msix"

if (-not (Test-Path $exe)) {
  throw "Missing $exe - run npm run tauri build first."
}
if (-not (Test-Path $manifestSrc)) {
  throw "Missing manifest template $manifestSrc"
}

$storeBuildRequested = [bool]$StoreBuild
if ($env:CASTER_STORE_BUILD -match '^(1|true|yes)$') {
  $storeBuildRequested = $true
}
$manifestPreview = Get-Content -Raw -Encoding UTF8 $manifestSrc
if ($storeBuildRequested -and $manifestPreview -match 'Publisher="CN=SteveRothier"') {
  throw "Store pack blocked: replace Publisher CN=SteveRothier in scripts/msix/AppxManifest.xml with the Partner Center identity before a Store build."
}
if ($manifestPreview -match 'Publisher="CN=SteveRothier"') {
  Write-Warning "Publisher is still the placeholder CN=SteveRothier. Sideload only - do not upload this MSIX to Partner Center."
}

Write-Host "Staging MSIX payload -> $stage"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Path $stage | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage "Assets") | Out-Null

Copy-Item $exe (Join-Path $stage "caster.exe")
$manifest = Get-Content -Raw -Encoding UTF8 $manifestSrc
$manifest = [regex]::Replace(
  $manifest,
  'Version="[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+"',
  "Version=`"$msixVersion`""
)
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText((Join-Path $stage "AppxManifest.xml"), $manifest, $utf8NoBom)

$icons = Join-Path $tauri "icons"
foreach ($name in @(
    "StoreLogo.png",
    "Square44x44Logo.png",
    "Square150x150Logo.png",
    "Square310x310Logo.png",
    "Wide310x150Logo.png"
  )) {
  $src = Join-Path $icons $name
  if (-not (Test-Path $src)) { throw "Missing icon $src" }
  Copy-Item $src (Join-Path $stage "Assets\$name")
}

$makeAppx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Recurse -Filter MakeAppx.exe -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match '\\x64\\' } |
  Sort-Object FullName -Descending |
  Select-Object -First 1

New-Item -ItemType Directory -Path $outDir -Force | Out-Null

if (-not $makeAppx) {
  $msg = "MakeAppx.exe not found (install Windows 10/11 SDK)."
  if ($RequirePack) { throw $msg }
  Write-Warning $msg
  Write-Host "Staged package root: $stage"
  Write-Host "Create the MSIX with MSIX Packaging Tool or:"
  Write-Host "  MakeAppx pack /d `"$stage`" /p `"$outMsix`""
  exit 0
}

Write-Host "Using $($makeAppx.FullName)"
& $makeAppx.FullName pack /d $stage /p $outMsix /o
if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed with $LASTEXITCODE" }

Write-Host "Wrote $outMsix"
Write-Host "Sideload (dev mode): Add-AppxPackage -Path `"$outMsix`""
Write-Host "Sign with your cert before Store upload / broad sideload."

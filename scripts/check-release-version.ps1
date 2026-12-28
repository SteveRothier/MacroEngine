#Requires -Version 5.1
<#
.SYNOPSIS
  Fail if Caster package versions diverge, or if a v* tag does not match.

.PARAMETER Tag
  Git tag such as v0.1.0. Defaults to $env:GITHUB_REF_NAME when it starts with v.
#>
param(
  [string]$Tag = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$pkg = Get-Content -Raw (Join-Path $root "package.json") | ConvertFrom-Json
$pkgVersion = [string]$pkg.version

$tauri = Get-Content -Raw (Join-Path $root "src-tauri\tauri.conf.json") | ConvertFrom-Json
$tauriVersion = [string]$tauri.version

$cargoText = Get-Content -Raw (Join-Path $root "src-tauri\Cargo.toml")
if ($cargoText -notmatch '(?m)^version\s*=\s*"([^"]+)"') {
  throw "Could not read version from src-tauri/Cargo.toml"
}
$cargoVersion = $Matches[1]

if ($pkgVersion -ne $tauriVersion -or $pkgVersion -ne $cargoVersion) {
  throw "Version mismatch: package.json=$pkgVersion tauri.conf.json=$tauriVersion Cargo.toml=$cargoVersion"
}

if (-not $Tag -and $env:GITHUB_REF_NAME -like "v*") {
  $Tag = $env:GITHUB_REF_NAME
}

if ($Tag) {
  $normalized = $Tag.Trim()
  if ($normalized.StartsWith("v")) {
    $normalized = $normalized.Substring(1)
  }
  if ($normalized -ne $pkgVersion) {
    throw "Tag $Tag does not match package version $pkgVersion"
  }
}

Write-Host "Version OK: $pkgVersion"

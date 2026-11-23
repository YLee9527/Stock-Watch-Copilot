param([switch]$SkipInstall)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') {
    throw 'Run this script on Windows.'
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$targetDir = Join-Path $projectRoot 'src-tauri/target/windows-install'
$previousTargetDir = $env:CARGO_TARGET_DIR
Push-Location $projectRoot
try {
    foreach ($command in @('pnpm.cmd', 'cargo.exe')) {
        if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
            throw "Missing prerequisite: $command. See docs/development/getting-started.md."
        }
    }
    if (-not (Test-Path -LiteralPath 'node_modules/.bin/tauri.cmd')) {
        throw 'Install project dependencies with pnpm install first.'
    }

    # Isolate outputs from ordinary builds and custom Cargo target directories.
    $env:CARGO_TARGET_DIR = $targetDir
    $buildStarted = Get-Date
    & pnpm.cmd tauri build --bundles nsis
    if ($LASTEXITCODE -ne 0) {
        throw "Windows build failed (exit $LASTEXITCODE). Installation skipped."
    }

    $installers = @(Get-ChildItem -LiteralPath (Join-Path $targetDir 'release/bundle/nsis') -Filter '*-setup.exe' |
        Where-Object { $_.LastWriteTime -ge $buildStarted })
    if ($installers.Count -ne 1) {
        throw "Expected one freshly built installer, found $($installers.Count). Installation skipped."
    }
    $installer = $installers[0].FullName
    Write-Host "Installer: $installer"
    if (-not $SkipInstall) {
        Write-Host 'Opening the installer. Close Guanyan Desk from the system tray before upgrading.'
        $process = Start-Process -FilePath $installer -PassThru -Wait
        if ($process.ExitCode -ne 0) {
            throw "Installer exited with code $($process.ExitCode)."
        }
        Write-Host 'Installer completed.'
    }
} finally {
    $env:CARGO_TARGET_DIR = $previousTargetDir
    Pop-Location
}

$ErrorActionPreference = "Stop"

$root = $PSScriptRoot
$public = Join-Path $root "public"
$id = [guid]::NewGuid().ToString("N")

$stage = Join-Path $root ".hosting-build-$id"
$backup = Join-Path $root ".hosting-backup-$id"

$files = @(
    "index.html",
    "formulario.html",
    "activacion.html",
    "gracias.html",
    "valoracion.html",
    "valoracion-informe.html",
    "tyc.html",
    "css/style.css",
    "css/valoracion.css",
    "css/valoracion-informe.css",
    "assets/favicon.ico",
    "img/logo.png",
    "img/hero_bg.png",
    "js/formulario.js",
    "js/sugerencias.js",
    "js/valoracion.js",
    "js/valoracion-informe.js",
    "data/rubros_faro.json",
    "js/activacion.js",
    "js/reenvio.js"
)

# Validate source files
foreach ($file in $files) {
    $source = Join-Path $root $file

    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
        throw "Missing required file: $file"
    }

    $item = Get-Item -LiteralPath $source -Force

    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Unexpected symbolic link: $file"
    }
}

# Protect existing public directory
if (Test-Path -LiteralPath $public) {
    $item = Get-Item -LiteralPath $public -Force

    if (-not $item.PSIsContainer -or
        ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unsafe public directory."
    }

    $links = Get-ChildItem -LiteralPath $public -Recurse -Force |
        Where-Object {
            $_.Attributes -band [IO.FileAttributes]::ReparsePoint
        }

    if ($links) {
        throw "Unexpected links inside public."
    }
}

$previousMoved = $false
$published = $false

try {
    # Build temporary directory
    New-Item -ItemType Directory -Path $stage | Out-Null

    foreach ($file in $files) {
        $source = Join-Path $root $file
        $target = Join-Path $stage $file

        New-Item -ItemType Directory `
            -Path (Split-Path $target -Parent) `
            -Force | Out-Null

        Copy-Item -LiteralPath $source -Destination $target

        # Verify SHA-256
        $sourceHash = (Get-FileHash `
            -LiteralPath $source -Algorithm SHA256).Hash

        $targetHash = (Get-FileHash `
            -LiteralPath $target -Algorithm SHA256).Hash

        if ($sourceHash -ne $targetHash) {
            throw "Integrity verification failed: $file"
        }

        Write-Host "[VERIFIED] $file" -ForegroundColor Green
    }

    # Validate exact inventory
    $result = @(Get-ChildItem `
        -LiteralPath $stage -Recurse -Force -File)

    $actual = @($result | ForEach-Object {
        $_.FullName.Substring($stage.Length + 1).Replace('\', '/')
    })

    $differences = Compare-Object `
        -ReferenceObject $files `
        -DifferenceObject $actual

    if ($differences -or $result.Count -ne $files.Count) {
        throw "Unexpected file inventory."
    }

    $bytes = ($result | Measure-Object Length -Sum).Sum

    # Preserve previous version
    if (Test-Path -LiteralPath $public) {
        Move-Item -LiteralPath $public -Destination $backup
        $previousMoved = $true
    }

    # Promote verified build
    Move-Item -LiteralPath $stage -Destination $public
    $published = $true

    Write-Host ""
    Write-Host "FARO Hosting ready" -ForegroundColor Cyan
    Write-Host "Files: $($result.Count)"
    Write-Host "Size: $([math]::Round($bytes / 1MB, 2)) MB"
    Write-Host "SHA-256: OK"
    Write-Host "Inventory: OK"
    Write-Host "No deployment performed."

}
catch {
    if ($previousMoved -and -not $published) {
        if (-not (Test-Path -LiteralPath $public)) {
            Move-Item -LiteralPath $backup -Destination $public
            Write-Warning "Previous public restored."
        }
        else {
            Write-Warning "Recovery backup preserved: $backup"
        }
    }

    throw
}
finally {
    if (Test-Path -LiteralPath $stage) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}

# Clean backup only after successful replacement
if ($published -and $previousMoved) {
    try {
        Remove-Item -LiteralPath $backup -Recurse -Force
        Write-Host "Previous build cleaned."
    }
    catch {
        Write-Warning "Backup preserved: $backup"
    }
}

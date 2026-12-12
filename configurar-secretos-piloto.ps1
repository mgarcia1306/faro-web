[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$ArchivoEnv)
$ErrorActionPreference = 'Stop'
$proyecto = 'hgffemxgrfpmavwrijwf'
$lineas = @(Get-Content -LiteralPath $ArchivoEnv -Encoding UTF8)
function Leer-Asignacion([string]$nombre) {
    $patron = '^\s*' + $nombre + '\s*=\s*(.+)$'
    $filas = @($lineas | Where-Object { $_ -match $patron })
    if ($filas.Count -ne 1) { throw "Se requiere una sola entrada $nombre en el archivo local." }
    $valor = ([regex]::Match($filas[0], $patron)).Groups[1].Value.Trim()
    if ($valor -match '^\s*(#|$)' -or $valor -in @('""',"''")) { throw "$nombre no tiene valor." }
    return "$nombre=$valor"
}
$salida = @(
    (Leer-Asignacion 'SMTP_USER')
    (Leer-Asignacion 'SMTP_PASSWORD')
    'FARO_ACTIVATION_TRANSPORT=smtp'
    'EMAIL_TEST_MODE=true'
    'EMAIL_TEST_RECIPIENT=faro.radar@gmail.com'
    'PUBLIC_SITE_URL=https://faro-testing.web.app'
    'ALLOWED_ORIGINS=https://faro-testing.web.app,https://faro-testing.firebaseapp.com'
)
$inventario = & supabase secrets list --project-ref $proyecto --output json
if ($LASTEXITCODE -ne 0) { throw 'No se pudo consultar la configuracion de Supabase.' }
$lista = ($inventario -join [Environment]::NewLine) | ConvertFrom-Json
if ('RATE_LIMIT_SECRET' -notin @($lista | ForEach-Object { $_.name })) {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $salida += 'RATE_LIMIT_SECRET=' + [Convert]::ToBase64String($bytes)
}
$temporal = [IO.Path]::GetTempFileName()
try {
    [IO.File]::WriteAllLines($temporal, [string[]]$salida, (New-Object Text.UTF8Encoding($false)))
    & supabase secrets set --project-ref $proyecto --env-file $temporal
    if ($LASTEXITCODE -ne 0) { throw 'Fallo la configuracion. Detener antes de publicar.' }
} finally {
    Remove-Item -LiteralPath $temporal -Force
}

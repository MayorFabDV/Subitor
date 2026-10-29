# Sincronización de binarios desde Loquendo Studio a resources/
#
# Copia los binarios que Subitor reutiliza desde el repo de Loquendo Studio
# (no se commitean: están en .gitignore).
#
# Uso:
#     powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/sync-binaries.ps1
#     powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/sync-binaries.ps1 -Loquendo "D:\otra\ruta"

param(
    [string]$Loquendo = "D:\Desarrollo\tareas_y_proyectos\Proyectos\Loquendo Studiov1.0"
)

$ErrorActionPreference = "Stop"
$dest = Join-Path $PSScriptRoot "..\resources"
New-Item -ItemType Directory -Force -Path (Join-Path $dest "models") | Out-Null

$origenBin = Join-Path $Loquendo "backend\bin"
$mapas = @(
    @{ archivo = "whisper-cli.exe";    destino = "" },
    @{ archivo = "whisper.dll";        destino = "" },
    @{ archivo = "ggml.dll";           destino = "" },
    @{ archivo = "ggml-base.dll";      destino = "" },
    @{ archivo = "ggml-cpu-x64.dll";   destino = "" },
    @{ archivo = "ffmpeg.exe";         destino = "" },
    @{ archivo = "ffprobe.exe";        destino = "" },
    @{ archivo = "ggml-small.bin";     destino = "models" }
)

foreach ($m in $mapas) {
    $src = Join-Path $origenBin $m.archivo
    if ($m.destino) {
        $dst = Join-Path (Join-Path $dest $m.destino) $m.archivo
    } else {
        $dst = Join-Path $dest $m.archivo
    }
    if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination $dst -Force
        Write-Host "OK  $($m.archivo)"
    } else {
        Write-Host "FALTA $($m.archivo) en $($src)" -ForegroundColor Yellow
    }
}

Write-Host ""
Write-Host "Listo. Verifica: $dest"
# resources/

Binarios con licencia propia, NO commiteados (ver .gitignore).

Ejecuta `../scripts/sync-binaries.ps1` para copiarlos desde el repo de Loquendo Studio:

- `whisper-cli.exe` embebido 64-bit (whisper.cpp, MIT) + `models/ggml-small.bin`
- `ffmpeg.exe` / `ffprobe.exe` (GPL: se invocan como subproceso, no se linkean)
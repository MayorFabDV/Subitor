# Subitor

Editor de subtítulos con Whisper local. Extraído del módulo de Whisper de Loquendo Studio.

- **Free**: transcribir con Whisper, editar clic-a-clic sobre el timeline, exportar SRT ilimitado (3 transcripciones/día).
- **Premium (pago único)**: exportar **ASS** con estilos y efectos, plantillas vertical/horizontal, modelos grandes de Whisper, transcripciones ilimitadas.

Todo local: nada sube a la nube.

## Requisitos para desarrollo

1. `npm install`
2. Copiar binarios desde el repo de Loquendo (una vez):

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/sync-binaries.ps1
   ```

   Copia `whisper-cli.exe`, `ffmpeg.exe`, `ffprobe.exe` y `ggml-small.bin` a `resources/`.

3. `npm start`

## Estructura

```
main.cjs                proceso principal (ventana, protocolo subitor://, IPC)
preload.cjs             contextBridge (contextIsolation ON)
src/main/               lógica de proceso principal
  whisper.js            transcripción Whisper.cpp (spawn + progreso)
  ffmpeg.js             extracción de audio del video + duración
  ass.js                motor SRT->ASS (port JS de generar_ass.py)
  license.js            licencia premium (pago único)
  quota.js              cuota diaria de transcripciones free
  ipc.js                canales IPC -> renderer
  paths.js              resolución de rutas de binarios
src/renderer/           UI (VANILLA JS, sin framework)
  js/timeline.js        clic-a-clic + drag de bloques
  js/player.js          preview de video sincronizado
  js/editor.js          lista/edición de subtítulos (split/merge)
  js/export.js          generación SRT (y ASS vía main)
  js/preview.js         previsualización del estilo ASS sobre el video
  js/license.js         estado free/premium en la UI
  js/app.js             orquestación
resources/              GITIGNORED: binarios copiados desde Loquendo
scripts/sync-binaries.ps1
```

## Diferencias mínimas entre preview y export

El preview usa el mismo estilo resuelto que el export, por lo que la lógica de color, fade, posición y modo es consistente. No obstante, el navegador y libass no renderizan texto exactamente igual.

Pueden aparecer diferencias mínimas en:

- fuentes no disponibles en el sistema (fallback automático)
- wrapping de líneas largas
- contorno y sombra por diferencias entre CSS y ASS

Para reducirlas:

- usa fuentes estándar del sistema (Arial, Verdana, Tahoma, Georgia, Impact, etc.)
- evita líneas excesivamente largas
- evita valores muy altos de outline/shadow

El preview es una aproximación visual útil para edición, pero el archivo ASS exportado es la referencia final. Si un texto o estilo no está disponible en el sistema, se fuerza un fallback seguro para asegurar que el export siga siendo válido.

## Notas de producción

- Los binarios van en `extraResources` y `asarUnpack` (igual que Loquendo).
- ffmpeg/whisper se ejecutan como **subprocesos separados** (ffmpeg es GPL: no se linkea, se invoca).
- La validación de cuota/licencia vive en el **proceso principal**, nunca en el renderer.
- La licencia MVP es un placeholder; el esquema real (claves firmadas) está pendiente.
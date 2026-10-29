# AGENTS.md — Guía para Agentes de IA

Documento de referencia para que agentes de IA (o devs) trabajen en **Subitor** sin romper nada.

## Qué es Subitor

Editor de subtítulos **local** con Whisper.cpp para Windows (10/11, 64 bits). Genera y edita subtítulos a partir de cualquier video/audio:

- **Importar video/audio** → ffmpeg extrae el audio.
- **Transcribir** → whisper-cli (whisper.cpp) genera SRT.
- **Editar** → clic-a-a-clic sobre el timeline con preview de video sincronizada (bloques arrastrables, split/merge).
- **Exportar** → **SRT** (free) y **ASS** (premium: estilos, plantillas vertical/horizontal, efectos `\fad`).

Modelo de negocio: **SRT es el gancho, ASS es el producto.** Licencia desvinculada temporalmente (ver invariantes).

Ruta raíz del repo: `D:\Desarrollo\tareas_y_proyectos\Proyectos\subitor`

## Stack y arquitectura

| Capa | Archivos | Notas |
|------|----------|-------|
| Proceso principal | `main.cjs`, `src/main/*.js` (ipc, whisper, ffmpeg, ass, license, quota, paths) | Autoridad: cuotas, licencia, fs, dialogs, binarios |
| Preload | `preload.cjs` | `contextBridge` → `window.subitor`; contextIsolation ON, nodeIntegration OFF |
| Renderer | `src/renderer/` (index.html, css/, js/{app,editor,timeline,player,export,license}.js) | Vanilla JS, SIN frameworks, SIN acceso a fs |
| Binarios | `resources/` (gitignored) | Whisper.cpp, ffmpeg/ffprobe, modelos ggml |
| Empaquetado | `package.json` (`electron-builder`) | `extraResources` + `asarUnpack` de `resources/**` |

Rutas "bulletproof" de binarios en `src/main/paths.js`: desarrollo → `resources/` del repo; empaquetado → `process.resourcesPath/resources`.

## Comandos

```bash
npm start          # desarrollo (Electron)
npm run check      # node --check de main.cjs y preload.cjs
npm run build      # portable
npm run build:nsis # instalador
```

No hay lint ni tests. Verificación manual: `npm start` y probar el flujo importar → transcribir → editar → exportar, más `node --check <archivo>` para sintaxis.

### Sincronizar binarios desde Loquendo Studio

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/sync-binaries.ps1
```

Copia desde `backend/bin` de Loquendo: `whisper-cli.exe`, `whisper.dll`, `ggml.dll`, `ggml-base.dll`, `ggml-cpu-x64.dll`, `ffmpeg.exe`, `ffprobe.exe` y `models/ggml-small.bin`.

## Invariantes que NO cambiar sin permiso

- **`whisper-cli.exe` NO es standalone**: requiere `whisper.dll` + `ggml.dll` + `ggml-base.dll` + `ggml-cpu-x64.dll` junto a él. Si falta alguna, el exe sale con `0xC0000135` (DLL no encontrada) sin imprimir nada.
- **Validación de cuota/licencia SIEMPRE en el proceso principal** (`src/main/`), nunca en el renderer. El renderer no tiene fs.
- **ASS es el producto**: el gate premium vive en `src/main/ipc.js` (`subitor:export-ass`) vía `license.isPremium()`.
- **El preview NUNCA calcula estilos ASS en el renderer**: `src/renderer/js/preview.js` pide el estilo ya resuelto a `src/main/ass.js` (`resolverEstilo`, vía `subitor:resolver-estilo`), que es la MISMA función que usa `generar()` en el export. Al tocar estilos: `ass.js` primero, y colores/posición se traducen en un solo sitio (`hexToAss` + `POSICIONES`). Los overrides del renderer llegan como `{color, colorContorno, fuente, posicion}` (colores en `#RRGGBB` CSS). Excepción asumida: en la posición "abajo" el preview sube el subtítulo `CONTROLES_VIDEO_PX` (altura de la barra nativa de `<video controls>`) para que no lo tape; es un añadido SOLO del preview, no del ASS.
- **`LICENCIA_HABILITADA`** en `src/main/license.js`: `false` = todo desbloqueado (dev); `true` reactiva el paywall (ASS premium + cuota diaria free).
- Cuota diaria free = **3 transcripciones** (`src/main/quota.js`, persiste en `userData/quota.json`).
- ffmpeg/whisper se lanzan como **subproceso separado** (ffmpeg es GPL: no se linkea, se invoca). Nunca embeber/estático.
- Preview de video por **protocolo `subitor://`** (mapa `videoMap` en `main.cjs` → `net.fetch(file://...)` con headers). NO abrir `file://` directo en el renderer.
- El `modelo` ggml y el binario `whisper-cli` deben pinarse a la **misma versión** de whisper.cpp (el formato ggml cambia entre builds).
- **CSS**: la regla `[hidden] { display: none !important; }` es OBLIGATORIA: `.modal`, `.aviso` y `.progreso` usan atributo `hidden` y sin esa regla quedan visibles eternamente (display:flex los gana).
- **CSP** (`script-src 'self'`): no usar `onclick=` inline; todos los eventos se atan con `addEventListener` en `app.js`.
- Los binarios en `resources/` están en `.gitignore`; no commitear nunca.

## Flujo estándar al tocar funcionalidad

1. `src/renderer` pide por `window.subitor.*` (invoke).
2. `src/main/ipc.js` valida (quota/licencia) y delega en `whisper.js` / `ffmpeg.js` / `ass.js`.
3. El renderer renderiza y actualiza timeline (`AppTimeline.render()`) y lista (`AppEditor.render()`).
4. El estilo ASS solo se edita en `src/main/ass.js` (`ESTILOS`, `FUENTES`, `POSICIONES`, `resolverEstilo`); la UI del renderer solo recoge valores y los pinta como CSS.

Notas relevantes:
- **Pistas**: `window.App.pistas = { original, traduccion }`. `window.App.subs` es SIEMPRE la referencia a la pista activa. Cada pista guarda su propia `base` (sin límite de palabras) para que el selector "Palabras" funcione por separado. El selector `#selPista` alterna entre ambas y salva la actual.
- **Palabras por subtítulo**: `editor.limitarPalabras(max)` divide sobre la base de la pista activa; "Sin límite" recompone solo si hay base. Ediciones manuales (`update/split/mergeNext/add/remove`) invalidan la base de esa pista (`base = null`).
- **Traducción de pista**: "Transcribir" → pista `original`; "Traducir al inglés" → re-transcribe con `--translate` y llena pista `traducción`. Se puede alternar y exportar con "Descargar traducción (SRT)" y "Descargar traducción (ASS)" (esta última Premium, mismo estilo que el preview, nombre `video.en.ass`). Se quitó `chkTraducir` del UI.

## Trampas frecuentes

- Falta de `fs.mkdirSync(userData)` antes de escribir → `ENOENT` silencioso en IPC (ya resuelto en license/quota; replicar si se añade otro archivo en userData).
- Errores del main lanzados con propiedades custom (p. ej. `codigo`) NO llegan al renderer por IPC: solo `message`. El renderer no debe depender de props custom.
- Textos en mayúsculas con `toUpperCase()` al validar códigos: normalizar input antes.
- Windows PowerShell 5.1: no usar `&&`, usar `if ($?) {}`; escapar rutas y revisar el drive letter.
- **`-ml` sin `-sow` parte palabras a mitad** (whisper.cpp corta por caracteres): si se toca `maxChars`/`-ml` en `whisper.js`, mantener siempre `-sow` (`--split-on-word`) en los args. El límite de palabras por subtítulo es post-proceso del renderer (`AppEditor.limitarPalabras`), no de whisper.cpp (que no tiene esa opción).
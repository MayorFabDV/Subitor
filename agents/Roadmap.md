# Subitor — Roadmap

> Editor de subtítulos local con Whisper.cpp. **SRT es el gancho, ASS es el producto.**
> Estado actual: MVP funcional en local (Fase 1 en curso). Fecha: 2026-09-23.

## Visión

App de escritorio (Windows, 64 bits) para convertir cualquier video/audio en subtítulos profesionales con IA, **todo local** (privacidad real, sin APIs de pago). Free = transcribir + editar + exportar SRT ilimitado. Premium (pago único) = ASS con estilos y plantillas + modelos grandes + transcripciones ilimitadas.

## Hecho ✅

- [x] Esqueleto repo: main/preload/renderer + IPC con `contextIsolation`.
- [x] Importar video/audio con diálogo nativo y preview por protocolo `subitor://` (soporta seek).
- [x] Extracción de audio con ffmpeg (16 kHz mono).
- [x] Transcripción con whisper-cli (whisper.cpp) + parseo SRT a modelo `[{start,end,text}]`.
- [x] Timeline clic-a-clic: bloques, selección, drag de bordes (inicio/fin), playhead sincronizado.
- [x] Editor de lista: editar texto, dividir en playhead, unir con siguiente, añadir/eliminar.
- [x] Motor ASS en JS (port de `generar_ass.py`): modos normal/creepy/tutorial/gameplay, efectos `\fad`, plantillas vertical/horizontal, limpieza de repeticiones de Whisper.
- [x] Exportar SRT (free) y ASS (premium, gated en main).
- [x] Cuota diaria free (3 transcripciones) y licencia, ambas validadas en el proceso principal.
- [x] Sincronización de binarios desde Loquendo Studio (`scripts/sync-binaries.ps1`), incluidas `whisper.dll` y `ggml*.dll`.
- [x] Cancelación de transcripción: botón "Transcribir" ↔ "Cancelar", kill inmediato de Whisper/ffmpeg (`SIGKILL`), limpieza de temporales y mensajes de estado.
- [x] Panel de estilo ASS en vivo: modos con personalidad propia (color/tamaño/contorno/sombra/fade), 2 color pickers (texto y contorno), desplegable de 10 fuentes (solo las instaladas) y 3 posiciones (arriba/centro/abajo). El preview pide el estilo resuelto al proceso principal (`ass.resolverEstilo` vía IPC), la misma función que usa el export, así que no pueden divergir.
- [x] **Validación de fuente antes de exportar** (`ass.fuenteSegura`): sin comas/saltos de línea (romperían la línea `Style:` de ASS), sin nombres vacíos o disparatados → fallback a `Arial`. El renderer aplica la misma regla comprobando además que la fuente esté instalada, así preview y export usan el mismo nombre. Documentado en el README el alcance real del preview (no es pixel-perfect frente a libass).
- [x] **Nota de diferencia visual mínima aceptable**: preview/export se resuelven desde la misma fuente de verdad (`resolverEstilo`), pero el navegador y libass no renderizan texto exactamente igual en traceo de líneas largas, fallback de fuentes o outline/shadow. La diferencia queda documentada y se acepta como una limitación de render, no de lógica.
- [x] **Traducir a inglés** (`--translate` de whisper.cpp): checkbox "Traducir a inglés" junto al selector de Idioma. Whisper traduce cualquier idioma detectado **hacia inglés** (único destino soportado por whisper.cpp). Para mejor precisión conviene fijar el idioma de origen (p. ej. Español) en vez de Auto. Cambios: `whisper.js` (`--translate`), `ipc.js` (`opts.traducir`), `index.html`/`app.css` (checkbox) y `app.js` (envío).
- [x] **Guardia de traducción con modelos English-only**: con `ggml-*.en.bin` whisper-cli **ignora** `--translate` (warning por stderr, exit 0), así que no se puede prometer traducción. `whisper.esModeloSoloIngles()` lo detecta en el main (que omite el flag y devuelve `aviso`), `estadoCompleto` expone `soloIngles` por modelo, y la UI deshabilita la casilla con el motivo (también si el origen ya es inglés). El mensaje final indica si se tradujo o, si no, por qué no.
- [x] **Fix palabras partidas**: `-ml` (límite de caracteres por segmento) cortaba a mitad de palabra (ast/illero, vier/nes). Se añade `-sow` (`--split-on-word`) a los args de whisper-cli: mantiene el límite de longitud pero corta solo en límites de palabra. Verificado con audio de prueba (`-ml 42` partía 5 palabras; `-ml 42 -sow` ninguna).
- [x] **Palabras por subtítulo (1-10)**: desplegable "Palabras" en el panel de Subtítulos (`Sin límite` + 1-10). `AppEditor.limitarPalabras()` re-segmenta la lista en el renderer: los bloques que superan el máximo se parten en trozos equilibrados y su duración se reparte en proporción a los caracteres. Se aplica al cambiar el desplegable y automáticamente tras transcribir. No recombina hacia arriba (sin undo todavía).
- [x] **Seek hacia delante del video**: el protocolo `subitor://` ahora sirve con **Range real** (`src/main/servir.js` → 206 + `Content-Range`), porque `net.fetch(file://)` devolvía 200 sin `Content-Range` y Chromium colgaba el adelanto (solo se podía retroceder).
- [x] **Preview fiel al export (fix de overrides)**: los overrides de color/fuente/posición del preview viajan bajo la clave `{ overrides }` (antes se esparcían en la raíz y el preview los ignoraba, divergiendo del ASS). Además se fijan los 4 márgenes de `.overlay` para que el padding por defecto no desplace la posición central.
- [x] **Dividir subtítulo reparte el texto**: `AppEditor.split()` parte las palabras por la mitad (antes ponía el texto completo en ambos trozos). `AppEditor.reasignarIds()` sincroniza el contador tras cargas masivas (transcribir/limitar) para no duplicar ids.
- [x] **Limpieza de temporales**: el SRT intermedio de whisper se borra tras transcribir (antes se acumulaba en `%TEMP%\subitor`).
- [x] **Preview por encima de la barra de reproducción**: en la posición "abajo" el preview eleva el subtítulo `CONTROLES_VIDEO_PX` (56 px, alto de la barra nativa de `<video controls>`) para que no lo tape. Solo afecta al preview; el ASS exportado no cambia.

## Fase 1 — MVP estable (AHORA)

Prioridad de valor para tener algo vendible:

- [x] **Importar SRT existentes** para editarlos (diálogo nativo + parser robusto con soporte BOM/CRLF + render inmediato en timeline/editor sin necesidad de re-transcribir). Queda pendiente importador ASS.
- [x] **Formato de proyecto `.subito`** (video ref + subtítulos de ambas pistas + estilos + límites) con guardar/abrir sesión nativa (`Ctrl+S`, `Ctrl+O`).
- [ ] **Corrección de calidad Whisper** aplicada a la transcripción por defecto (limpiar repeticiones + puntuación) antes de mostrarla; hoy solo se usa en ASS.
- [x] **Atajos de teclado y Undo/Redo**: play/pausa con `Espacio`, dividir con `Ctrl+D`/`Ctrl+K`, borrar con `Supr`, navegar con flechas, y pila de historial de 50 pasos con `Ctrl+Z` / `Ctrl+Y`.
- [x] **ASS exportado idéntico a la previsualización**: unificados `modo`+plantilla, alignment/márgenes reales en el export y escala medida sobre el frame visible (sin letterbox) — el estilo ya se resuelve en un solo sitio (`ass.resolverEstilo`) y el fade del modo se ve en el preview; queda **pendiente de revisión visual por el usuario** antes de dar ASS por estable.
- [ ] **Traducción instantánea de texto (Online & Multi-idioma)**:
  - Traduce el array de subtítulos existentes en **1-2 segundos** en lugar de re-procesar todo el audio con Whisper (evita esperas de 8-15 min).
  - Conserva **exactamente los mismos timestamps (`start` y `end`)** de cada bloque del original.
  - **Multi-idioma**: permite elegir el idioma de destino (inglés, portugués, francés, alemán, italiano, etc.), superando la limitación de whisper-cli que solo traduce hacia inglés.
  - Se integra en el proceso principal (`src/main/traduccion.js`) con arquitectura de proveedores (dejando la base lista para conectar modelos offline locales en Fase 2).
  - Llena directamente la pista `traduccion` para previsualizar y exportar en SRT o ASS.
- [ ] Detección automática de idioma por defecto (hoy `auto` en whisper-cli).
- [ ] Pulido UX: visualización de tiempo legible en la lista (mm:ss.mmm), y el "aviso" de binarios solo cuando realmente falta alguno.

## Fase 2 — Diferenciación / monetizable

- [ ] **Esquema real de licencias**: claves firmadas (llave privada fuera del repo) y validación de integridad; liberar `LICENCIA_HABILITADA`.
- [ ] **Transcripción online (Cloud / Whisper API / Groq)**: alternativa ultrarrápida en la nube para videos largos como funcionalidad Premium.
- [ ] **Traducción de texto offline (Local)**: modelos de traducción locales tipo MarianMT / Bergamot o soporte para LLM local (Ollama) para mantener la privacidad 100% offline.
- [ ] **Modelos grandes bajo demanda**: `medium`/`large-v3` descargables a `%LOCALAPPDATA%\Subitor\models` con checksum, solo premium; pequeño gratis embarcado.
- [ ] **GPU/CUDA opcional**: `whisper-cli` con CUDA como variante premium; `WhisperService` ya acepta el binario por ruta.
- [ ] **Plantillas ASS editables**: colores, posiciones y tipografía ya están en la UI (ver "Hecho"); falta el ajuste de **márgenes/tamaño manual** y **guardado como recetas**; formatos vertical TikTok/Reels y horizontal YouTube.
- [ ] **Karaoke por palabra** (`\k`) como extra premium opcional (el port `generar_ass.py` ya no lo usa por rendimiento en Kdenlive; en Subitor puede ser opcional).
- [ ] **Efectos para los subtítulos**: fades, karaoke `\k` por palabra y animaciones de entrada/salida — visibles en la previsualización y exportados idénticos al ASS.
- [ ] **Selector de efectos en la UI** (dropdown junto al de Modo, igual que `selModo` con creepy/tutorial/gameplay): elegir efecto/fade por subtítulo o global, y que aplique igual en preview y export.
- [ ] Soporte de **VTT** (y prolongación de `guardar-texto` para cualquier extensión textual).

## Fase 3 — Lanzamiento comercial

- [ ] Página/landing de venta (puede empezar en Gumroad/LemonSqueezy): pago único + clave.
- [ ] Instalador NSIS + portable firmados (revisar certificado).
- [ ] Limpieza de `npm audit` (hoy 2 vulnerabilidades high en devDeps).
- [ ] **Cruz de venta** Subitor ↔ Loquendo Studio (botón "probaste Loquendo Studio también" y viceversa).
- [ ] Revisión de cumplimiento **ffmpeg GPL**: se distribuye como subproceso separado (sin link), pero documentar obligaciones.
- [ ] Tests manuales en: Win10/Win11, video con audio en stereo/5.1, mp4/mkv/webm, español/inglés.

## Decisiones pendientes

- [ ] Nº exacto de transcripciones free (hoy 3/día) — calibrar con uso real.
- [x] Mecanismo de entrega de clave post-compra — decidido: LemonSqueezy cobra, el Worker expide la clave (opción B).
- [ ] Si el `.subito` almacena referencia al video absoluta o copia de trabajo.
- [ ] Bing/web de modelos grandes: verificar tamaños (small ~460 MB, medium ~1.5 GB, large-v3 ~3 GB) y no embeber en instalador.
- [ ] Whitelist de `privacy`: confirmar que nada del renderer sale a la red (CSP bloquea dominio remoto por defecto).

### Modelo de licencias (decidido)

1. **Offline real**: clave firmada con Ed25519; la app la valida con clave pública sin internet.
2. **Worker solo para límites**: cuenta máquinas por licencia (`maxMachines = 2`). La app verifica la firma localmente; el Worker solo se toca en activación y revocaciones.
3. **machineId**: SHA-256 de `os.hostname()` + `machineId` del registro Windows. Regenerable desde la UI con confirmación (evita bloqueos por reinstall).
4. **Activación del paywall**: `LICENCIA_HABILITADA` pasa a `true` después de desplegar Worker y claves, en un PR separado.
5. **LemonSqueezy (Opción B)**: solo cobra; webhook de pago → Worker expide la clave Ed25519 y la entrega (email/custom data).

## No hacer (scope cut)

- Anuncios dentro de Subitor (eso pertenece a Loquendo).
- Marca de agua en SRT free (el free debe ser genuinamente útil).
- Múltiples productos fragmentados: solo Subitor + Loquendo Studio.
- CDN/API de pago como dependencia core (Whisper local es el diferencial).
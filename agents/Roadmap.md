# Subitor — Roadmap

> Editor de subtítulos local con Whisper.cpp. **SRT es el gancho, ASS es el producto.**
> Estado actual: MVP funcional en local (Fase 1 en curso). F01–F17 corregidos en la superficie y casos verificados; importación SRT en el cabezal implementada como función independiente. Actualizado: 2026-11-17.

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
- [x] Cancelación de transcripción: botón "Transcribir" ↔ "Cancelar", operación correlacionada por ID y emisor, terminación de hijos propios y limpieza de temporales. La exclusión se conserva hasta confirmar la salida; cierre coordinado de Electron con plazo y terminación del árbol por PID en Windows.
- [x] Panel de estilo ASS en vivo: modos con personalidad propia (color/tamaño/contorno/sombra/fade), 2 color pickers (texto y contorno), desplegable de 10 fuentes (solo las instaladas) y 3 posiciones (arriba/centro/abajo). El preview pide el estilo resuelto al proceso principal (`ass.resolverEstilo` vía IPC), la misma función que usa el export, así que no pueden divergir.
- [x] **Validación de fuente antes de exportar** (`ass.fuenteSegura`): sin comas/saltos de línea (romperían la línea `Style:` de ASS), sin nombres vacíos o disparatados → fallback a `Arial`. El renderer aplica la misma regla comprobando además que la fuente esté instalada, así preview y export usan el mismo nombre. Documentado en el README el alcance real del preview (no es pixel-perfect frente a libass).
- [x] **Nota de diferencia visual mínima aceptable**: preview/export se resuelven desde la misma fuente de verdad (`resolverEstilo`), pero el navegador y libass no renderizan texto exactamente igual en traceo de líneas largas, fallback de fuentes o outline/shadow. La diferencia queda documentada y se acepta como una limitación de render, no de lógica.
- [x] **Traducir a inglés** (`--translate` de whisper.cpp): botón "Traducir a inglés" que re-transcribe el audio y llena la pista Traducción; "Transcribir" llena Original. Whisper solo traduce **hacia inglés**. El selector de pista permite alternar, editar y exportar cada una. Para mejor precisión conviene fijar el idioma de origen en vez de Auto.
- [x] **Guardia de traducción con modelos English-only**: con `ggml-*.en.bin` whisper-cli ignora `--translate`. `whisper.esModeloSoloIngles()` lo detecta en main, que omite el flag y devuelve `aviso`; `estadoCompleto` expone `soloIngles` y la UI deshabilita el botón de traducción con el motivo.
- [x] **Fix palabras partidas**: `-ml` (límite de caracteres por segmento) cortaba a mitad de palabra (ast/illero, vier/nes). Se añade `-sow` (`--split-on-word`) a los args de whisper-cli: mantiene el límite de longitud pero corta solo en límites de palabra. Verificado con audio de prueba (`-ml 42` partía 5 palabras; `-ml 42 -sow` ninguna).
- [x] **Palabras por subtítulo (1-10)**: desplegable "Palabras" (`Sin límite` + 1-10). Divide en trozos equilibrados con reparto temporal por caracteres y recompone desde la base canónica de cada pista al aumentar/quitar el límite. Ediciones manuales invalidan conservadoramente esa base; Undo/Redo la restaura. Las bases se persisten en `.subito` v2 y no se infieren en archivos antiguos. Se aplica automáticamente tras transcribir/importar SRT tradicional; la importación en el cabezal no resegmenta automáticamente.
- [x] **Seek hacia delante del video**: el protocolo `subitor://` ahora sirve con **Range real** (`src/main/servir.js` → 206 + `Content-Range`), porque `net.fetch(file://)` devolvía 200 sin `Content-Range` y Chromium colgaba el adelanto (solo se podía retroceder).
- [x] **Preview fiel al export (fix de overrides)**: los overrides de color/fuente/posición del preview viajan bajo la clave `{ overrides }` (antes se esparcían en la raíz y el preview los ignoraba, divergiendo del ASS). Además se fijan los 4 márgenes de `.overlay` para que el padding por defecto no desplace la posición central.
- [x] **Dividir subtítulo reparte el texto**: `AppEditor.split()` parte las palabras por la mitad (antes ponía el texto completo en ambos trozos). `AppEditor.reasignarIds()` sincroniza el contador tras cargas masivas (transcribir/limitar) para no duplicar ids.
- [x] **Limpieza de temporales**: el SRT intermedio de whisper se borra tras transcribir (antes se acumulaba en `%TEMP%\subitor`).
- [x] **Preview por encima de la barra de reproducción**: en la posición "abajo" el preview eleva el subtítulo `CONTROLES_VIDEO_PX` (56 px, alto de la barra nativa de `<video controls>`) para que no lo tape. Solo afecta al preview; el ASS exportado no cambia.

## Estado de calidad y última entrega

- **F01–F12 corregidos**: referencia de pista activa, Undo/Redo y selección por pista, validación temporal compartida, división de filas, recomposición conservadora, arrastres transaccionales, resultados asíncronos de transcripción, propiedad/cancelación de procesos, cierre coordinado, persistencia de bases y carga atómica de proyectos.
- **F12 validado manualmente**. `.subito` v2 conserva bases y admite v1/legado; proyecto inválido o fallo inesperado conserva el documento anterior. Un medio ausente/inaccesible/no reproducible carga sin video y mantiene su referencia para guardar.
- **Importar SRT en el cabezal** implementado fuera de la auditoría F01–F24: botón propio, destino mediante el selector existente, captura de pista/cabezal al inicio, suma temporal sin redondeo, orden estable e IDs únicos, conservación del contenido anterior y una acción de Undo/Redo. Invalida solo la base de destino y descarta respuestas obsoletas por cambio de pista/documento o solicitud posterior.
- **F13 corregido: texto ASS seguro**. Saltos reales LF/CRLF/CR → `\N`; llaves del usuario → fullwidth `｛`/`｝`; barra ante N/n/h literales → `＼`. El serializador se aplica antes de los fades de la aplicación, conserva tiempos/estilos y no cambia texto interno, proyectos, SRT ni preview. La sustitución visual se documenta porque ASS no ofrece un escape literal universal; NUL se rechaza explícitamente.
- **F14 corregido: tiempos de exportación**. Redondeo decimal al más cercano con empate hacia arriba (SRT 1 ms, ASS 10 ms), con enteros compartidos entre validación y escritura. Acarreos exactos y rechazo de intervalos colapsados o fuera del perfil de compatibilidad, sin modificar el modelo, F04 ni F13. Perfil ASS de 0–595 horas; SRT admite horas multidígito int32 y limita la duración por bloque al int32 en ms del lector FFmpeg. Detalles y justificación en el README.
- **F15 corregido: fade del preview**. La ocultación de un subtítulo anterior se cancela al mostrar texto y su callback verifica generación, ciclo, contexto y DOM antes de actuar. Las salidas legítimas no se reinician con cada actualización; los saltos notifican el tiempo inmediatamente y los eventos nativos de búsqueda/pausa/reproducción sincronizan el preview. Destrucción/reinicialización limpian temporizadores/listeners e ignoran resultados de ciclos anteriores, conservando los fades y estilos existentes.
- **F16: casos estructurales reproducibles corregidos**. Todos los textos solapados de la pista vigente, espacios/saltos conservados, overlay sobre el frame sin bandas negras, escala y márgenes por eje, estilos asíncronos correlacionados y fuente de proyecto conservada en el selector/exportador. La resolución virtual sigue siendo la misma y no cambian plantillas ni políticas F13/F14. El informe original no está disponible en el repositorio: alcance y límites se documentan desde la descripción recibida. Se conserva el fade global de F15; no se promete replicar toda la composición de colisiones/fades por evento de libass.
- **F17: vías IPC/modelos y protocolo reproducidas protegidas**. Catálogo explícito de identificadores, contención canónica y rechazo de enlaces/junctions en modelos, esquema de opciones nativas y guardia de emisor/frame/URL. Medios autorizados por main y por ventana, con revalidación compartida en transcripción y `subitor://`; el protocolo también comprueba propietario y origen. Se mantiene F08–F10 y la política existente de modelos, sin implementar licencias ni gestión de descarga/eliminación. Alcance y riesgos de integridad/TOCTOU ante un atacante local con escritura quedan documentados.
- **Última suite completa: 614 aprobadas, 0 fallos, 0 omitidas** (las 524 anteriores + 90 de F17), ejecutada con `--test-concurrency=1` sin eliminar casos ni ampliar plazos. Los 79 casos iniciales de F17 se conservan; su integración usa Electron/FFmpeg reales y un doble de Whisper. También pasaron `npm run check`, sintaxis del JS modificado y `git diff --check`.
- Comandos, perfiles de compatibilidad y verificación manual: [README](../README.md). F18–F24 y la transcripción por tramos siguen pendientes; esperar autorización antes de continuar con F18.

## Fase 1 — MVP estable (AHORA)

Prioridad de valor para tener algo vendible:

- [x] **Importar SRT existentes** para editarlos (diálogo nativo + parser robusto con soporte BOM/CRLF + render inmediato en timeline/editor sin necesidad de re-transcribir). Queda pendiente importador ASS.
- [x] **Importar SRT en el cabezal** de forma aditiva en Original o Traducción, incluida una pista vacía, sin reemplazar contenido. Cancelación/SRT vacío/inválido no alteran el documento; solapamientos válidos y tiempos posteriores al final del video no se descartan.
- [x] **Formato de proyecto `.subito` v2** (referencia multimedia + ambas pistas y sus bases + estilos + límite + pista activa), con guardar/abrir (`Ctrl+S`, `Ctrl+O`), validación integral, carga atómica y compatibilidad v1/legado. Undo/Redo pertenece a la sesión y no se persiste.
- [ ] **Corrección de calidad Whisper** aplicada a la transcripción por defecto (limpiar repeticiones + puntuación) antes de mostrarla; hoy solo se usa en ASS.
- [x] **Atajos de teclado y Undo/Redo**: play/pausa con `Espacio`, dividir con `Ctrl+D`/`Ctrl+K`, borrar con `Supr`, navegar con flechas, e historial independiente de 50 pasos por pista con `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`.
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

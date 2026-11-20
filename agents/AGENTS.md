# AGENTS.md — Guía para Agentes de IA

Documento de referencia para que agentes de IA (o devs) trabajen en **Subitor** sin romper nada.

## Qué es Subitor

Editor de subtítulos **local** con Whisper.cpp para Windows (10/11, 64 bits). Genera y edita subtítulos a partir de cualquier video/audio:

- **Importar video/audio** → ffmpeg extrae el audio.
- **Transcribir** → whisper-cli (whisper.cpp) genera SRT.
- **Editar** → clic-a-a-clic sobre el timeline con preview de video sincronizada (bloques arrastrables, split/merge).
- **Importar SRT** → reemplazar una pista o agregar en el cabezal; Original y Traducción con Undo/Redo independiente.
- **Proyectos `.subito` v2** → guardar ambas pistas, bases y opciones; apertura validada y atómica, compatible con v1.
- **Exportar** → **SRT** (free) y **ASS** (premium: estilos, plantillas vertical/horizontal, efectos `\fad`).

Modelo de negocio: **SRT es el gancho, ASS es el producto.** Licencia desvinculada temporalmente (ver invariantes).

Ruta raíz del repo: `D:\Desarrollo\tareas_y_proyectos\Proyectos\subitor`

## Stack y arquitectura

| Capa | Archivos | Notas |
|------|----------|-------|
| Proceso principal | `main.cjs`, `src/main/*.js` (ipc, whisper, ffmpeg, ass, license, quota, paths) | Autoridad: cuotas, licencia, fs, dialogs, binarios |
| Preload | `preload.cjs` | `contextBridge` → `window.subitor`; contextIsolation ON, nodeIntegration OFF |
| Renderer | `src/renderer/` (index.html, css/, js/{app,editor,timeline,player,export,license}.js) | Vanilla JS, SIN frameworks, SIN acceso a fs |
| Compartido | `src/shared/{timestamps,proyectos}.js` | Validación temporal, esquema `.subito` y bases en main y renderer |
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

No hay lint. Las pruebas están en `scripts/*.test.cjs` y usan `node:test`. Última suite completa: **614 aprobadas, sin fallos ni omitidas** (las 524 anteriores + 90 de F17). Se conservan todos los casos/aserciones previos; sus fixtures IPC aportan frames/medios autorizados usando la guardia real. F12 fue validado manualmente. Ejecutar los archivos en serie evita contención de Electron/FFmpeg sin alterar las pruebas de concurrencia internas.

```powershell
# Desde la raíz: suite F01–F17/SRT, compatible con Windows PowerShell 5.1
$pruebas = Get-ChildItem -LiteralPath ./scripts -Filter '*.test.cjs' |
    Where-Object { $_.Name -match '^f(0[1-9]|1[0-7])-' -or $_.Name -match '^srt-playhead(-native)?\.test\.cjs$' } |
    ForEach-Object { $_.FullName }
node --test --test-concurrency=1 --test-reporter=spec @pruebas

# Nueva función, independiente de la auditoría F01–F24
node --test --test-reporter=spec scripts/srt-playhead.test.cjs scripts/srt-playhead-native.test.cjs

# F13: serialización de texto ASS y render real con libass
node --test --test-reporter=spec scripts/f13-ass-text.test.cjs scripts/f13-ass-native.test.cjs

# F14: cuantización de tiempos y lectura/render reales
node --test --test-reporter=spec scripts/f14-export-times.test.cjs scripts/f14-native-times.test.cjs

# F15: fade del preview con reloj controlado y video real en Electron
node --test --test-reporter=spec scripts/f15-preview-fade.test.cjs scripts/f15-native-preview.test.cjs

# F16: estructura/estado del preview y composición real HTML/libass
node --test --test-reporter=spec scripts/f16-preview-structure.test.cjs scripts/f16-native-structure.test.cjs

# F17: modelos/IPC, autoridad real y Electron/protocolo
node --test --test-concurrency=1 --test-reporter=spec scripts/f17-ipc-models.test.cjs scripts/f17-authorization.test.cjs scripts/f17-native-security.test.cjs
```

Las integraciones nativas requieren Windows y los ejecutables de cada caso (Electron, FFprobe o FFmpeg; con libass para los renders de F13/F14/F16); pueden omitirse si faltan. Ejecutar también `npm run check`, `node --check <archivo>` sobre el JS modificado y `git diff --check`. Verificación manual: `npm start`, importar → transcribir → editar → guardar/reabrir → exportar, más los pasos del [README](../README.md).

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
- Preview de video por **protocolo `subitor://`** (`videoMap` con propietario en `main.cjs` → `servirArchivo()` con Range). F17 valida emisor/frame/origen en `onBeforeRequest` y revalida el destino mediante el registro de medios antes de servirlo; no saltarse este control con otro handler. NO abrir `file://` directo en el renderer.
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
- **Palabras por subtítulo**: `editor.limitarPalabras(max)` divide sobre la base de la pista activa; "Sin límite" recompone solo si hay base. Ediciones manuales (`update/split/mergeNext/add/remove/insertarEnCabezal`) invalidan la base de esa pista (`base = null`).
- **Traducción de pista**: "Transcribir" → pista `original`; "Traducir al inglés" → re-transcribe con `--translate` y llena pista `traducción`. Se puede alternar y exportar con "Descargar traducción (SRT)" y "Descargar traducción (ASS)" (esta última Premium, mismo estilo que el preview, nombre `video.en.ass`). Se quitó `chkTraducir` del UI.

## Garantías actuales (F01–F12)

- `App.subs` siempre referencia los subtítulos de la pista activa; cada objeto de pista tiene su historial propio en un `WeakMap` (máximo 50 pasos). Undo/Redo restaura contenido, selección y base; no mezclar historiales ni reutilizar IDs que seleccionen otro bloque.
- F04: usar `AppTiempos` / `src/shared/timestamps.js`. Tiempos finitos, no negativos, `end > start`; se permiten solapamientos y no se redondea el documento. La cuantización solo pertenece al archivo exportado.
- F06/F11: `base` es un array canónico válido o `null`. Las ediciones estructurales invalidan solo la base de destino; no inferir una base de proyectos antiguos ni compartir referencias entre pistas/bases/payloads. `prepararPistas()` comprueba su correspondencia con los segmentos actuales.
- F07: un arrastre es una transacción, no un Undo por movimiento; finalizar el gesto antes de confirmar otra edición estructural.
- F08–F10: correlacionar transcripciones por operación y contexto; descartar resultados/progreso obsoletos. Main mantiene un trabajo activo, cancelación por ID y emisor, e hijos propios con `AbortSignal`. El cierre coordinado espera hijos y limpieza con plazo de 5 s; en Windows termina el árbol por PID. No liberar la exclusión mientras siga vivo un proceso.
- F12: `prepararProyecto()` valida en main y renderer. Se guarda v2 y se admite v1 o ausencia de versión como legado. Preparar medio/estilo antes de sustituir el documento; ante fallo de aplicación restaurar modelo, controles, DOM, IDs y reproducción. Invalidar F08 solo después del éxito.
- Un proyecto válido con medio faltante/inaccesible/no reproducible carga sin video, retirando el anterior. `App.videoReferencia` conserva la referencia para guardar. Error inesperado de preparación rechaza la carga; abrir nunca escribe el original. La última solicitud de carga tiene prioridad.

## Importar SRT en el cabezal (función independiente)

- UI: `#btnImportarSRTEnCabezal`, junto a la importación tradicional. `#selPista` está habilitado incluso con Traducción vacía y determina el destino.
- Flujo: `app.js: importarSRTEnCabezal()` reutiliza `window.subitor.importarSRT()` (diálogo/parser de main) y delega en `AppEditor.insertarEnCabezal(subtitulos, cabezal)`.
- Capturar `App.current`, nombre y objeto de pista antes del diálogo. Usar la identidad de carga F12 (`tipo: 'srt-cabezal'`) y generación del documento. Cambiar de pista, incluso ida y vuelta, o iniciar otra apertura/importación descarta la respuesta. Mover el cabezal no cambia el desplazamiento capturado. Las ediciones de la misma pista durante la espera se conservan y se agrega al contenido vigente.
- Validar tiempos antes y después de sumarlos (desbordamiento o pérdida de intervalo representable). Ordenar por inicio de forma estable; conservar existentes e IDs y asignar nuevos IDs seguros únicos. No recortar por duración del video ni resegmentar automáticamente por el selector Palabras.
- Conservar la selección previa válida; con pista vacía seleccionar el primer importado. Una sola acción de Undo para la inserción completa; base de destino a `null`, recuperable por Undo y nuevamente invalidada por Redo. No afectar la otra pista.
- Cancelación, SRT vacío o inválido no modifican contenido, selección, base ni historial. Preparar antes de mutar y revertir si falla lista/timeline/preview. Solo tras aplicar correctamente se invalida una transcripción pendiente.
- Pruebas: `scripts/srt-playhead.test.cjs` (39) y `scripts/srt-playhead-native.test.cjs` (1), fixture `scripts/fixtures/srt-playhead-electron.cjs`. Cubren guardar/reabrir v2 y exportar SRT/ASS con las rutas existentes.
- La importación tradicional sigue reemplazando, sin offset y con base propia. Esta función no es F13 ni implementa transcripción por tramos.

## F13 — Serialización de texto ASS

- `src/main/ass.js: serializarTextoAss()` se aplica solo al texto del usuario, antes de `aplicarEfectos()`. Los overrides generados por Subitor (como `\fad`) nunca pasan por ese serializador. No cambiar el modelo, SRT, `.subito` ni el preview para resolver escapes ASS.
- LF/CRLF/CR reales → `\N` en una sola pasada. Llaves ASCII → `｛`/`｝` (U+FF5B/U+FF5D). La barra ante N/n/h literales → `＼` (U+FF3C). Otras barras y Unicode se conservan. NUL se rechaza con error explícito. La limpieza opcional se aplica por línea para no borrar saltos.
- No usar escapes tipo JSON: duplicar barras no neutraliza `\N`. `\{`/`\}` solo funcionan como escapes en libass, no universalmente. Las sustituciones fullwidth son deliberadas, no idénticas al ASCII original, y su ancho/fallback depende de la fuente. Política y fuentes de referencia en el README.
- Pruebas: `scripts/f13-ass-text.test.cjs` (39) y `scripts/f13-ass-native.test.cjs` (8). Cubren ambas pistas, estilos, persistencia, SRT sin regresiones y render real píxel a píxel con FFmpeg/libass.

## F14 — Cuantización y serialización temporal

- Solo salida: `unidadesDeTiempo()` redondea half-up decimal sobre `String(Number)` con BigInt (SRT: 1000 unidades/s; ASS: 100). No sumar epsilon ni multiplicar en coma flotante antes de redondear. No se recupera precisión que el `Number` ya perdió.
- `validarIntervaloExportable()` conserva F04 y devuelve `{ start, end }` en unidades enteras; `formatearUnidadesDeTiempo()` escribe esos mismos enteros con acarreos exactos, sin recuantizarlos. Rechazar colapsos sin alargar ni desplazar bloques; conservar orden/solapamientos. No cambiar validación del editor, tiempos de `.subito`, importadores ni F13.
- Perfil ASS: `0:00:00.00`–`595:59:59.99` según la guía de libass, con horas multidígito. Perfil SRT: horas int32 (`0`–`2147483647`) y duración máxima por bloque de `2147483647` ms cuantizados por compatibilidad con el lector FFmpeg. No confundir duración del bloque con su posición temporal. Son límites de exportación, no límites universales del editor/formato.
- Pruebas: `scripts/f14-export-times.test.cjs` (34) y `scripts/f14-native-times.test.cjs` (9). Las nativas requieren Windows, `resources/ffprobe.exe` o `resources/ffmpeg.exe` con libass, según el caso. Cubren ambos formatos/pistas, JSON sin alteraciones, archivo previo protegido, PTS/duración reales y render sin adelanto. Política y comprobación manual en el README.

## F15 — Ciclo de vida y fades del preview

- `preview.js` conserva `_timerOcultar` y `_timerResolver`: no añadir otro sistema de temporizadores. Mostrar texto cancela la ocultación incluso si el overlay aún está visible. Un hueco con salida pendiente no rearma el plazo en cada `update()`.
- El callback de ocultación comprueba `_generacionFade`, `_ciclo`, actividad, identificador, referencias DOM y contexto (`App.pistas`, pista activa/objeto, `App.subs`, video). Un callback obsoleto no toca el DOM ni borra el temporizador nuevo. `refresh()` invalida la salida previa; no revivir callbacks restaurando generaciones antiguas.
- `init()` limpia el ciclo anterior; `destruir()` cancela fade/debounce, retira listeners y oculta el overlay. `pagehide`/`beforeunload` destruyen la vista. Los listeners y resoluciones de estilo comprueban el ciclo de vida antes de aplicar resultados después de un `await`.
- `AppPlayer.setTime()` notifica `onTime` inmediatamente. El preview también atiende `seeking`, `seeked`, `pause` y `play`, verificando que el medio sea el vigente. No depender solo del próximo `timeupdate` para cancelar una ocultación.
- Conservar los fades resueltos en main. Entrada desde oculto: fadeIn habitual. Interrupción de salida: fadeIn hacia opacidad 1 sin forzar cero/reflow. Sin fadeOut: ocultación inmediata sin timeout. F15 no modifica CSS, estilos/exportaciones ASS, F13/F14, proyectos ni importaciones.
- Pruebas: `scripts/f15-preview-fade.test.cjs` (35) con reloj controlado y ejecución forzada de callbacks cancelados; `scripts/f15-native-preview.test.cjs` (1), fixture `scripts/fixtures/f15-electron.cjs`, con Electron y MP4 generado por FFmpeg.

## F16 — Correspondencia estructural preview/ASS

- No se localizó el informe original de auditoría en el repositorio; el alcance es la descripción proporcionada y los casos reproducibles documentados en el README, no una cita reconstruida del informe.
- Mostrar todos los eventos activos no vacíos de la pista vigente, conservando sus textos crudos (incluidos saltos/espacios) sin cambiar el modelo. Componer abajo en orden inverso y arriba/centro en orden de lectura. Mantener las generaciones, temporizadores y fades globales de F15.
- Proyectar sobre el frame `object-fit: contain`, no sobre todo el elemento con bandas negras. Usar el lienzo expuesto por `ass.estilos().resolucion`, que también usa el exportador; altura para fuente/márgenes verticales y anchura para márgenes horizontales. Conservar `CONTROLES_VIDEO_PX` solo en abajo. El `ResizeObserver` se desconecta al limpiar el ciclo.
- `_generacionEstilo` invalida respuestas fuera de orden y entradas aún en debounce; comprobarla además de `_ciclo` después de cada await. `esperar()` espera `_inicializacion` y sigue la última `_pendiente`, sin reintroducir respuestas obsoletas.
- Representar en el selector cualquier fuente resuelta/admitida por main y disponible en el equipo. Al aplicar un proyecto, capturar/restaurar también sus opciones si falla, manteniendo F12. No cambiar esquema `.subito`, importación en el cabezal, estilos/plantillas, F13 ni F14.
- CSS: `pre-wrap` y ancho completo dentro de los márgenes proyectados. El preview agrega solapados en un bloque HTML; no replica todo el motor de colisiones ni los fades por evento de libass. Mantener diferenciadas esa aproximación, las diferencias tipográficas normales y las excepciones deliberadas F13/F14/controles. No prometer igualdad píxel a píxel.
- Pruebas: `scripts/f16-preview-structure.test.cjs` (26) y `scripts/f16-native-structure.test.cjs` (1), fixture `scripts/fixtures/f16-electron.cjs`. La nativa necesita Windows, Electron, FFprobe y FFmpeg con libass; muestra una ventana sin activarla para capturar el compositor real. Valida 27 escenas, marco con tolerancia de 1 px CSS, número/orden exacto de bandas, resize y reapertura/fuente.

## F17 — IPC, modelos y autorización de archivos

- No hay IPC de descarga/eliminación de modelos. El alcance real es listado/selección/transcripción y las vías equivalentes de medios/protocolo. Informe original no localizado; causas, condiciones de explotación y riesgos residuales documentados en el README.
- `modelos.js` es el catálogo de identificadores permitidos. Validar antes de construir rutas o tocar fs, tanto en IPC como en `paths.modelo()`. No sanear traversal ni aceptar cualquier `.bin`. `paths.js` aplica `lstat`/`realpath`, contención por componentes, archivo regular y lectura; rechaza modelos enlazados y junctions de `models`, también en el listado.
- Default small solo si falta el campo `modelo`; un valor presente inválido o un modelo solicitado ausente se rechaza, sin fallback ni trabajo/cuota/proceso. Aplicar en main la misma política de modelos Free/Premium ya existente; no cambiar la licencia.
- `ipc-seguro.js` valida el esquema de transcripción, idioma, booleano, `maxChars` entero 1–1000, ID opcional 1–128 sin controles y ruta hasta 32767 sin controles/protocolos. Rechazar campos adicionales. Rutas de binarios y temporales siguen siendo de main; no modificar `shell: false`, argv separados ni `-sow`.
- `register()` exige `validarEmisor`. Todos los handlers usan `manejar()`: WebContents registrado por main + frame principal vivo + URL exacto, sin confiar en datos del payload. Revalidar tras esperas relevantes y antes de escrituras/resultados/progreso. Conservar reserva antes del primer await, cancelación por ID/emisor, exclusión hasta salida y cierre F08–F10.
- `medios.js` mantiene permisos por emisor tras diálogos/preparación de proyectos. Resolver solo entradas registradas, fijar destino real y comprobar redirecciones antes de `stat/access`. `main.cjs` comparte el registro entre IPC y protocolo: `videoMap` incluye propietario, `webRequest` valida frame/origen/owner y el handler revalida la ruta. CORS solo no sustituye la autorización (media sin CORS también se prueba).
- No afirmar integridad GGML ni protección absoluta contra un proceso local que pueda sustituir archivos entre validación y apertura nativa (TOCTOU). No hay nuevo formato `.subito`, ni cambios de UI/exportaciones/importación en el cabezal.
- Pruebas: `f17-ipc-models.test.cjs` (80), `f17-authorization.test.cjs` (9), `f17-native-security.test.cjs` (1) y fixture `fixtures/f17-electron.cjs`. La nativa necesita Electron, FFmpeg/FFprobe, whisper-cli y small instalados; Whisper es un doble, no se cargan pesos ni archivos manipulados. Los 79 casos iniciales se mantienen; F18 requiere autorización.

## Trampas frecuentes

- Falta de `fs.mkdirSync(userData)` antes de escribir → `ENOENT` silencioso en IPC (ya resuelto en license/quota; replicar si se añade otro archivo en userData).
- Errores del main lanzados con propiedades custom (p. ej. `codigo`) NO llegan al renderer por IPC: solo `message`. El renderer no debe depender de props custom.
- Textos en mayúsculas con `toUpperCase()` al validar códigos: normalizar input antes.
- Windows PowerShell 5.1: no usar `&&`, usar `if ($?) {}`; escapar rutas y revisar el drive letter.
- **`-ml` sin `-sow` parte palabras a mitad** (whisper.cpp corta por caracteres): si se toca `maxChars`/`-ml` en `whisper.js`, mantener siempre `-sow` (`--split-on-word`) en los args. El límite de palabras por subtítulo es post-proceso del renderer (`AppEditor.limitarPalabras`), no de whisper.cpp (que no tiene esa opción).

# Subitor

Editor de subtítulos con Whisper local. Extraído del módulo de Whisper de Loquendo Studio.

- **Free**: transcribir con Whisper, editar clic-a-clic sobre el timeline, exportar SRT ilimitado (3 transcripciones/día).
- **Premium (pago único)**: exportar **ASS** con estilos y efectos, plantillas vertical/horizontal, modelos grandes de Whisper, transcripciones ilimitadas.

Todo local: nada sube a la nube.

## Importar subtítulos SRT

Hay dos opciones junto a **Importar Video**:

| Opción | Resultado en la pista elegida |
|--------|------------------------------|
| **Importar SRT** | Reemplaza sus subtítulos por los del archivo, con sus tiempos originales. |
| **Importar SRT en el cabezal** | Agrega los subtítulos del archivo desplazando sus tiempos por la posición actual del cabezal; conserva los anteriores. |

### Importar SRT en el cabezal

1. Elige **Original** o **Traducción** en el selector **Pista**, disponible también si la pista está vacía.
2. Coloca el cabezal en el instante donde quieres desplazar el SRT.
3. Pulsa **Importar SRT en el cabezal** y selecciona el archivo.

Por ejemplo, con el cabezal en `00:15:00.000`:

| Tiempos del SRT | Tiempos añadidos al documento |
|----------------|------------------------------|
| `00:00:01.000 → 00:00:03.000` | `00:15:01.000 → 00:15:03.000` |
| `00:00:05.000 → 00:00:07.000` | `00:15:05.000 → 00:15:07.000` |

- El resultado se ordena por inicio, admite solapamientos y mantiene la precisión interna sin redondeos. No se recorta por duración del video ni se aplica automáticamente el límite de palabras.
- Se mantienen los subtítulos anteriores, sus IDs y la selección. Si la pista estaba vacía, se selecciona el primer bloque importado. Los bloques nuevos reciben IDs únicos.
- Toda la inserción es **una acción de Undo** (`Ctrl+Z`); `Ctrl+Y` o `Ctrl+Shift+Z` la recupera completa. Cada pista tiene su propio historial de hasta 50 pasos.
- La inserción invalida la base de segmentación solo de la pista de destino. Undo recupera la base anterior; Redo vuelve a invalidarla. La otra pista no cambia.
- Cancelar el diálogo, elegir un archivo vacío o importar un SRT inválido no modifica contenido, selección, historial ni base.
- La pista y el tiempo se capturan al pulsar el botón. Mover el cabezal durante la espera no cambia ese tiempo. Cambiar de pista (incluso cambiar y volver) o iniciar otra apertura/importación descarta el resultado pendiente. Las ediciones de la misma pista durante la espera se conservan y la inserción se agrega a su contenido vigente.
- Una inserción correcta invalida una transcripción pendiente para que su resultado no sobrescriba la edición. Si falla la aplicación, se restaura el estado anterior.

### Guardar y reabrir proyectos

**Guardar Proyecto** (`Ctrl+S`) guarda `.subito` versión 2 con ambas pistas, sus bases de segmentación, pista activa, referencia al medio y opciones de estilo. **Abrir Proyecto** (`Ctrl+O`) admite versiones 1 y 2; sin versión se interpreta como legado v1, sin inventar bases ausentes.

La apertura valida y prepara el proyecto antes de sustituir el documento. Un archivo inválido o un fallo inesperado conserva el documento anterior y su historial. Si el proyecto es válido pero su medio falta, es inaccesible o no se puede reproducir, se cargan los subtítulos **sin video**, retirando el anterior y conservando la referencia para guardar. Los archivos originales no se modifican al abrirlos.

Después de importar puedes guardar/reabrir y exportar SRT o ASS con las opciones habituales. El historial Undo/Redo es de la sesión y no se persiste en `.subito`.

## Requisitos para desarrollo

1. `npm install`
2. Copiar binarios desde el repo de Loquendo (una vez):

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/sync-binaries.ps1
   ```

   Copia `whisper-cli.exe`, `ffmpeg.exe`, `ffprobe.exe` y `ggml-small.bin` a `resources/`.

3. `npm start`

## Verificación

Las pruebas usan el runner integrado de Node (`node:test`). Última ejecución completa: **631 aprobadas, sin fallos ni omitidas**: la base de 614 de auditoría/SRT, 9 de Fase 3, 7 regresiones de traducción/cancelación y 1 traducción con Whisper real. F12 también fue validado manualmente.

Desde la raíz del repositorio, en Windows PowerShell 5.1:

```powershell
# Suite completa: auditoría, importación en el cabezal, UI y traducción real
$pruebas = Get-ChildItem -LiteralPath ./scripts -Filter '*.test.cjs' |
    ForEach-Object { $_.FullName }
node --test --test-concurrency=1 --test-reporter=spec @pruebas

# Solo la importación en el cabezal
node --test --test-reporter=spec scripts/srt-playhead.test.cjs scripts/srt-playhead-native.test.cjs

# Solo F13: serialización de texto ASS y render real con libass
node --test --test-reporter=spec scripts/f13-ass-text.test.cjs scripts/f13-ass-native.test.cjs

# Solo F14: cuantización de tiempos y lectura/render con herramientas reales
node --test --test-reporter=spec scripts/f14-export-times.test.cjs scripts/f14-native-times.test.cjs

# Solo F15: carreras de fade, ciclo de vida e integración real con Electron
node --test --test-reporter=spec scripts/f15-preview-fade.test.cjs scripts/f15-native-preview.test.cjs

# Solo F16: correspondencia estructural y composición real HTML/libass
node --test --test-reporter=spec scripts/f16-preview-structure.test.cjs scripts/f16-native-structure.test.cjs

# Solo F17: modelos, emisores, medios y protocolo, sin archivos del usuario
node --test --test-concurrency=1 --test-reporter=spec scripts/f17-ipc-models.test.cjs scripts/f17-authorization.test.cjs scripts/f17-native-security.test.cjs

npm run check
git diff --check
```

Las integraciones nativas requieren Windows y los ejecutables correspondientes: Electron instalado por npm y, para las pruebas multimedia, `resources/ffmpeg.exe` (con el filtro `ass`/libass para F13/F14/F16) y `resources/ffprobe.exe` para F14 y la reapertura con medio de F16. F15 usa Electron y FFmpeg para generar un MP4 real. La integración de F16 muestra una ventana sin activarla para capturar el compositor real. Fuera de ese entorno pueden aparecer pruebas omitidas. `npm run check` solo comprueba la sintaxis de `main.cjs` y `preload.cjs`; usa además `node --check <archivo>` para los archivos JavaScript modificados.

F17 comprueba la ruta del modelo con `whisper-cli.exe` y `models/ggml-small.bin` instalados, pero usa un **doble de Whisper** para no cargar pesos ni ejecutar archivos manipulados. Electron, IPC, el protocolo, FFprobe y la extracción de un WAV temporal con FFmpeg son reales. Las junctions de prueba solo se crean en carpetas temporales propias. Se usa `--test-concurrency=1` para evitar contención entre las integraciones nativas: una ejecución concurrente previa tuvo dos timeouts y un fallo de runner; la suite completa pasó en serie sin eliminar casos ni ampliar plazos. Los escenarios de concurrencia internos de F08–F10 siguen ejecutándose y verificándose.

La cifra histórica de 614 corresponde a los 27 archivos de auditoría/SRT antes de estas regresiones. El comando completo incluye también `scripts/fase3-interaction.test.cjs` y `scripts/translation-native.test.cjs`.

### Diagnóstico de «Traducir al inglés» y cancelaciones

Se verificaron tres defectos de diagnóstico: el renderer clasificaba cualquier mensaje que contuviera `cancelad` como cancelación (incluso una ruta `Videos/cancelados`), un aborto no solicitado parecía una acción del usuario y el rechazo de autorización durante progreso perdía su causa al abortar Whisper. Ahora la cancelación solicitada se identifica por el estado de la operación, las interrupciones inesperadas se muestran como error y main conserva la causa IPC hasta terminar el subproceso y limpiar sus temporales.

La transcripción captura sincrónicamente `sender`/`senderFrame` al recibir la solicitud. Cada revalidación sigue comprobando registro, frame principal vigente y URLs exactas. Una regresión simula que el getter del evento deja de exponer el frame; otra comprueba que sustituir el frame principal todavía aborta el trabajo. **No se reprodujo esa pérdida del getter en Electron real ni se confirmó como causa del incidente reportado.** Las pestañas de Fase 3 tampoco provocaron cancelaciones en los casos comprobados.

`node --test --test-reporter=spec scripts/translation-native.test.cjs` genera voz española mediante SAPI y ejecuta un clic en Electron con IPC, FFmpeg, Whisper y el modelo small reales. Requiere Windows, una voz SAPI española, Electron y los binarios/modelo instalados; puede tardar varios minutos. Con `SUBITOR_CONSERVAR_TRAZA=1` conserva audio, traza y resultado en el temporal e imprime su ruta. La ejecución posterior a la corrección tradujo «El tren llega mañana a las ocho» como «The train arrives tomorrow at 8 o'clock», conservó Original, activó Traducción y no registró cancelaciones ni rechazos de autorización. Es una comprobación automatizada del flujo real, no una reproducción confirmada del fallo original.

Para comprobar la función manualmente: inicia con `npm start`, importa un SRT normal, coloca el cabezal y agrega otro SRT; prueba Undo/Redo y ambas pistas, incluida Traducción vacía. Comprueba cancelación, archivo vacío e inválido, y termina guardando/reabriendo `.subito` y exportando SRT/ASS.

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
  modelos.js            catálogo de identificadores de modelos permitidos
  ipc-seguro.js         identidad/origen del emisor y opciones de transcripción
  medios.js             autorización de medios por emisor y destino canónico
  procesos.js           propiedad/cancelación de hijos y cierre coordinado
  cierre.js             eventos de cierre de Electron y limpieza
src/shared/             validación común para main y renderer
  timestamps.js         tiempos, intervalos y precisión de exportación
  proyectos.js          esquema .subito, pistas y bases de segmentación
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
scripts/*.test.cjs      regresiones F01–F17 e importación SRT en el cabezal
scripts/fixtures/       fixtures de integración real con Electron
```

## IPC, modelos y autorización de archivos (F17)

La superficie implementada es **listado y uso de modelos locales**. No existen canales IPC de descarga o eliminación de modelos: el script de sincronización copia archivos localmente y las descargas bajo demanda continúan pendientes. No se localizó un informe original de F17 en el repositorio; el alcance se contrastó con la descripción recibida y pruebas reproducibles.

### Problemas reproducidos

- Un nombre como `../ffmpeg.exe` podía salir de `resources/models` y llegar como argumento `-m` de Whisper. Esto no ejecutaba FFmpeg como programa: era un archivo externo aceptado como **datos de modelo**. No se demostró escritura/eliminación arbitraria mediante ese nombre, y esos canales no existen.
- Un modelo desconocido o ausente podía sustituirse silenciosamente por `ggml-small.bin`; las opciones nativas no tenían un esquema estricto y la política de selección de modelos no se comprobaba en main.
- Transcripción aceptaba rutas directas del renderer sin exigir una autorización de importación/apertura de main. Tampoco había comprobación de identidad/origen del emisor en los handlers.
- El protocolo `subitor://` ofrecía una vía equivalente: un documento ajeno podía leer un WAV ya registrado y una junction posterior podía cambiar su destino. Ambas lecturas se reprodujeron con archivos temporales propios y se protegieron junto al IPC.

### Controles y compatibilidad

1. **Modelos:** `modelos.js` contiene un catálogo explícito de nombres canónicos, como `ggml-small.bin`, `ggml-small.en.bin` y `ggml-small-q5_0.bin`, con familias tiny/base/small/medium, variantes `.en`, large/versiones/turbo y cuantizaciones enumeradas en el código. Se comprueba el identificador antes de construir una ruta o consultar fs. Separadores, rutas absolutas/UNC/dispositivo, traversal, ADS, nombres desconocidos, tipos incorrectos y cadenas largas se rechazan; no se intenta sanear `../`.
2. **Contención:** `paths.js` exige archivos regulares legibles, rechaza enlaces simbólicos y junctions de `models`, resuelve rutas reales y comprueba la pertenencia por componentes a la raíz autorizada. El listado aplica la misma política y no publica rutas de instalación al renderer. Los errores F17 de fs son genéricos, sin copiar rutas privadas del sistema.
3. **Selección:** si el campo `modelo` falta, se mantiene el default legado `ggml-small.bin`. Si está presente debe ser válido; no hay fallback para un valor inválido ni para un modelo solicitado ausente. La política Free existente permite solo el identificador small; el estado Premium/desbloqueado conserva los demás modelos permitidos. No se modificó el sistema de licencias ni `LICENCIA_HABILITADA`.
4. **Opciones nativas:** solo se admiten `ruta`/`videoPath` (sin contradicción entre ambos), `modelo`, `operacionId`, `language`, `maxChars` y `traducir`. ID opcional de 1–128 caracteres sin controles; ruta no vacía de hasta 32767 caracteres sin controles ni protocolos; idioma de catálogo, `maxChars` entero 1–1000 y traducción booleana. Defaults: auto, 42 y false. Binarios, salidas y nombres temporales siguen definidos por main; se mantienen argv separados, `shell: false` y `-sow`.
5. **Emisor:** todos los handlers pasan por una guardia obligatoria. Solo se admite el `WebContents` creado/registrado por main, su frame principal vivo y el URL exacto de `src/renderer/index.html`; no basta con compartir un prefijo de URL. Se vuelve a comprobar después de esperas relevantes, antes de escribir o iniciar Whisper y antes de devolver resultados/progreso. Perder el origen cancela el trabajo propietario sin liberar anticipadamente la exclusión F09.
6. **Medios:** main registra por emisor los archivos concedidos mediante importación o preparación de un proyecto abierto. Una ruta del renderer no concede permiso y no se consulta en fs si es desconocida. Se fija el destino canónico y se revalida antes de transcribir; retargetear un alias no concede su nuevo destino. Las autorizaciones corresponden a la sesión de esa ventana, permitiendo conservar el documento anterior si una apertura falla (F12).
7. **Protocolo:** `videoMap` conserva propietario y ruta. `onBeforeRequest` comprueba `webContentsId`, frame/origen y propietario para `subitor://`; se activa CORS y el handler revalida el archivo mediante el mismo registro de medios antes de servirlo. Los requests Range y el preview del emisor autorizado se conservan. Los guardados/exportaciones mantienen sus diálogos nativos de selección de destino; no se convierten en una API de escritura de rutas arbitrarias.

Los pesos existentes con nombre admitido, como `ggml-small.bin`, siguen funcionando, incluso si la instalación está en una ruta Unicode. **Los nombres arbitrarios y los modelos instalados mediante enlaces/junctions dejan de admitirse**: deben ser archivos regulares con un identificador de catálogo. Filtrarlos no elimina los archivos. El nombre permitido no certifica el contenido, la familia real ni la versión del GGML; se conserva el requisito de usar pesos compatibles con el build de Whisper.cpp.

### Alcance de seguridad y riesgos residuales

Las vías IPC/protocolo reproducidas quedan protegidas frente a argumentos manipulados y emisores ajenos. No es una garantía de integridad o un sandbox de Whisper/FFmpeg/FFprobe. Un proceso local con permiso para alterar recursos/binarios puede reemplazar contenido; también existe una ventana TOCTOU entre la última comprobación y la apertura por el binario nativo, que recibe rutas. Las comprobaciones/revalidaciones de junctions no equivalen a fijar handles dentro de esos ejecutables. No se declara defensa completa frente a ese atacante local concurrente. Abrir un proyecto sigue autorizando la preparación de sus referencias multimedia conforme al contrato F12.

### Verificación en Windows

1. Ejecuta `npm start` con el modelo small regular instalado. Importa un audio propio, transcribe, cancela otro trabajo y comprueba el cierre durante una transcripción; guarda/reabre un proyecto y verifica su preview y exportaciones.
2. Ejecuta el comando F17 de la sección **Verificación**. Crea sus propios archivos y junctions temporales y prueba traversal, rutas absolutas, Unicode, tipos, acceso denegado, falta de efectos secundarios, frames/orígenes ajenos y protocolo. No necesita modificar tus modelos ni crear enlaces en `resources`.
3. Ejecuta la suite completa con `--test-concurrency=1`, además de `npm run check` y `git diff --check`. Los 79 casos iniciales de F17 se conservan; se añadieron 11 casos de guardia real, enlaces y cancelación sin reducir comprobaciones.

## Precisión de tiempos en SRT y ASS (F14)

La cuantización se aplica **solo al exportar**. El editor y los proyectos `.subito` conservan sus números originales: no hay duración mínima nueva, ni ampliación automática de intervalos, ni desplazamiento para hacerlos exportables. Se preservan el orden y los solapamientos válidos.

| Formato | Resolución | Redondeo y escritura |
|---------|------------|----------------------|
| SRT | 1 ms | Al milisegundo más cercano, empate hacia arriba; `HH:MM:SS,mmm`, con al menos dos dígitos de hora. |
| ASS | 1 centésima (10 ms) | A la centésima más cercana, empate hacia arriba; `H:MM:SS.cc`, con horas multidígito cuando corresponde. |

El criterio se calcula sobre la representación decimal canónica del `Number` (`String(valor)`, coherente con la representación JSON del proyecto), usando aritmética entera `BigInt`. Así, `0.5005` → `00:00:00,501` en SRT y `1.005` → `0:00:01.01` en ASS. No se usa `Math.round(segundos * precisión)` ni se añade un epsilon que pueda promover un valor realmente inferior al empate. La política no recupera decimales que ya se hayan perdido al convertir el valor original a `Number`.

`validarIntervaloExportable()` valida los tiempos internos y devuelve los enteros de inicio/final cuantizados. Los exportadores escriben **esos mismos enteros**, descompuestos en horas/minutos/segundos/fracciones sin otra cuantización; los acarreos son exactos. Se exige final cuantizado estrictamente mayor que inicio. Por ejemplo:

- `0.00049 → 0.0005 s` es exportable a SRT como `0 → 1 ms`, aunque dura menos de 1 ms internamente.
- `1.005 → 1.006 s` es válido para editar, pero ambos extremos dan `1.01 s` en ASS: se rechaza la exportación completa con un error de precisión, antes del diálogo/escritura, sin reemplazar un archivo anterior.
- `59.995 s` se escribe como `0:01:00.00` en ASS; `3599.9995 s` como `01:00:00,000` en SRT.

### Rangos del perfil de compatibilidad

Son límites de **salida** para interoperar con lectores reales, no cambios al modelo ni al importador:

- **ASS:** desde `0:00:00.00` hasta `595:59:59.99`, siguiendo la [guía de generación ASS de libass](https://github.com/libass/libass/wiki/ASS-File-Format-Guide#v4-ass-dialogue). El acarreo a 596 horas se rechaza; no se truncan horas a un único dígito. Libass por sí solo puede admitir más, pero Subitor usa este perfil de compatibilidad.
- **SRT:** horas desde 0 hasta `2147483647` (entero con signo de 32 bits), sin imponer 99 horas como tope. Timestamp máximo: `2147483647:59:59,999`. Además, cada bloque debe durar como máximo **2147483647 ms** después de cuantizar (`596:31:23,647`). El [lector SRT de FFmpeg](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/srtdec.c) usa `int` para horas y duración en ms; las pruebas con FFprobe confirman la pérdida de duración positiva por encima del límite. Este es un perfil de interoperabilidad, no un límite universal de todos los lectores SRT. Un bloque de un segundo situado a las 1000 horas sigue siendo exportable.

### Comprobación manual de F14 en Windows

1. Ejecuta `npm start`, importa o crea un bloque de `0 → 10 s` y elige **Sin límite** en Palabras.
2. Edita el inicio a `0.5005` y el final a `0.5015`. Exporta SRT y abre el archivo en un editor: debe indicar `00:00:00,501 --> 00:00:00,502`. Guarda el proyecto y comprueba que el JSON mantiene `0.5005` y `0.5015`.
3. En ese bloque, cambia primero el final a `3.015` y después el inicio a `1.005`. Exporta ASS: debe indicar `0:00:01.01,0:00:03.02`. El texto seguro y los estilos/fades de F13 deben mantenerse. Repite en Traducción y después de guardar/reabrir `.subito`.
4. Reduce el final a `1.006`: el editor lo admite, pero ASS debe mostrar un error de precisión y conservar cualquier archivo anterior. No debe alargar el bloque ni modificar los tiempos del proyecto.
5. Para verificar la lectura real de un archivo exportado:

   ```powershell
   & "resources/ffprobe.exe" -v error -show_packets -show_entries packet=pts,duration:stream=time_base -of json "ruta\subtitulos.ass"
   ```

   En ASS los enteros usan `time_base = 1/100`; en SRT, `1/1000`. Para el ejemplo ASS del paso 3, `pts` debe ser 101 y `duration` 201.

## Texto seguro en la exportación ASS (F13)

El texto de los subtítulos se trata como **texto plano**, no como código ASS, tanto en Original como en Traducción. `src/main/ass.js` lo serializa antes de añadir los efectos legítimos de Subitor, como `\fad`. No se cambia el texto interno, el proyecto `.subito`, la exportación SRT ni el preview.

| Contenido del subtítulo | Política en el archivo ASS |
|------------------------|----------------------------|
| Saltos reales LF, CRLF o CR | Cada salto se convierte en `\N`, un salto visible obligatorio, dentro de la misma línea física `Dialogue:`. |
| Secuencias literales `\N`, `\n` y `\h` | Solo su barra se sustituye por `＼` (U+FF3C): `＼N`, `＼n`, `＼h`. No crean saltos ni espacios ASS. |
| Llaves ASCII `{` y `}` | Se sustituyen por `｛` y `｝` (U+FF5B/U+FF5D), incluso si parecen etiquetas o comentarios ASS. |
| Otras barras invertidas | Se conservan. Por ejemplo, `C:\media\clip.mp4` conserva sus barras, pero `C:\nuevo` usa `C:＼nuevo` por contener `\n`. |
| Acentos, emojis, caracteres combinados y otros alfabetos | Se conservan sin normalización Unicode. Su dibujo depende de las fuentes disponibles. |
| NUL (U+0000) | Se rechaza la exportación con un error explícito para impedir que un lector trunque silenciosamente el texto. |

Un fragmento como `{\i1}` se exporta como `｛\i1｝`: sus caracteres se ven y no activan cursiva. Los tiempos, estilos, colores, posición y fades generados por la aplicación se mantienen. La limpieza opcional de repeticiones, si se solicita al motor, se aplica por línea antes de serializar para conservar los saltos.

**Limitación del formato:** ASS no dispone de un escape literal universal. Duplicar la barra no neutraliza `\N`; `\{` y `\}` son extensiones de libass y pueden ocultar texto o ejecutar etiquetas en VSFilter. Por eso se usan caracteres Unicode fullwidth en lugar de escapes inventados. Esta es una sustitución visual deliberada, **no una representación exacta de los caracteres ASCII originales**: pueden variar ancho, tipografía o fallback de fuente, y copiar el texto del ASS devuelve los caracteres sustituidos. Para conservar el texto exacto se mantiene el original en el proyecto o en SRT. El preview sigue mostrando ese original, por lo que estas sustituciones pueden diferir visualmente del ASS.

Referencias de la política: [caracteres especiales y etiquetas de Aegisub](https://aegisub.org/docs/latest/ass_tags/#special-characters), [guía de generación ASS de libass](https://github.com/libass/libass/wiki/ASS-File-Format-Guide) y [extensión de llaves literales de libass](https://github.com/libass/libass/wiki/Libass'-ASS-Extensions#literal-curly-brackets).

### Comprobación manual de F13 en Windows

1. Guarda este contenido como SRT UTF-8 (con LF o CRLF):

   ```srt
   1
   00:00:01,000 --> 00:00:08,000
   Primera línea
   Segunda línea: \N \n \h
   {\i1}literal{\i0} {\pos(100,200)} {normal}
   Árbol, pingüino, é, 中文, 😀
   C:\media\clip.mp4
   ```

2. Ejecuta `npm start`, elige **Sin límite** en Palabras e importa el SRT en Original. Repite en Traducción con el selector de pista.
3. Elige un modo, plantilla y personalización de color/posición; exporta ambas pistas a ASS. Abre el ASS en VLC u otro reproductor con un video de más de ocho segundos y comprueba el intervalo 1–8 s: líneas separadas, secuencias literales visibles y etiquetas del texto sin efecto, con los estilos/fades elegidos.
4. Abre el ASS en un editor de texto: debe haber un solo `Dialogue:` para el bloque, con `\N` entre líneas, sustituciones fullwidth y el `\fad` generado intacto.
5. Guarda/reabre `.subito` y vuelve a exportar. Exporta también SRT: debe mantener los saltos y secuencias originales, sin sustituciones fullwidth.

## Fades de la vista previa (F15)

Una salida pendiente pertenece al estado visual que la inició. Si aparece otro subtítulo, se cancela la ocultación aunque el overlay todavía esté visible. Además de `clearTimeout`, cada callback comprueba su generación, ciclo de vida, identificador de temporizador, nodos DOM y contexto de pista/documento/video: un callback antiguo que ya estuviera encolado no puede ocultar texto nuevo ni borrar un temporizador posterior.

- Un fade de salida legítimo mantiene la duración del modo; las actualizaciones repetidas en una zona sin subtítulos no reinician su plazo.
- Al entrar desde un overlay oculto se conserva el fade de entrada. Al interrumpir una salida se recupera la opacidad con ese fade de entrada, sin forzarla de nuevo a cero ni añadir un reflow. La transición directa entre subtítulos visibles no reinicia innecesariamente la aparición.
- Los saltos del cabezal notifican inmediatamente el tiempo al preview, incluso sin medio cargado. Los eventos nativos de búsqueda, pausa y reproducción sincronizan el texto del video vigente.
- Cambios de pista, proyecto, video y ediciones del texto invalidan las ocultaciones previas al refrescar el preview.
- `AppPreview.destruir()` cancela los temporizadores de ocultación y debounce, desvincula los listeners y oculta el overlay. Se usa al cerrar la vista (`pagehide`/`beforeunload`). La reinicialización limpia el ciclo anterior; las respuestas de estilo de un ciclo destruido no modifican los controles ni el DOM nuevo.

Los estilos siguen resolviéndose en main mediante la misma función del exportador. F15 solo corrige la coordinación visual; conserva las exportaciones SRT/ASS y las políticas F13/F14.

### Comprobación manual de F15 en Windows

1. Ejecuta `npm start`, importa un video de al menos cuatro segundos y este SRT con **Sin límite** en Palabras:

   ```srt
   1
   00:00:00,000 --> 00:00:00,500
   A

   2
   00:00:01,000 --> 00:00:02,000
   B

   3
   00:00:02,500 --> 00:00:03,500
   C
   ```

2. Selecciona el modo **Creepy** (salida de 900 ms), pausa y coloca el cabezal dentro de A. Salta al hueco entre A y B y, antes de 900 ms, salta dentro de B. Espera más de un segundo sin mover el cabezal: **B debe seguir visible**. Antes de F15, el callback de A podía ocultarlo hasta otra actualización.
3. Repite pasando rápidamente por los huecos hasta C y volviendo a A. Deja también terminar una salida en un hueco: debe ocultarse normalmente y reaparecer al volver a un bloque.
4. Importa texto en Traducción, cambia de pista durante una salida pendiente y comprueba que el texto de destino permanece visible. Repite pausando/reanudando y editando o eliminando el bloque activo.
5. Abre otro proyecto durante una salida y comprueba su texto. Cierra/reabre la aplicación y verifica que el preview vuelve a funcionar. La limpieza y los callbacks forzados tras destrucción/reinicialización están cubiertos por la suite automatizada.

## Correspondencia estructural del preview y ASS (F16)

El informe original de la auditoría no se localizó en el repositorio ni en sus referencias disponibles. F16 se investigó con el alcance proporcionado: diferencias estructurales concretas entre preview y ASS, sin asumir un fallo general de los escenarios habituales ya validados.

Se reprodujeron y corrigieron estos casos:

- **Solapamientos:** el preview usaba solo el primer bloque activo. Ahora muestra todos los textos activos no vacíos de la pista elegida, sin mutar el documento. Los compone verticalmente: abajo, los eventos posteriores quedan encima; arriba y centro se conserva el orden de lectura, contrastado con libass para los estilos simples existentes.
- **Multilínea y espacios:** se conservan el texto original, sus saltos y espacios; CSS usa `pre-wrap`. El ancho disponible lo determinan los márgenes proyectados, sin una segunda reducción arbitraria al 92 %. Las secuencias ASS del usuario siguen siendo literales en el preview y se mantiene la política de sustitución de F13 al exportar.
- **Frame visible y escala:** el overlay se ajusta al rectángulo real de `object-fit: contain`, excluyendo las bandas negras. Fuente/márgenes verticales se proyectan por altura; los horizontales, por anchura. Con video válido se elimina la ampliación artificial de fuentes pequeñas por el mínimo de escala/tamaño del preview; sin metadata se mantiene la vista de reserva. Un `ResizeObserver`, limpiado con el ciclo de vida de F15, atiende también cambios de tamaño del componente sin un `resize` de la ventana.
- **Autoridad de resolución:** `ass.estilos().resolucion` expone el mismo lienzo de `PlayResX`/`PlayResY` que usa el exportador (1920×1080). No cambia los valores de las plantillas ni los estilos emitidos.
- **Respuestas de estilo obsoletas:** cada solicitud tiene una generación. Una selección nueva invalida las anteriores, incluso antes de vencer el debounce de color. `esperar()` espera al catálogo inicial y sigue la última solicitud durante los `await`, evitando que una inicialización tardía borre los overrides de un proyecto.
- **Fuente de proyecto no incluida inicialmente en el selector:** una fuente instalada y admitida por main, como Times New Roman, se incorpora como opción al reflejar el estilo resuelto. Así no se sustituye por Arial en el exportador. Si falla aplicar el proyecto, F12 restaura también las opciones anteriores del selector.

### Qué se verifica y qué no se promete

La integración real usa tres videos (16:9, 9:16 y 4:3), tres posiciones y tres composiciones (una línea, dos líneas y dos eventos solapados): **27 escenas**, alternando pistas, modos y plantillas. Captura Electron y renderiza el ASS exportado por la aplicación con FFmpeg/libass. Incluye además resize del componente, espacios medidos contra el avance de la fuente en Chromium y guardar/reabrir un proyecto con una fuente fuera del catálogo inicial.

Los criterios son estructurales: error máximo de **1 píxel CSS** en los bordes/dimensiones del overlay respecto del frame; número exacto de bandas de texto y orden vertical de la línea larga/corta. Para identificar bandas se usa contraste superior a 90/255 sobre fondo negro y texto/contorno blancos en ambos motores; no se descartan bandas ni se aplica un porcentaje permisivo de similitud global. Las capturas se hacen con las transiciones terminadas para medir composición estable. Los fades y su cancelación se verifican por separado con la suite F15.

**No se promete igualdad píxel a píxel HTML/libass.** Se distinguen:

- Diferencias de motores: métricas y fallback de fuentes, hinting, antialiasing, wrapping, contornos y sombras.
- Decisiones deliberadas: los caracteres fullwidth exclusivos del ASS de F13; cuantización ASS a 10 ms frente al reloj interno preciso del preview de F14; elevación de 56 px en posición abajo para los controles del reproductor, solo en el preview.
- Límites de implementación: los solapados componen un único bloque HTML y mantienen el fade global de F15. El preview no implementa todo el algoritmo de colisiones ni los fades independientes por evento de libass. El ASS sigue siendo la referencia para esa composición fina; esta limitación no se atribuye a una imposibilidad universal de HTML.

### Comprobación manual de F16 en Windows

1. Ejecuta `npm start`, importa un video y este SRT con **Sin límite** en Palabras:

   ```srt
   1
   00:00:00,000 --> 00:00:04,000
   Primero largo

   2
   00:00:01,000 --> 00:00:03,000
   Segundo
   Otra línea
   ```

2. Pausa a los dos segundos: deben verse ambos bloques, incluida la segunda línea. Repite en Traducción con texto distinto y cambia rápidamente de pista.
3. Prueba arriba, centro y abajo, los modos y ambas plantillas. Repite con un video vertical y otro 4:3; redimensiona la ventana. El overlay debe seguir el frame visible y no las bandas negras. En abajo se mantiene la elevación para los controles.
4. Cambia rápidamente modo y color; exporta ASS inmediatamente y comprueba que usa la última selección, sin que aparezca después un estilo anterior en el preview. Reproduce el ASS en VLC/libass con el mismo video teniendo en cuenta los límites anteriores.
5. Guarda/reabre `.subito` y vuelve a exportar. Para el caso de fuente, usa un proyecto de prueba con una fuente instalada admitida por main fuera del catálogo inicial, como `estilo.overrides.fuente = "Times New Roman"`: debe figurar seleccionada y aparecer en `Style: Default,Times New Roman,...` del ASS.

## Diferencias normales entre preview y export

El preview y el export comparten el estilo resuelto por main. La correspondencia estructural verificada y los límites del fade global/composición están descritos en F16; el navegador y libass no renderizan texto exactamente igual.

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

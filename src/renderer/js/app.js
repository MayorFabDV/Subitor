'use strict';

let tiempoMsg = null;
let transcribiendo = false;

function mensaje(txt, error = false) {
    const el = $('mensaje');
    el.textContent = txt;
    el.style.color = error ? '#e5484d' : '';
    if (tiempoMsg) clearTimeout(tiempoMsg);
    tiempoMsg = setTimeout(() => { el.textContent = ''; }, 6000);
}

function fmtHMS(t) {
    const s = Math.max(0, t);
    const m = Math.floor(s / 60);
    const seg = s % 60;
    return `${String(m).padStart(2, '0')}:${seg.toFixed(3).padStart(6, '0')}`;
}

function refreshBotones() {
    const est = window.App.estado;
    const hayVideo = !!window.App.video;
    const hayModelo = est && est.modelosPermitidos && est.modelosPermitidos.length > 0 && est.binariosOk.whisper;
    $('btnTranscribir').disabled = !(hayVideo && hayModelo);
    const haySubs = window.App.subs.length > 0;
    $('btnExportarSRT').disabled = !haySubs;
    $('btnExportarASS').disabled = !(haySubs && window.AppLicense.isPremium());

    const hayTrad = window.App.pistas && window.App.pistas.traduccion.subs.length > 0;
    const btnTrad = $('btnDescargarTraduccion');
    if (btnTrad) btnTrad.disabled = !hayTrad;
    const btnTradAss = $('btnDescargarTraduccionASS');
    if (btnTradAss) btnTradAss.disabled = !(hayTrad && window.AppLicense.isPremium());
    const selP = $('selPista');
    if (selP) selP.disabled = !hayTrad;
    if (selP && selP.value !== window.App.pistaActiva) selP.value = window.App.pistaActiva;

    actualizarBotonTraducir();
}

// Botón "Traducir al inglés": requiere modelo multilingüe (no .en). No depende de que
// el origen sea inglés (el origen puede ser Auto). Si es modelo .en, Whisper no traduce.
function actualizarBotonTraducir() {
    const btn = $('btnTraducir');
    if (!btn) return;
    const est = window.App.estado || {};
    const modelos = (est.modelosPermitidos || []).concat(est.modelosDisponibles || []);
    const sel = modelos.find((m) => m.nombre === $('selModelo').value);
    let motivo = '';
    if (sel && sel.soloIngles) {
        motivo = 'El modelo elegido es solo inglés: no puede traducir. Usa uno multilingüe (ggml-small.bin).';
    }
    const hayVideo = !!window.App.video;
    const hayModelo = est.modelosPermitidos && est.modelosPermitidos.length > 0 && est.binariosOk.whisper;
    btn.disabled = !(hayVideo && hayModelo) || !!motivo;
    btn.title = motivo || 'Re-transcribe el audio al inglés (--translate) y llena la pista Traducción';
}

// "Palabras" = máximo de palabras por subtítulo (1-10; 0 = sin límite). Re-segmenta
// desde la base canónica (la transcripción sin limitar), así funciona en ambos sentidos
// y "Sin límite" recompone. Con ediciones manuales la base se pierde y solo puede dividir.
function aplicarLimitePalabras() {
    const limite = parseInt($('selPalabras').value, 10) || 0;
    const cambio = window.AppEditor.limitarPalabras(limite);
    if (limite < 1) {
        if (cambio) mensaje('Límite de palabras quitado.');
        else if (!window.AppEditor.tieneBase() && window.App.subs.length) {
            mensaje('No se puede recomponer: la lista tiene ediciones manuales.');
        }
        return cambio;
    }
    if (cambio) mensaje(`Subtítulos limitados a ${limite} palabra${limite === 1 ? '' : 's'}.`);
    else if (window.App.subs.length) mensaje(`Ningún subtítulo supera ${limite} palabra${limite === 1 ? '' : 's'}.`);
    return cambio;
}

// ============================ WIRING ============================
async function init() {
    try {
        await window.AppLicense.refresh();
    } catch (e) {
        console.error('No se pudo cargar el estado inicial:', e);
    }
    actualizarBotonTraducir();

    const videoEl = $('videoPlayer');
    window.AppPlayer.init(videoEl);
    window.AppPlayer.onTime = (t) => {
        const el = $('tiempoActual');
        if (el) el.textContent = fmtHMS(t);
        window.AppTimeline.movePlayhead();
        if (window.AppPreview) window.AppPreview.update(t);
    };

    if (window.AppPreview) window.AppPreview.init();

    window.AppTimeline.init();
    window.AppTimeline.setCallbacks({
        onSeek: (t) => {
            window.AppPlayer.setTime(t);
            const el = $('tiempoActual');
            if (el) el.textContent = fmtHMS(t);
        },
        onSelect: (id) => window.AppEditor.select(id),
        onEdit: (id, edge, t) => {
            const s = window.AppEditor.byId(id);
            if (!s) return;
            const nt = Number.isFinite(t) ? Math.min(Math.max(0, t), window.AppTimeline.total()) : t;
            window.AppEditor.update(id, edge, nt);
        },
    });

    $('btnImportar').addEventListener('click', importar);
    const btnImpSrt = $('btnImportarSRT');
    if (btnImpSrt) btnImpSrt.addEventListener('click', importarSRT);
    $('btnTranscribir').addEventListener('click', () => transcribir(false));
    $('btnTraducir').addEventListener('click', () => transcribir(true));
    $('selModelo').addEventListener('change', actualizarBotonTraducir);
    $('selIdioma').addEventListener('change', actualizarBotonTraducir);

    const btnExpSrt = $('btnExportarSRT');
    if (btnExpSrt) btnExpSrt.addEventListener('click', exportarSRT);
    const btnTrad = $('btnDescargarTraduccion');
    if (btnTrad) btnTrad.addEventListener('click', exportarSRTTraduccion);
    const btnTradAss = $('btnDescargarTraduccionASS');
    if (btnTradAss) btnTradAss.addEventListener('click', exportarASSTraduccion);
    const btnExpAss = $('btnExportarASS');
    if (btnExpAss) btnExpAss.addEventListener('click', exportarASS);

    const selPalabras = $('selPalabras');
    if (selPalabras) selPalabras.addEventListener('change', aplicarLimitePalabras);

    const selPista = $('selPista');
    if (selPista) {
        selPista.addEventListener('change', () => {
            const val = selPista.value;
            if (window.App.pistas && window.App.pistas[val]) {
                window.App.pistaActiva = val;
                window.App.subs = window.App.pistas[val].subs;
                window.App.selectedId = window.App.subs[0] ? window.App.subs[0].id : null;
                window.AppEditor.render();
                window.AppTimeline.render();
                if (window.AppPreview) window.AppPreview.refresh();
                refreshBotones();
            }
        });
    }

    $('btnSplit').addEventListener('click', () => {
        window.AppEditor.split(window.App.current);
        refreshBotones();
    });
    $('btnMerge').addEventListener('click', () => {
        window.AppEditor.mergeNext(window.App.selectedId);
        refreshBotones();
    });
    $('btnAgregar').addEventListener('click', () => {
        window.AppEditor.add();
        refreshBotones();
    });
    $('btnEliminar').addEventListener('click', () => {
        window.AppEditor.remove(window.App.selectedId);
        refreshBotones();
    });
    $('btnUsarInicio').addEventListener('click', () => {
        window.AppEditor.update(window.App.selectedId, 'start', window.App.current);
        refreshBotones();
    });
    $('btnUsarFin').addEventListener('click', () => {
        window.AppEditor.update(window.App.selectedId, 'end', window.App.current);
        refreshBotones();
    });

    $('btnLicencia').addEventListener('click', abrirLicencia);
    $('btnCerrarLicencia').addEventListener('click', cerrarLicencia);
    $('btnActivar').addEventListener('click', activarCodigo);

    const btnAbrir = $('btnAbrirProyecto');
    if (btnAbrir) btnAbrir.addEventListener('click', abrirProyecto);
    const btnGuardar = $('btnGuardarProyecto');
    if (btnGuardar) btnGuardar.addEventListener('click', guardarProyecto);
    const btnAtajos = $('btnAtajos');
    if (btnAtajos) btnAtajos.addEventListener('click', abrirAtajos);
    const btnCerrarAtajos = $('btnCerrarAtajos');
    if (btnCerrarAtajos) btnCerrarAtajos.addEventListener('click', cerrarAtajos);

    setupAtajosTeclado();

    videoEl.addEventListener('loadedmetadata', () => {
        if (window.App.video) {
            window.App.video.dur = videoEl.duration || window.App.video.dur || 0;
        }
        window.AppTimeline.render();
    });

    refreshBotones();
}

async function importar() {
    const res = await window.subitor.importarVideo();
    if (!res || !res.ok) return;
    window.App.video = { url: res.url, ruta: res.ruta, nombre: res.nombre, dur: res.duracion || 0 };
    const videoEl = $('videoPlayer');
    videoEl.src = res.url;
    videoEl.load();
    // Reset de ambas pistas
    window.App.pistas.original = { subs: [], base: null };
    window.App.pistas.traduccion = { subs: [], base: null };
    window.App.pistaActiva = 'original';
    window.App.subs = window.App.pistas.original.subs;
    window.App.selectedId = null;
    window.AppEditor.fijarBase();
    window.AppEditor.limpiarHistorial();
    if (window.AppPreview) window.AppPreview.update(0);
    window.AppEditor.render();
    window.AppTimeline.render();
    refreshBotones();
    mensaje(`Video importado: ${res.nombre}`);
}

async function importarSRT() {
    try {
        const res = await window.subitor.importarSRT();
        if (!res || !res.ok) return;
        window.AppTiempos.validarSubtitulos(res.subtitulos);
        if (!res.subtitulos || res.subtitulos.length === 0) {
            mensaje('El archivo SRT no contiene subtítulos válidos.', true);
            return;
        }

        const pista = window.App.pistaActiva || 'original';
        const target = window.App.pistas[pista];
        target.subs = res.subtitulos.map((s, i) => ({
            id: i + 1,
            start: s.start,
            end: s.end,
            text: s.text,
        }));
        target.base = null;
        window.App.subs = target.subs;
        window.AppEditor.reasignarIds();
        window.AppEditor.fijarBase();
        window.AppEditor.limpiarHistorial();
        window.App.selectedId = window.App.subs[0] ? window.App.subs[0].id : null;

        const limitePalabras = parseInt($('selPalabras').value, 10) || 0;
        if (limitePalabras > 0) window.AppEditor.limitarPalabras(limitePalabras);

        window.AppEditor.render();
        window.AppTimeline.render();
        if (window.AppPreview) window.AppPreview.refresh();
        refreshBotones();
        mensaje(`SRT importado (${res.nombre}): ${window.App.subs.length} subtítulos`);
    } catch (e) {
        mensaje('Error al importar SRT: ' + (e && e.message ? e.message : 'desconocido'), true);
    }
}

async function transcribir(traducir) {
    // Si ya está procesando, el mismo botón actúa como Cancelar.
    if (transcribiendo) {
        try { await window.subitor.cancelarTranscripcion(); } catch (e) {}
        return;
    }

    transcribiendo = true;
    const btn = traducir ? $('btnTraducir') : $('btnTranscribir');
    const otro = traducir ? $('btnTranscribir') : $('btnTraducir');
    btn.textContent = 'Cancelar';
    if (otro) otro.disabled = true;
    const wrap = $('progresoWrap');
    const bar = $('progresoBar');
    const txt = $('progresoTxt');
    wrap.hidden = false;
    bar.style.width = '0%';
    txt.textContent = '0%';

    const off = window.subitor.onTranscribeProgress((p) => {
        bar.style.width = p + '%';
        txt.textContent = p + '%';
    });

    try {
        const res = await window.subitor.transcribir({
            ruta: window.App.video.ruta,
            modelo: $('selModelo').value,
            language: $('selIdioma').value,
            traducir,
        });
        window.AppTiempos.validarSubtitulos(res.subtitulos);
        const nombrePista = traducir ? 'traduccion' : 'original';
        const p = window.App.pistas[nombrePista];
        p.subs = res.subtitulos.map((s, i) => ({
            id: i + 1,
            start: s.start,
            end: s.end,
            text: s.text,
        }));
        p.base = null;
        window.App.pistaActiva = nombrePista;
        window.App.subs = p.subs;
        window.AppEditor.reasignarIds();
        window.AppEditor.fijarBase();
        window.AppEditor.limpiarHistorial();
        window.App.selectedId = window.App.subs[0] ? window.App.subs[0].id : null;
        const limitePalabras = parseInt($('selPalabras').value, 10) || 0;
        if (limitePalabras > 0) window.AppEditor.limitarPalabras(limitePalabras);
        window.AppEditor.render();
        window.AppTimeline.render();
        if (window.AppPreview) window.AppPreview.refresh();
        await window.AppLicense.refresh();
        actualizarBotonTraducir();
        const selP = $('selPista');
        if (selP) selP.value = nombrePista;
        refreshBotones();
        const resumen = traducir ? `Traducción lista: ${window.App.subs.length} subtítulos` : `Transcripción lista: ${window.App.subs.length} subtítulos`;
        mensaje(res.aviso ? `${resumen} · ${res.aviso}` : resumen, !!res.aviso);
    } catch (e) {
        const msg = (e && e.message) || '';
        if (/cancelad/i.test(msg)) {
            mensaje('Transcripción cancelada.');
        } else {
            mensaje('Error: ' + msg, true);
            if (/cuota/i.test(msg)) abrirLicencia();
        }
    } finally {
        transcribiendo = false;
        btn.textContent = traducir ? 'Traducir al inglés' : 'Transcribir';
        if (otro) otro.disabled = false;
        off();
        wrap.hidden = true;
        refreshBotones();
    }
}

async function exportarSRT() {
    try {
        const r = await window.AppExport.srt();
        if (r && r.ok) mensaje('SRT exportado: ' + r.ruta);
    } catch (e) {
        mensaje('Error: ' + e.message, true);
    }
}

async function exportarSRTTraduccion() {
    try {
        const r = await window.AppExport.srtTraduccion();
        if (r && r.ok) mensaje('SRT (traducción) exportado: ' + r.ruta);
    } catch (e) {
        mensaje('Error: ' + e.message, true);
    }
}

async function exportarASSTraduccion() {
    try {
        const r = await window.AppExport.assTraduccion();
        if (r && r.ok) mensaje('ASS (traducción) exportado: ' + r.ruta);
    } catch (e) {
        mensaje('Error: ' + e.message, true);
        if (/premium/i.test(e.message || '')) abrirLicencia();
    }
}

async function exportarASS() {
    try {
        const r = await window.AppExport.ass();
        if (r && r.ok) mensaje('ASS exportado: ' + r.ruta);
    } catch (e) {
        mensaje('Error: ' + e.message, true);
        if (/premium/i.test(e.message || '')) abrirLicencia();
    }
}

// ============================ LICENCIA ============================
function abrirLicencia() {
    $('licenciaModal').hidden = false;
    const input = $('inputCodigo');
    input.value = '';
    $('licenciaTexto').textContent = window.AppLicense.isPremium()
        ? `Estado: PREMIUM permanente (${window.App.estado.licencia && window.App.estado.licencia.codigo || 'activada'}).`
        : 'Free: transcripciones limitadas y exportar ASS bloqueado. Premium = pago único, todo desbloqueado.';
    input.focus();
}

function cerrarLicencia() {
    $('licenciaModal').hidden = true;
}

async function activarCodigo() {
    const codigo = $('inputCodigo').value.trim();
    if (!codigo) {
        $('licenciaTexto').textContent = 'Pega tu código de licencia para activar.';
        $('inputCodigo').focus();
        return;
    }
    try {
        const r = await window.AppLicense.activar(codigo);
        if (r.ok) {
            cerrarLicencia();
            refreshBotones();
            mensaje('Licencia Premium activada. Gracias por apoyar el proyecto.');
        } else {
            $('licenciaTexto').textContent = 'Código no válido. Verifica el formato SUBITOR-XXXX-XXXX-XXXX.';
        }
    } catch (e) {
        $('licenciaTexto').textContent = 'Error al activar: ' + (e && e.message ? e.message : 'desconocido');
    }
}

// ============================ PROYECTOS (.subito) ============================
async function guardarProyecto() {
    try {
        window.AppTiempos.validarPistas(window.App.pistas);
        const base = window.App.video ? window.App.video.nombre.replace(/\.[^.]+$/, '') : 'subtitulos';
        const payload = {
            version: 1,
            video: window.App.video ? {
                ruta: window.App.video.ruta,
                nombre: window.App.video.nombre,
                dur: window.App.video.dur,
            } : null,
            pistas: {
                original: { subs: window.App.pistas.original.subs },
                traduccion: { subs: window.App.pistas.traduccion.subs },
            },
            pistaActiva: window.App.pistaActiva,
            limitePalabras: parseInt($('selPalabras').value, 10) || 0,
            estilo: {
                modo: $('selModo') ? $('selModo').value : 'normal',
                plantilla: $('selPlantilla') ? $('selPlantilla').value : '',
                overrides: window.AppPreview ? window.AppPreview.overrides() : null,
            },
            nombreBase: base,
        };
        const res = await window.subitor.guardarProyecto(payload);
        if (res && res.ok) mensaje(`Proyecto guardado: ${res.nombre}`);
    } catch (e) {
        mensaje('Error al guardar proyecto: ' + (e && e.message ? e.message : 'desconocido'), true);
    }
}

async function abrirProyecto() {
    try {
        const res = await window.subitor.abrirProyecto();
        if (!res || !res.ok) return;
        const data = res.datos;
        if (!data || !data.pistas) {
            mensaje('Formato de proyecto inválido.', true);
            return;
        }
        window.AppTiempos.validarPistas(data.pistas);

        // Cargar video si está disponible
        if (res.videoInfo && data.video) {
            window.App.video = {
                url: res.videoInfo.url,
                ruta: data.video.ruta,
                nombre: data.video.nombre,
                dur: res.videoInfo.duracion || data.video.dur || 0,
            };
            const videoEl = $('videoPlayer');
            videoEl.src = res.videoInfo.url;
            videoEl.load();
        } else if (data.video && data.video.nombre) {
            mensaje(`Nota: El video original (${data.video.nombre}) no se encontró en la ruta anterior.`);
        }

        // Cargar pistas
        window.App.pistas.original = {
            subs: (data.pistas.original && data.pistas.original.subs) || [],
            base: null,
        };
        window.App.pistas.traduccion = {
            subs: (data.pistas.traduccion && data.pistas.traduccion.subs) || [],
            base: null,
        };
        window.App.pistaActiva = data.pistaActiva || 'original';
        window.App.subs = window.App.pistas[window.App.pistaActiva].subs;

        // Cargar estilos si existen
        if (data.estilo) {
            if (data.estilo.modo && $('selModo')) $('selModo').value = data.estilo.modo;
            if (data.estilo.plantilla !== undefined && $('selPlantilla')) $('selPlantilla').value = data.estilo.plantilla;
            if (data.estilo.overrides) {
                if (data.estilo.overrides.color && $('colTexto')) $('colTexto').value = data.estilo.overrides.color;
                if (data.estilo.overrides.colorContorno && $('colContorno')) $('colContorno').value = data.estilo.overrides.colorContorno;
                if (data.estilo.overrides.fuente && $('selFuente')) $('selFuente').value = data.estilo.overrides.fuente;
                if (data.estilo.overrides.posicion && $('selPosicion')) $('selPosicion').value = data.estilo.overrides.posicion;
            }
            if (window.AppPreview) window.AppPreview.refrescarEstilo(false);
        }

        if (data.limitePalabras !== undefined && $('selPalabras')) {
            $('selPalabras').value = String(data.limitePalabras);
        }

        window.AppEditor.reasignarIds();
        window.AppEditor.fijarBase();
        window.AppEditor.limpiarHistorial();
        window.AppEditor.render();
        window.AppTimeline.render();
        refreshBotones();
        mensaje(`Proyecto cargado: ${res.nombre}`);
    } catch (e) {
        mensaje('Error al abrir proyecto: ' + (e && e.message ? e.message : 'desconocido'), true);
    }
}

// ============================ ATAJOS ============================
function abrirAtajos() {
    $('atajosModal').hidden = false;
}

function cerrarAtajos() {
    $('atajosModal').hidden = true;
}

function setupAtajosTeclado() {
    window.addEventListener('keydown', (e) => {
        const target = e.target;
        const enInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

        // Guardar proyecto: Ctrl + S
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            guardarProyecto();
            return;
        }

        // Abrir proyecto: Ctrl + O
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
            e.preventDefault();
            abrirProyecto();
            return;
        }

        // Deshacer / Rehacer: Ctrl + Z / Ctrl + Y / Ctrl + Shift + Z
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            if (e.shiftKey) {
                if (window.AppEditor.redo()) mensaje('Cambio rehecho.');
            } else {
                if (window.AppEditor.undo()) mensaje('Cambio deshecho.');
            }
            refreshBotones();
            return;
        }

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            if (window.AppEditor.redo()) mensaje('Cambio rehecho.');
            refreshBotones();
            return;
        }

        // Dividir subtítulo: Ctrl + D o Ctrl + K
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'd' || e.key.toLowerCase() === 'k')) {
            e.preventDefault();
            window.AppEditor.split(window.App.current);
            refreshBotones();
            return;
        }

        // Atajos cuando NO estás editando texto en un input
        if (!enInput) {
            // Reproducir / Pausar video: Espacio
            if (e.code === 'Space') {
                e.preventDefault();
                window.AppPlayer.togglePlay();
                return;
            }

            // Eliminar subtítulo seleccionado: Delete o Backspace
            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (window.App.selectedId) {
                    e.preventDefault();
                    window.AppEditor.remove(window.App.selectedId);
                    refreshBotones();
                }
                return;
            }

            // Buscar en el video: Flechas Izq / Der (1s normal, 0.2s con Shift)
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                const delta = e.shiftKey ? -0.2 : -1.0;
                window.AppPlayer.seekBy(delta);
                return;
            }
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                const delta = e.shiftKey ? 0.2 : 1.0;
                window.AppPlayer.seekBy(delta);
                return;
            }

            // Navegar entre subtítulos: Flechas Arriba / Abajo
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const subs = window.App.subs;
                if (!subs.length) return;
                const idx = subs.findIndex((s) => s.id === window.App.selectedId);
                const nuevoIdx = e.key === 'ArrowUp' ? Math.max(0, idx - 1) : Math.min(subs.length - 1, idx + 1);
                if (subs[nuevoIdx]) {
                    window.AppEditor.select(subs[nuevoIdx].id);
                    window.AppPlayer.setTime(subs[nuevoIdx].start);
                }
                return;
            }
        }
    });
}

init();

'use strict';

let tiempoMsg = null;
let operacionTranscripcion = null;
let generacionDocumento = 0;
let secuenciaTranscripcion = 0;
const sesionTranscripcion = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
let cargaDocumento = null;
let secuenciaCarga = 0;

function iniciarCargaDocumento(tipo) {
    const anterior = cargaDocumento;
    const carga = { id: ++secuenciaCarga, generacion: generacionDocumento, tipo, cancelarMedio: null };
    cargaDocumento = carga;
    if (anterior && anterior.cancelarMedio) anterior.cancelarMedio();
    return carga;
}

function cargaVigente(carga) {
    return cargaDocumento === carga && carga.id === secuenciaCarga && carga.generacion === generacionDocumento;
}

function contextoTranscripcionVigente(op) {
    try {
        return !!op && !op.obsoleta && op.documento === generacionDocumento &&
            window.App.video === op.video && window.App.pistaActiva === op.activa &&
            window.App.pistas[op.destino] === op.pista && op.pista.subs === op.subs &&
            op.pista.base === op.base && mismaSegmentacion(op.subs, op.contenido);
    } catch (e) {
        return false;
    }
}

function transcripcionVigente(op) {
    return !!op && operacionTranscripcion === op && !op.cancelada && contextoTranscripcionVigente(op);
}

function desvincularProgreso(op) {
    if (op && op.off) {
        op.off();
        op.off = null;
    }
}

function limpiarControlesTranscripcion(op) {
    if (operacionTranscripcion !== op) return;
    $('btnTranscribir').textContent = 'Transcribir';
    $('btnTraducir').textContent = 'Traducir al inglés';
    $('progresoWrap').hidden = true;
}

function ajustarBotonesTranscripcion() {
    const op = operacionTranscripcion;
    if (!op) return;
    $('btnTranscribir').disabled = op.obsoleta || op.cancelada || op.traducir;
    $('btnTraducir').disabled = op.obsoleta || op.cancelada || !op.traducir;
}

function solicitarCancelacion(op) {
    if (!op.cancelacion) {
        op.cancelacion = (async () => {
            try {
                await window.subitor.cancelarTranscripcion(op.id);
            } catch (e) {
                if (operacionTranscripcion === op && contextoTranscripcionVigente(op)) {
                    mensaje('No se pudo solicitar la cancelación: ' + e.message, true);
                }
            }
        })();
    }
    return op.cancelacion;
}

function invalidarTranscripcion(nuevoDocumento = false) {
    if (nuevoDocumento) generacionDocumento++;
    const op = operacionTranscripcion;
    if (!op || op.obsoleta) return;
    op.obsoleta = true;
    desvincularProgreso(op);
    limpiarControlesTranscripcion(op);
    solicitarCancelacion(op);
    ajustarBotonesTranscripcion();
}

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

function sincronizarPistasUI() {
    const pista = window.App.pistaActiva || 'original';
    const tabOrig = $('tabPistaOriginal');
    const tabTrad = $('tabPistaTraduccion');
    const selP = $('selPista');
    const deshabilitado = selP ? !!selP.disabled : false;
    if (tabOrig) {
        const esActiva = pista === 'original';
        if (tabOrig.classList && typeof tabOrig.classList.toggle === 'function') {
            tabOrig.classList.toggle('activa', esActiva);
        }
        if (typeof tabOrig.setAttribute === 'function') {
            tabOrig.setAttribute('aria-selected', esActiva ? 'true' : 'false');
        }
        tabOrig.disabled = deshabilitado;
    }
    if (tabTrad) {
        const esActiva = pista === 'traduccion';
        if (tabTrad.classList && typeof tabTrad.classList.toggle === 'function') {
            tabTrad.classList.toggle('activa', esActiva);
        }
        if (typeof tabTrad.setAttribute === 'function') {
            tabTrad.setAttribute('aria-selected', esActiva ? 'true' : 'false');
        }
        tabTrad.disabled = deshabilitado;
    }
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
    if (selP) selP.disabled = false;
    if (selP && selP.value !== window.App.pistaActiva) selP.value = window.App.pistaActiva;

    const btnUndo = $('btnDeshacer');
    if (btnUndo) btnUndo.disabled = !(window.AppEditor && typeof window.AppEditor.puedeDeshacer === 'function' && window.AppEditor.puedeDeshacer());
    const btnRedo = $('btnRehacer');
    if (btnRedo) btnRedo.disabled = !(window.AppEditor && typeof window.AppEditor.puedeRehacer === 'function' && window.AppEditor.puedeRehacer());

    sincronizarPistasUI();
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
    ajustarBotonesTranscripcion();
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
            mensaje('No se puede recomponer: no hay una base de segmentación disponible para esta pista.');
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
        onDragStart: (id, edge) => window.AppEditor.iniciarEdicionTemporal(id, edge),
        onDragEnd: (transaccion, cancelar) => {
            const r = window.AppEditor.finalizarEdicionTemporal(transaccion, cancelar);
            refreshBotones();
            return r;
        },
        onEdit: (id, edge, t, transaccion) => {
            const s = window.AppEditor.byId(id);
            if (!s) return;
            const nt = Number.isFinite(t) ? Math.min(Math.max(0, t), window.AppTimeline.total()) : t;
            if (transaccion) window.AppEditor.actualizarEdicionTemporal(transaccion, nt);
            else window.AppEditor.update(id, edge, nt);
        },
    });

    $('btnImportar').addEventListener('click', importar);
    const btnImpSrt = $('btnImportarSRT');
    if (btnImpSrt) btnImpSrt.addEventListener('click', importarSRT);
    const btnImpCabezal = $('btnImportarSRTEnCabezal');
    if (btnImpCabezal) btnImpCabezal.addEventListener('click', importarSRTEnCabezal);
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
                finalizarArrastrePendiente();
                if (val !== window.App.pistaActiva) {
                    invalidarTranscripcion();
                    if (cargaDocumento && ['srt', 'srt-cabezal'].includes(cargaDocumento.tipo)) cargaDocumento = null;
                }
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

    function cambiarAPista(destino) {
        if (!selPista || !window.App.pistas || !window.App.pistas[destino]) return;
        if (selPista.value === destino && window.App.pistaActiva === destino) return;
        selPista.value = destino;
        if (typeof Event === 'function') {
            selPista.dispatchEvent(new Event('change'));
        } else if (typeof selPista.emitir === 'function') {
            selPista.emitir('change');
        }
    }

    const tabOrig = $('tabPistaOriginal');
    if (tabOrig) tabOrig.addEventListener('click', () => cambiarAPista('original'));
    const tabTrad = $('tabPistaTraduccion');
    if (tabTrad) tabTrad.addEventListener('click', () => cambiarAPista('traduccion'));

    const selectorCont = $('selectorPistas');
    if (selectorCont) {
        selectorCont.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                const destino = e.key === 'ArrowRight' ? 'traduccion' : 'original';
                const tab = destino === 'traduccion' ? tabTrad : tabOrig;
                if (tab && typeof tab.focus === 'function') tab.focus();
                cambiarAPista(destino);
            }
        });
    }

    const btnDeshacer = $('btnDeshacer');
    if (btnDeshacer) {
        btnDeshacer.addEventListener('click', () => {
            if (window.AppEditor && window.AppEditor.undo()) {
                mensaje('Cambio deshecho.');
                refreshBotones();
            }
        });
    }
    const btnRehacer = $('btnRehacer');
    if (btnRehacer) {
        btnRehacer.addEventListener('click', () => {
            if (window.AppEditor && window.AppEditor.redo()) {
                mensaje('Cambio rehecho.');
                refreshBotones();
            }
        });
    }

    $('btnSplit').addEventListener('click', () => {
        window.AppEditor.split(window.App.current, window.App.selectedId);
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
        const video = window.App.video;
        if (!video || videoEl.src !== video.url || (videoEl.currentSrc && videoEl.currentSrc !== video.url)) return;
        if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) video.dur = videoEl.duration;
        window.AppTimeline.render();
    });

    refreshBotones();
}

async function importar() {
    finalizarArrastrePendiente();
    const carga = iniciarCargaDocumento('video');
    let res;
    try { res = await window.subitor.importarVideo(); }
    catch (e) { if (cargaVigente(carga)) throw e; else return; }
    if (!cargaVigente(carga) || !res || !res.ok) return;
    finalizarArrastrePendiente();
    invalidarTranscripcion(true);
    window.App.video = { url: res.url, ruta: res.ruta, nombre: res.nombre, dur: res.duracion || 0 };
    window.App.videoReferencia = null;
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
    finalizarArrastrePendiente();
    const carga = iniciarCargaDocumento('srt');
    const pistaInicial = window.App.pistaActiva;
    try {
        const res = await window.subitor.importarSRT();
        if (!cargaVigente(carga) || window.App.pistaActiva !== pistaInicial || !res || !res.ok) return;
        window.AppTiempos.validarSubtitulos(res.subtitulos);
        if (!res.subtitulos || res.subtitulos.length === 0) {
            mensaje('El archivo SRT no contiene subtítulos válidos.', true);
            return;
        }
        finalizarArrastrePendiente();

        invalidarTranscripcion(true);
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
        if (!cargaVigente(carga)) return;
        mensaje('Error al importar SRT: ' + (e && e.message ? e.message : 'desconocido'), true);
    }
}

async function importarSRTEnCabezal() {
    const carga = iniciarCargaDocumento('srt-cabezal');
    const nombrePista = window.App.pistaActiva;
    const pista = window.App.pistas[nombrePista];
    const cabezal = window.App.current;
    const vigente = () => cargaVigente(carga) && window.App.pistaActiva === nombrePista &&
        window.App.pistas[nombrePista] === pista && window.App.subs === pista.subs;
    try {
        window.AppTiempos.validarTiempo(cabezal, 'La posición del cabezal');
        if (!pista || !['original', 'traduccion'].includes(nombrePista)) throw new Error('Pista de destino inválida.');
        const res = await window.subitor.importarSRT();
        if (!vigente() || !res || !res.ok) return;
        const cantidad = window.AppEditor.insertarEnCabezal(res.subtitulos, cabezal);
        if (!cantidad) {
            mensaje('El archivo SRT no contiene subtítulos válidos.', true);
            return;
        }
        invalidarTranscripcion();
        refreshBotones();
        mensaje(`SRT agregado en ${fmtHMS(cabezal)} a ${nombrePista === 'original' ? 'Original' : 'Traducción'}: ${cantidad} subtítulos`);
    } catch (e) {
        if (cargaVigente(carga)) mensaje('Error al importar SRT en el cabezal: ' + e.message, true);
    } finally {
        if (cargaDocumento === carga) cargaDocumento = null;
    }
}

async function transcribir(traducir) {
    finalizarArrastrePendiente();
    // Si ya está procesando, el mismo botón actúa como Cancelar.
    if (operacionTranscripcion) {
        const op = operacionTranscripcion;
        op.cancelada = true;
        desvincularProgreso(op);
        if (contextoTranscripcionVigente(op)) mensaje('Cancelando transcripción...');
        ajustarBotonesTranscripcion();
        await solicitarCancelacion(op);
        return;
    }

    if (!window.App.video) {
        mensaje('Sin video cargado.', true);
        return;
    }
    const destino = traducir ? 'traduccion' : 'original';
    const pista = window.App.pistas[destino];
    const op = {
        id: `${sesionTranscripcion}-${++secuenciaTranscripcion}`,
        documento: generacionDocumento, video: window.App.video,
        activa: window.App.pistaActiva, destino, pista,
        subs: pista.subs, base: pista.base, contenido: clonarSubs(pista.subs),
        traducir: !!traducir, cancelada: false, obsoleta: false, off: null, cancelacion: null,
    };
    operacionTranscripcion = op;
    const btn = traducir ? $('btnTraducir') : $('btnTranscribir');
    btn.textContent = 'Cancelar';
    ajustarBotonesTranscripcion();
    const wrap = $('progresoWrap');
    const bar = $('progresoBar');
    const txt = $('progresoTxt');
    wrap.hidden = false;
    bar.style.width = '0%';
    txt.textContent = '0%';

    try {
        op.off = window.subitor.onTranscribeProgress((p) => {
            if (!transcripcionVigente(op) || !Number.isFinite(p) || p < 0 || p > 100) return;
            bar.style.width = p + '%';
            txt.textContent = p + '%';
        }, op.id);
        const res = await window.subitor.transcribir({
            operacionId: op.id,
            ruta: op.video.ruta,
            modelo: $('selModelo').value,
            language: $('selIdioma').value,
            traducir,
        });
        if (!transcripcionVigente(op)) return;
        if (res.operacionId !== undefined && res.operacionId !== op.id) return;
        window.AppTiempos.validarSubtitulos(res.subtitulos);
        finalizarArrastrePendiente();
        const nombrePista = op.destino;
        const p = op.pista;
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
        // El contexto autorizado pasa a ser el resultado que acabamos de aplicar.
        op.activa = nombrePista;
        op.subs = p.subs;
        op.base = p.base;
        op.contenido = clonarSubs(p.subs);
        await window.AppLicense.refresh(() => transcripcionVigente(op));
        if (!transcripcionVigente(op)) return;
        actualizarBotonTraducir();
        const selP = $('selPista');
        if (selP) selP.value = nombrePista;
        refreshBotones();
        const resumen = traducir ? `Traducción lista: ${window.App.subs.length} subtítulos` : `Transcripción lista: ${window.App.subs.length} subtítulos`;
        mensaje(res.aviso ? `${resumen} · ${res.aviso}` : resumen, !!res.aviso);
    } catch (e) {
        if (operacionTranscripcion !== op || !contextoTranscripcionVigente(op)) return;
        const msg = (e && e.message) || '';
        if (op.cancelada) {
            mensaje('Transcripción cancelada.');
        } else {
            const abortoInesperado = /(?:^|:\s*)Transcripción cancelada\.?$/i.test(msg);
            mensaje('Error: ' + (abortoInesperado
                ? 'La transcripción se interrumpió sin una solicitud de cancelación del usuario.'
                : msg), true);
            if (/cuota/i.test(msg)) abrirLicencia();
        }
    } finally {
        desvincularProgreso(op);
        // No permitir que una cancelación pendiente alcance una petición posterior.
        if (op.cancelacion) await op.cancelacion;
        if (operacionTranscripcion === op) {
            if (op.cancelada && contextoTranscripcionVigente(op)) mensaje('Transcripción cancelada.');
            limpiarControlesTranscripcion(op);
            operacionTranscripcion = null;
            refreshBotones();
        }
    }
}

async function exportarSRT() {
    finalizarArrastrePendiente();
    try {
        const r = await window.AppExport.srt();
        if (r && r.ok) mensaje('SRT exportado: ' + r.ruta);
    } catch (e) {
        mensaje('Error: ' + e.message, true);
    }
}

async function exportarSRTTraduccion() {
    finalizarArrastrePendiente();
    try {
        const r = await window.AppExport.srtTraduccion();
        if (r && r.ok) mensaje('SRT (traducción) exportado: ' + r.ruta);
    } catch (e) {
        mensaje('Error: ' + e.message, true);
    }
}

async function exportarASSTraduccion() {
    finalizarArrastrePendiente();
    try {
        const r = await window.AppExport.assTraduccion();
        if (r && r.ok) mensaje('ASS (traducción) exportado: ' + r.ruta);
    } catch (e) {
        mensaje('Error: ' + e.message, true);
        if (/premium/i.test(e.message || '')) abrirLicencia();
    }
}

async function exportarASS() {
    finalizarArrastrePendiente();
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
    finalizarArrastrePendiente();
    try {
        const pistas = window.AppProyectos.prepararPistas(window.App.pistas);
        const referencia = window.App.video || window.App.videoReferencia;
        const base = referencia ? referencia.nombre.replace(/\.[^.]+$/, '') : 'subtitulos';
        const payload = {
            version: 2,
            video: referencia ? {
                ruta: referencia.ruta,
                nombre: referencia.nombre,
                dur: referencia.dur,
            } : null,
            pistas,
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

function fuenteVideo(elemento, url) {
    if (typeof elemento.pause === 'function') elemento.pause();
    if (url) elemento.src = url;
    else if (typeof elemento.removeAttribute === 'function') elemento.removeAttribute('src');
    else elemento.src = '';
    if (typeof elemento.load === 'function') elemento.load();
}

function aplicarProyectoPreparado(documento, medio, estiloResuelto) {
    const app = window.App;
    const campos = ['video', 'videoReferencia', 'pistas', 'pistaActiva', 'subs', 'selectedId', 'current'];
    const anterior = Object.fromEntries(campos.map((campo) => [campo, app[campo]]));
    const ids = ['selModo', 'selPlantilla', 'colTexto', 'colContorno', 'selFuente', 'selPosicion', 'selPalabras', 'selPista'];
    const controles = ids.map((id) => [$(id), $(id).value]);
    const selectorFuente = $('selFuente');
    const opcionesFuente = selectorFuente.options ? [...selectorFuente.options] : null;
    const botones = ['btnTranscribir', 'btnTraducir', 'btnExportarSRT', 'btnExportarASS', 'btnDescargarTraduccion', 'btnDescargarTraduccionASS', 'selPista']
        .map((id) => [$(id), $(id).disabled]);
    const paneles = ['listaSubs', 'timelineTrack'].map((id) => {
        const el = $(id);
        return { el, nodos: el.childNodes ? [...el.childNodes] : null, scroll: el.scrollTop };
    });
    const playhead = window.AppTimeline.playhead;
    const posicionPlayhead = playhead && playhead.style.left;
    const badge = $('tiempoActual').textContent;
    const el = $('videoPlayer');
    const videoAnterior = {
        src: typeof el.getAttribute === 'function' ? el.getAttribute('src') : el.src,
        tiempo: el.currentTime, pausado: el.paused,
    };
    const preview = window.AppPreview;
    const estiloAnterior = preview && preview.estilo;
    const previewAnterior = preview && {
        clave: preview._clave, timer: preview._timerOcultar,
        texto: preview.texto && preview.texto.textContent, oculto: preview.overlay && preview.overlay.hidden,
    };
    const estilosCSS = preview ? [preview.texto, preview.overlay].filter(Boolean).map((e) => [e, e.style.cssText]) : [];
    const restaurarIds = window.AppEditor.crearRestauradorIds();
    let videoTocado = false;
    try {
        Object.assign(app, {
            video: medio.url ? { ...documento.video, url: medio.url, dur: medio.duracion } : null,
            videoReferencia: medio.url ? null : documento.video,
            pistas: documento.pistas, pistaActiva: documento.pistaActiva,
            subs: documento.pistas[documento.pistaActiva].subs, current: 0,
        });
        window.AppEditor.reasignarIds();
        app.selectedId = app.subs[0] ? app.subs[0].id : null;
        $('selPista').value = documento.pistaActiva;
        $('selPalabras').value = String(documento.limitePalabras);
        $('selModo').value = documento.estilo.modo;
        $('selPlantilla').value = documento.estilo.plantilla;
        const o = documento.estilo.overrides || {};
        $('colTexto').value = o.color || '#ffffff';
        $('colContorno').value = o.colorContorno || '#000000';
        $('selFuente').value = o.fuente || 'Arial';
        $('selPosicion').value = o.posicion || 'abajo';
        if (preview && estiloResuelto) {
            preview.estilo = estiloResuelto;
            if (preview._rellenarControles) preview._rellenarControles(estiloResuelto);
            if (o.posicion) $('selPosicion').value = o.posicion;
            if (preview._aplicarEstilo) preview._aplicarEstilo();
        }
        $('tiempoActual').textContent = fmtHMS(0);
        window.AppEditor.render(false);
        window.AppTimeline.render();
        videoTocado = true;
        fuenteVideo(el, medio.url);
        el.currentTime = 0;
        refreshBotones();
        if (preview) preview.refresh();
    } catch (error) {
        Object.assign(app, anterior);
        restaurarIds();
        // Resolver una fuente de proyecto puede añadir su opción al selector.
        // F12 revierte también esa ampliación si la aplicación no se confirma.
        if (opcionesFuente && typeof selectorFuente.replaceChildren === 'function') selectorFuente.replaceChildren(...opcionesFuente);
        for (const [control, valor] of controles) control.value = valor;
        for (const [boton, deshabilitado] of botones) boton.disabled = deshabilitado;
        $('tiempoActual').textContent = badge;
        if (preview) {
            preview.estilo = estiloAnterior;
            preview._clave = previewAnterior.clave;
            if (preview._timerOcultar !== previewAnterior.timer) {
                clearTimeout(preview._timerOcultar);
                preview._timerOcultar = null;
            }
            if (preview.texto) preview.texto.textContent = previewAnterior.texto;
            if (preview.overlay) preview.overlay.hidden = previewAnterior.oculto;
        }
        for (const [e, css] of estilosCSS) e.style.cssText = css;
        for (const { el: panel, nodos, scroll } of paneles) {
            if (nodos && typeof panel.replaceChildren === 'function') panel.replaceChildren(...nodos);
            panel.scrollTop = scroll;
        }
        if (playhead) playhead.style.left = posicionPlayhead;
        if (videoTocado) {
            try {
                fuenteVideo(el, videoAnterior.src);
                // load() reinicia el medio: repetir el seek cuando el navegador
                // disponga de metadata, sin alcanzar a otra carga posterior.
                if (videoAnterior.src) {
                    const restaurarTiempo = () => {
                        el.removeEventListener('loadedmetadata', restaurarTiempo);
                        if (app.video !== anterior.video || el.src !== videoAnterior.src) return;
                        if (Number.isFinite(videoAnterior.tiempo)) el.currentTime = videoAnterior.tiempo;
                    };
                    el.addEventListener('loadedmetadata', restaurarTiempo);
                }
                if (Number.isFinite(videoAnterior.tiempo)) el.currentTime = videoAnterior.tiempo;
                if (videoAnterior.pausado === false && typeof el.play === 'function') el.play().catch(() => {});
            } catch (restauracion) { console.error('No se pudo restaurar el reproductor:', restauracion); }
        }
        throw error;
    }
}

async function abrirProyecto() {
    finalizarArrastrePendiente();
    const carga = iniciarCargaDocumento('proyecto');
    try {
        const res = await window.subitor.abrirProyecto();
        if (!cargaVigente(carga) || !res || !res.ok) return;
        const documento = window.AppProyectos.prepararProyecto(res.datos);
        let medio = { url: null, duracion: 0, aviso: res.avisoVideo || null };
        if (res.videoInfo) {
            if (!documento.video || typeof res.videoInfo.url !== 'string' ||
                !Number.isFinite(res.videoInfo.duracion) || res.videoInfo.duracion <= 0) throw new Error('Preparación multimedia inválida.');
            medio = await window.AppPlayer.prepararMedio(res.videoInfo.url, {
                vigente: () => cargaVigente(carga), cancelarAl: (fn) => { carga.cancelarMedio = fn; },
            });
            if (!cargaVigente(carga) || !medio) return;
            if (medio.url && !medio.duracion) medio.duracion = res.videoInfo.duracion;
        } else if (documento.video && !medio.aviso) medio.aviso = 'El video del proyecto no está disponible.';
        const preview = window.AppPreview;
        if (preview && preview.esperar) await preview.esperar();
        if (!cargaVigente(carga)) return;
        const estilo = preview ? await window.subitor.resolverEstilo(documento.estilo) : null;
        if (!cargaVigente(carga)) return;
        if (preview && preview.esperar) await preview.esperar();
        if (!cargaVigente(carga)) return;
        finalizarArrastrePendiente();
        aplicarProyectoPreparado(documento, medio, estilo);
        invalidarTranscripcion(true);
        mensaje(`Proyecto cargado: ${res.nombre || 'proyecto'}${medio.aviso ? ' · ' + medio.aviso : ''}`);
    } catch (e) {
        if (!cargaVigente(carga)) return;
        mensaje('Error al abrir proyecto: ' + (e && e.message ? e.message : 'desconocido'), true);
    } finally {
        if (carga.cancelarMedio) carga.cancelarMedio();
        if (cargaDocumento === carga) cargaDocumento = null;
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
            window.AppEditor.split(window.App.current, window.App.selectedId);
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

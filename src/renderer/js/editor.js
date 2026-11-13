'use strict';

let siguienteId = 1;
const MAX_HISTORIAL = 50;
const historiales = new WeakMap();

function comprobarTiempos(validar) {
    try {
        validar();
        return true;
    } catch (e) {
        if (typeof mensaje === 'function') mensaje(e.message, true);
        return false;
    }
}

function estadoTemporalValido(estado) {
    return comprobarTiempos(() => {
        window.AppTiempos.validarSubtitulos(estado.subs);
        if (estado.base != null) window.AppTiempos.validarSubtitulos(estado.base, 'Base');
    });
}

function clonarSubs(lista) {
    return (lista || []).map((s) => ({ id: s.id, start: s.start, end: s.end, text: s.text }));
}

function generarIdSubtitulo() {
    for (const s of window.App.subs) siguienteId = Math.max(siguienteId, s.id + 1);
    return siguienteId++;
}

// Cada objeto de pista conserva sus pilas; reemplazarlo inicia un historial nuevo.
function historialActual() {
    const pista = pistaActual();
    let historial = historiales.get(pista);
    if (!historial) {
        historial = { undo: [], redo: [] };
        historiales.set(pista, historial);
    }
    return historial;
}

function guardarEstadoUndo() {
    if (!estadoTemporalValido({ subs: window.App.subs, base: getBase() })) return false;
    const historial = historialActual();
    historial.undo.push({
        subs: clonarSubs(window.App.subs),
        base: getBase() ? clonarSubs(getBase()) : null,
        selectedId: window.App.selectedId,
    });
    if (historial.undo.length > MAX_HISTORIAL) historial.undo.shift();
    historial.redo = [];
    return true;
}

// La base de palabras vive POR PISTA (window.App.pistas[...].base), no en un global: así
// alternar Original/Traducción no mezcla las re-segmentaciones. `setSubs` mantiene
// window.App.subs === pista activa (misma referencia) para que el resto del código siga
// trabajando contra `subs` sin saber de pistas.
function pistaActual() {
    return (window.App.pistas && window.App.pistas[window.App.pistaActiva]) || null;
}

function getBase() {
    const p = pistaActual();
    return p ? p.base : null;
}

function setBase(v) {
    const p = pistaActual();
    if (p) p.base = v;
}

function setSubs(arr) {
    const p = pistaActual();
    if (p) p.subs = arr;
    window.App.subs = arr;
}

const AppEditor = {
    render() {
        const lista = $('listaSubs');
        lista.innerHTML = '';
        window.App.subs.forEach((s) => {
            const fila = document.createElement('div');
            fila.className = 'fila' + (s.id === window.App.selectedId ? ' activa' : '');
            fila.dataset.id = s.id;

            const idx = document.createElement('span');
            idx.className = 'idx';
            idx.textContent = String(s.id);

            const inStart = this._inputT('start', s);
            const inEnd = this._inputT('end', s);
            const inText = this._inputText(s);
            const btnSplit = this._btn('Dividir', () => this.split(s.id));
            const btnMerge = this._btn('Unir', () => this.mergeNext(s.id));
            const btnDel = this._btn('X', () => this.remove(s.id), 'peligro');

            fila.append(idx, inStart, inEnd, inText, btnSplit, btnMerge, btnDel);
            fila.addEventListener('click', (e) => {
                if (e.target.closest('input')) return;
                this.select(s.id);
            });
            lista.appendChild(fila);
        });
        if (window.AppPreview) window.AppPreview.refresh();
    },

    _inputT(campo, s) {
        const input = document.createElement('input');
        input.type = 'text';
        input.value = s[campo].toFixed(3);
        input.addEventListener('change', () => {
            const valor = input.value.trim();
            this.update(s.id, campo, valor === '' ? NaN : Number(valor));
            input.value = String(s[campo]);
        });
        return input;
    },

    _inputText(s) {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'tx';
        input.value = s.text;
        input.addEventListener('focus', () => {
            guardarEstadoUndo();
        });
        input.addEventListener('input', () => {
            this.update(s.id, 'text', input.value, false);
        });
        return input;
    },

    _btn(label, fn, clase) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn-mini' + (clase ? ' ' + clase : '');
        b.textContent = label;
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return b;
    },

    select(id) {
        window.App.selectedId = id;
        this.render();
        if (window.AppTimeline) window.AppTimeline.render();
    },

    byId(id) {
        return window.App.subs.find((s) => s.id === id) || null;
    },

    update(id, campo, valor, guardarUndo = true) {
        const s = this.byId(id);
        if (!s) return;
        if (!comprobarTiempos(() => window.AppTiempos.validarIntervalo(
            campo === 'start' ? valor : s.start,
            campo === 'end' ? valor : s.end
        ))) return false;
        if (guardarUndo && (campo !== 'text' || s.text !== valor)) {
            if (!guardarEstadoUndo()) return false;
        }
        setBase(null);
        s[campo] = campo === 'text' ? String(valor) : valor;
        if (campo !== 'text' && window.AppTimeline) window.AppTimeline.render();
        if (window.AppPreview) window.AppPreview.refresh();
    },

    split(playhead) {
        const s = this.byId(window.App.selectedId);
        if (!s) return;
        if (!comprobarTiempos(() => {
            window.AppTiempos.validarIntervalo(s.start, playhead);
            window.AppTiempos.validarIntervalo(playhead, s.end);
        })) return false;
        if (!guardarEstadoUndo()) return false;
        setBase(null);
        const palabras = s.text.trim().split(/\s+/);
        const mitad = Math.ceil(palabras.length / 2);
        const texto1 = palabras.slice(0, mitad).join(' ');
        const texto2 = palabras.slice(mitad).join(' ');
        const nuevoEnd = s.end;
        s.end = playhead;
        const nuevo = { id: generarIdSubtitulo(), start: playhead, end: nuevoEnd, text: texto2 };
        const i = window.App.subs.indexOf(s);
        window.App.subs.splice(i + 1, 0, nuevo);
        s.text = texto1;
        this.select(nuevo.id);
    },

    mergeNext(id) {
        const s = this.byId(id);
        if (!s) return;
        const i = window.App.subs.indexOf(s);
        const sig = window.App.subs[i + 1];
        if (!sig) return;
        if (!comprobarTiempos(() => window.AppTiempos.validarIntervalo(s.start, sig.end))) return false;
        if (!guardarEstadoUndo()) return false;
        setBase(null);
        s.text = (s.text.trim() + ' ' + sig.text.trim()).trim();
        s.end = sig.end;
        window.App.subs.splice(i + 1, 1);
        this.select(s.id);
    },

    // Fija la lista actual como base canónica (sin límite de palabras). Se llama al
    // transcribir/importar; a partir de ahí `limitarPalabras` re-segmenta desde aquí.
    fijarBase() {
        if (!comprobarTiempos(() => window.AppTiempos.validarSubtitulos(window.App.subs))) return false;
        setBase(clonarSubs(window.App.subs));
    },

    // ¿Sigue habiendo base para recomponer? (false = hay ediciones manuales).
    tieneBase() {
        return !!getBase();
    },

    // Re-segmenta para que ningún subtítulo supere `maxPalabras`. Con la base intacta
    // parte SIEMPRE de la original, así el selector funciona en ambos sentidos (subir y
    // bajar el límite) y `max < 1` ("Sin límite") recompone la lista original. Cada bloque
    // largo se parte en trozos equilibrados y su duración se reparte en proporción a los
    // caracteres (más fiel que contar palabras de longitud variable). Con ediciones
    // manuales (base = null) se recalcula sobre lo que hay: ya no recompone.
    limitarPalabras(maxPalabras) {
        const max = Math.floor(Number(maxPalabras) || 0);
        const origen = getBase() || window.App.subs;
        if (!origen.length) return false;
        if (!comprobarTiempos(() => window.AppTiempos.validarSubtitulos(origen))) return false;

        if (max < 1) {
            if (!getBase()) return false; // no hay base que recomponer
            if (!guardarEstadoUndo()) return false;
            setSubs(clonarSubs(getBase()));
            return this._repintarSubs();
        }

        let cambiado = false;
        const nuevas = [];
        for (const s of origen) {
            const palabras = String(s.text || '').trim().split(/\s+/).filter(Boolean);
            if (palabras.length <= max) {
                nuevas.push({ id: s.id, start: s.start, end: s.end, text: s.text });
                continue;
            }
            cambiado = true;
            const nTrozos = Math.ceil(palabras.length / max);
            const porTrozo = Math.ceil(palabras.length / nTrozos);
            const trozos = [];
            for (let i = 0; i < palabras.length; i += porTrozo) {
                trozos.push(palabras.slice(i, i + porTrozo).join(' '));
            }
            const largos = trozos.map((t) => t.length);
            const totalLargo = largos.reduce((a, b) => a + b, 0) || 1;
            const dur = s.end - s.start;
            let t0 = s.start;
            trozos.forEach((texto, k) => {
                const fin = k === trozos.length - 1 ? s.end : t0 + dur * (largos[k] / totalLargo);
                nuevas.push({
                    id: 0,
                    start: t0,
                    end: fin,
                    text: texto,
                });
                t0 = fin;
            });
        }
        if (!cambiado) return false;
        if (!comprobarTiempos(() => window.AppTiempos.validarSubtitulos(nuevas))) return false;
        if (!guardarEstadoUndo()) return false;
        setSubs(nuevas);
        return this._repintarSubs();
    },

    // Renumera ids, ajusta la selección y repinta lista/timeline/preview.
    _repintarSubs() {
        this.reasignarIds();
        window.App.selectedId = window.App.subs[0] ? window.App.subs[0].id : null;
        this.render();
        if (window.AppTimeline) window.AppTimeline.render();
        if (window.AppPreview) window.AppPreview.refresh();
        return true;
    },

    // Renumera los ids de forma consecutiva (1..n) y sincroniza el contador interno.
    // OJO: al transcribir, app.js crea los subtítulos con ids 1..n SIN tocar `siguienteId`
    // (que seguía en 1), así que el primer split/add generaba un id duplicado. Tras cada
    // carga masiva (transcribir, limitar palabras) hay que resincronizar.
    reasignarIds() {
        window.App.subs.forEach((s, i) => { s.id = i + 1; });
        siguienteId = window.App.subs.length + 1;
    },

    add() {
        const total = window.AppTimeline ? window.AppTimeline.total() : 5;
        const fin = window.App.subs.length ? Math.max(window.App.subs[window.App.subs.length - 1].end, 0) + 1 : 0;
        const start = Math.min(fin, total);
        const end = Math.min(fin + 1, total + 1);
        if (!comprobarTiempos(() => window.AppTiempos.validarIntervalo(start, end))) return false;
        if (!guardarEstadoUndo()) return false;
        const nuevo = { id: generarIdSubtitulo(), start, end, text: '' };
        setBase(null);
        window.App.subs.push(nuevo);
        this.select(nuevo.id);
    },

    remove(id) {
        const i = window.App.subs.findIndex((s) => s.id === id);
        if (i === -1) return;
        if (!guardarEstadoUndo()) return false;
        setBase(null);
        window.App.subs.splice(i, 1);
        window.App.selectedId = window.App.subs.length ? window.App.subs[Math.min(i, window.App.subs.length - 1)].id : null;
        this.render();
        if (window.AppTimeline) window.AppTimeline.render();
    },

    _restaurarEstado(estado) {
        if (!estadoTemporalValido(estado)) return false;
        setSubs(estado.subs);
        setBase(estado.base);
        // Conserva el objeto seleccionado antes de que cambien sus IDs.
        const seleccionado = this.byId(estado.selectedId);
        this.reasignarIds();
        const primero = window.App.subs[0];
        this.select(seleccionado ? seleccionado.id : (primero ? primero.id : null));
        return true;
    },

    undo() {
        const historial = historialActual();
        if (!historial.undo.length) return false;
        const prev = historial.undo[historial.undo.length - 1];
        if (!estadoTemporalValido(prev) || !estadoTemporalValido({ subs: window.App.subs, base: getBase() })) return false;
        historial.redo.push({
            subs: clonarSubs(window.App.subs),
            base: getBase() ? clonarSubs(getBase()) : null,
            selectedId: window.App.selectedId,
        });
        historial.undo.pop();
        this._restaurarEstado(prev);
        return true;
    },

    redo() {
        const historial = historialActual();
        if (!historial.redo.length) return false;
        const sig = historial.redo[historial.redo.length - 1];
        if (!estadoTemporalValido(sig) || !estadoTemporalValido({ subs: window.App.subs, base: getBase() })) return false;
        historial.undo.push({
            subs: clonarSubs(window.App.subs),
            base: getBase() ? clonarSubs(getBase()) : null,
            selectedId: window.App.selectedId,
        });
        historial.redo.pop();
        this._restaurarEstado(sig);
        return true;
    },

    limpiarHistorial() {
        historiales.delete(pistaActual());
    },
};

window.AppEditor = AppEditor;

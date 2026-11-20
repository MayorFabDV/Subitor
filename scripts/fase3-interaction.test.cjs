'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const raiz = path.resolve(__dirname, '..');

function elemento(tag = 'div') {
    const listeners = new Map();
    const clases = new Set();
    const atributos = new Map();
    return {
        tagName: tag.toUpperCase(),
        dataset: {},
        value: '',
        style: {},
        options: [],
        disabled: false,
        childNodes: [],
        scrollTop: 0,
        load() {},
        focus() {},
        blur() {},
        classList: {
            add(...c) { c.forEach((cl) => clases.add(cl)); },
            remove(...c) { c.forEach((cl) => clases.delete(cl)); },
            toggle(cl, force) {
                if (force === undefined) {
                    if (clases.has(cl)) { clases.delete(cl); return false; }
                    clases.add(cl); return true;
                }
                if (force) clases.add(cl); else clases.delete(cl);
                return force;
            },
            contains(cl) { return clases.has(cl); },
        },
        setAttribute(k, v) { atributos.set(k, String(v)); },
        getAttribute(k) { return atributos.has(k) ? atributos.get(k) : null; },
        hasAttribute(k) { return atributos.has(k); },
        removeAttribute(k) { atributos.delete(k); },
        replaceChildren(...nodes) { this.childNodes = [...nodes]; },
        append(...nodes) { this.childNodes.push(...nodes); },
        appendChild(node) { this.childNodes.push(node); return node; },
        addEventListener(tipo, fn) {
            if (!listeners.has(tipo)) listeners.set(tipo, []);
            listeners.get(tipo).push(fn);
        },
        removeEventListener(tipo, fn) {
            const arr = listeners.get(tipo) || [];
            const idx = arr.indexOf(fn);
            if (idx !== -1) arr.splice(idx, 1);
        },
        async emitir(tipo, evento = {}) {
            for (const fn of listeners.get(tipo) || []) {
                await fn({ target: this, preventDefault() {}, stopPropagation() {}, ...evento });
            }
        },
        dispatchEvent(evt) {
            const tipo = evt.type || evt;
            for (const fn of listeners.get(tipo) || []) {
                fn({ target: this, preventDefault() {}, stopPropagation() {}, type: tipo });
            }
            return true;
        },
    };
}

async function cargarEntorno() {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) elementos.set(id, elemento(id === 'selPista' || id === 'selPalabras' ? 'select' : 'div'));
        return elementos.get(id);
    };

    const api = {
        async getEstado() {
            return {
                premium: false,
                cuota: { usadas: 0, limiteDiario: 3 },
                modelosPermitidos: [{ nombre: 'ggml-small.bin', tamano: 500000000, soloIngles: false }],
                binariosOk: { whisper: true, ffmpeg: true, ffprobe: true },
            };
        },
        onTranscribeProgress: () => () => {},
        cancelarTranscripcion: async () => true,
    };

    const window = Object.assign(elemento('window'), {
        subitor: api,
        App: {
            video: null,
            videoReferencia: null,
            subs: [],
            selectedId: null,
            current: 0,
            pistas: { original: { subs: [], base: null }, traduccion: { subs: [], base: null } },
            pistaActiva: 'original',
            estado: null,
        },
        AppTimeline: {
            init() {}, setCallbacks() {}, render() {}, movePlayhead() {},
            total: () => 10, finalizarArrastre() {},
        },
        AppPlayer: {
            init() {}, setTime() {},
        },
        AppPreview: {
            init() {}, update() {}, refresh() {}, destruir() {},
        },
    });

    const context = vm.createContext({
        window,
        document: {
            getElementById: el,
            createElement: (t) => elemento(t),
            childNodes: [],
        },
        Event: class Event { constructor(type) { this.type = type; } },
        console,
        setTimeout: (fn) => setTimeout(fn, 0),
        clearTimeout: (id) => clearTimeout(id),
    });

    for (const rel of ['src/shared/timestamps.js', 'src/shared/proyectos.js', 'src/renderer/js/license.js', 'src/renderer/js/editor.js', 'src/renderer/js/app.js']) {
        const codigo = fs.readFileSync(path.join(raiz, rel), 'utf8');
        vm.runInContext(codigo, context);
    }

    // Inicializar app
    await context.window.AppLicense.refresh();
    context.window.App.subs = context.window.App.pistas.original.subs;
    context.refreshBotones();

    return { context, window, el };
}

test('Fase 3: botones Deshacer y Rehacer existen en el DOM de index.html', () => {
    const html = fs.readFileSync(path.join(raiz, 'src/renderer/index.html'), 'utf8');
    assert.match(html, /id="btnDeshacer"/);
    assert.match(html, /id="btnRehacer"/);
    assert.match(html, /id="tabPistaOriginal"/);
    assert.match(html, /id="tabPistaTraduccion"/);
    assert.match(html, /id="selectorPistas"/);
});

test('Fase 3: estado inicial de Deshacer y Rehacer está deshabilitado', async () => {
    const { el } = await cargarEntorno();
    const btnUndo = el('btnDeshacer');
    const btnRedo = el('btnRehacer');
    assert.equal(btnUndo.disabled, true);
    assert.equal(btnRedo.disabled, true);
});

test('Fase 3: editar habilita Deshacer; pulsar Deshacer revierte y habilita Rehacer', async () => {
    const { context, el } = await cargarEntorno();
    const editor = context.window.AppEditor;
    const btnUndo = el('btnDeshacer');
    const btnRedo = el('btnRehacer');

    // Añadir un subtítulo
    editor.add();
    context.refreshBotones();
    assert.equal(context.window.App.subs.length, 1);
    assert.equal(btnUndo.disabled, false);
    assert.equal(btnRedo.disabled, true);

    // Clic en Deshacer
    await btnUndo.emitir('click');
    assert.equal(context.window.App.subs.length, 0);
    assert.equal(btnUndo.disabled, true);
    assert.equal(btnRedo.disabled, false);

    // Clic en Rehacer
    await btnRedo.emitir('click');
    assert.equal(context.window.App.subs.length, 1);
    assert.equal(btnUndo.disabled, false);
    assert.equal(btnRedo.disabled, true);
});

test('Fase 3: pilas de Deshacer/Rehacer son independientes entre Original y Traducción (F02)', async () => {
    const { context, el } = await cargarEntorno();
    const editor = context.window.AppEditor;
    const btnUndo = el('btnDeshacer');
    const btnRedo = el('btnRehacer');
    const tabTrad = el('tabPistaTraduccion');
    const tabOrig = el('tabPistaOriginal');

    // 2 ediciones en Original
    editor.add();
    editor.add();
    context.refreshBotones();
    assert.equal(context.window.App.subs.length, 2);
    assert.equal(btnUndo.disabled, false);
    assert.equal(btnRedo.disabled, true);

    // Cambiar a Traducción (vacía, sin historial previo)
    await tabTrad.emitir('click');
    assert.equal(context.window.App.pistaActiva, 'traduccion');
    assert.equal(context.window.App.subs.length, 0);
    // En Traducción, Deshacer y Rehacer deben estar deshabilitados
    assert.equal(btnUndo.disabled, true);
    assert.equal(btnRedo.disabled, true);

    // Añadir subtítulo en Traducción
    editor.add();
    context.refreshBotones();
    assert.equal(context.window.App.subs.length, 1);
    assert.equal(btnUndo.disabled, false);
    assert.equal(btnRedo.disabled, true);

    // Cambiar de vuelta a Original
    await tabOrig.emitir('click');
    assert.equal(context.window.App.pistaActiva, 'original');
    assert.equal(context.window.App.subs.length, 2);
    // Los 2 pasos de Undo de Original deben seguir intactos
    assert.equal(btnUndo.disabled, false);
    assert.equal(btnRedo.disabled, true);

    // Deshacer una vez en Original
    await btnUndo.emitir('click');
    assert.equal(context.window.App.subs.length, 1);
    assert.equal(btnUndo.disabled, false);
    assert.equal(btnRedo.disabled, false);

    // Deshacer segunda vez en Original
    await btnUndo.emitir('click');
    assert.equal(context.window.App.subs.length, 0);
    assert.equal(btnUndo.disabled, true);
    assert.equal(btnRedo.disabled, false);

    // Volver a Traducción: su subtítulo y estado deben conservarse
    await tabTrad.emitir('click');
    assert.equal(context.window.App.pistaActiva, 'traduccion');
    assert.equal(context.window.App.subs.length, 1);
    assert.equal(btnUndo.disabled, false);
    assert.equal(btnRedo.disabled, true);
});

test('Fase 3: pestañas Original/Traducción sincronizan aria-selected y clase activa', async () => {
    const { context, el } = await cargarEntorno();
    const tabOrig = el('tabPistaOriginal');
    const tabTrad = el('tabPistaTraduccion');
    const selPista = el('selPista');

    // Inicialmente Original activa
    assert.equal(tabOrig.classList.contains('activa'), true);
    assert.equal(tabOrig.getAttribute('aria-selected'), 'true');
    assert.equal(tabTrad.classList.contains('activa'), false);
    assert.equal(tabTrad.getAttribute('aria-selected'), 'false');
    assert.equal(selPista.value, 'original');

    // Cambiar mediante clic a Traducción
    let cambiosEmitidos = 0;
    selPista.addEventListener('change', () => { cambiosEmitidos++; });
    await tabTrad.emitir('click');

    assert.equal(context.window.App.pistaActiva, 'traduccion');
    assert.equal(selPista.value, 'traduccion');
    assert.equal(tabTrad.classList.contains('activa'), true);
    assert.equal(tabTrad.getAttribute('aria-selected'), 'true');
    assert.equal(tabOrig.classList.contains('activa'), false);
    assert.equal(tabOrig.getAttribute('aria-selected'), 'false');
    assert.equal(cambiosEmitidos, 1);

    // Clic repetido en la pestaña ya activa no produce eventos duplicados
    await tabTrad.emitir('click');
    assert.equal(cambiosEmitidos, 1);

    // Sincronización cuando un script cambia directamente selPista.value y emite change
    selPista.value = 'original';
    await selPista.emitir('change');
    assert.equal(context.window.App.pistaActiva, 'original');
    assert.equal(tabOrig.classList.contains('activa'), true);
    assert.equal(tabTrad.classList.contains('activa'), false);
});

test('Fase 3: navegación por teclado con flechas en selectorPistas alterna pestañas', async () => {
    const { context, el } = await cargarEntorno();
    const selectorCont = el('selectorPistas');
    const tabOrig = el('tabPistaOriginal');
    const tabTrad = el('tabPistaTraduccion');

    assert.equal(context.window.App.pistaActiva, 'original');

    // ArrowRight conmuta a traduccion
    await selectorCont.emitir('keydown', { key: 'ArrowRight' });
    assert.equal(context.window.App.pistaActiva, 'traduccion');
    assert.equal(tabTrad.classList.contains('activa'), true);

    // ArrowLeft conmuta de vuelta a original
    await selectorCont.emitir('keydown', { key: 'ArrowLeft' });
    assert.equal(context.window.App.pistaActiva, 'original');
    assert.equal(tabOrig.classList.contains('activa'), true);
});

test('Fase 3: Traducción vacía se puede seleccionar y permite insertar subtítulos', async () => {
    const { context, el } = await cargarEntorno();
    const tabTrad = el('tabPistaTraduccion');
    const selPista = el('selPista');

    // Asegurar que traduccion esté vacía
    context.window.App.pistas.traduccion.subs = [];
    context.refreshBotones();
    assert.equal(selPista.disabled, false);

    // Cambiar a Traducción
    await tabTrad.emitir('click');
    assert.equal(context.window.App.pistaActiva, 'traduccion');
    assert.equal(context.window.App.subs.length, 0);

    // Insertar en cabezal
    context.window.AppEditor.insertarEnCabezal([
        { id: 1, start: 1, end: 3, text: 'Prueba traducción' }
    ], 0);
    context.refreshBotones();

    assert.equal(context.window.App.subs.length, 1);
    assert.equal(context.window.App.subs[0].text, 'Prueba traducción');
    assert.equal(el('btnDeshacer').disabled, false);
});

test('Fase 3: alternancia rápida Original -> Traducción -> Original invalida contexto asíncrono (F08)', async () => {
    const { context, el } = await cargarEntorno();
    const tabTrad = el('tabPistaTraduccion');
    const tabOrig = el('tabPistaOriginal');

    // Configurar operacionTranscripcion en el contexto léxico de app.js
    vm.runInContext(`
        operacionTranscripcion = {
            id: 'op-1', obsoleta: false, cancelada: false, traducir: false,
            documento: generacionDocumento, video: window.App.video, activa: window.App.pistaActiva,
            destino: 'original', pista: window.App.pistas.original,
            subs: window.App.subs, base: null, contenido: [],
        };
    `, context);

    // Cambiar a Traducción
    await tabTrad.emitir('click');
    assert.equal(context.window.App.pistaActiva, 'traduccion');
    assert.equal(vm.runInContext('operacionTranscripcion.obsoleta', context), true);

    // Cambiar rápidamente de vuelta a Original
    await tabOrig.emitir('click');
    assert.equal(context.window.App.pistaActiva, 'original');
    assert.equal(el('tabPistaOriginal').classList.contains('activa'), true);
    assert.equal(el('tabPistaTraduccion').classList.contains('activa'), false);
});

test('Fase 3: aplicar proyecto con pistaActiva traduccion sincroniza pestañas y resetea historial', async () => {
    const { context, el } = await cargarEntorno();
    const editor = context.window.AppEditor;
    const btnUndo = el('btnDeshacer');
    const btnRedo = el('btnRehacer');

    // Añadir edición previa
    editor.add();
    context.refreshBotones();
    assert.equal(btnUndo.disabled, false);

    // Simular documento preparado de proyecto v2 con pistaActiva traduccion
    const doc = {
        version: 2,
        video: null,
        pistaActiva: 'traduccion',
        limitePalabras: 0,
        estilo: { modo: 'normal', plantilla: '', overrides: {} },
        pistas: {
            original: { subs: [{ id: 1, start: 0, end: 2, text: 'Orig' }], base: null },
            traduccion: { subs: [{ id: 1, start: 0, end: 2, text: 'Trad' }], base: null },
        },
    };

    // Resetear historiales al cargar nuevo documento (comportamiento de abrirProyecto)
    context.window.App.pistas = doc.pistas;
    context.window.App.pistaActiva = doc.pistaActiva;
    context.window.App.subs = doc.pistas.traduccion.subs;
    editor.limpiarHistorial();
    el('selPista').value = doc.pistaActiva;
    context.refreshBotones();

    assert.equal(context.window.App.pistaActiva, 'traduccion');
    assert.equal(el('tabPistaTraduccion').classList.contains('activa'), true);
    assert.equal(el('tabPistaOriginal').classList.contains('activa'), false);
    // Tras cargar proyecto, las pilas de Undo de la nueva pista están vacías
    assert.equal(btnUndo.disabled, true);
    assert.equal(btnRedo.disabled, true);
});

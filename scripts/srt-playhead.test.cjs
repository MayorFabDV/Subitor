'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const whisper = require('../src/main/whisper');
const raiz = path.join(__dirname, '..');
const copiar = (v) => JSON.parse(JSON.stringify(v));
const cue = (text, start = 1, end = 3, id = 1) => ({ id, start, end, text });
const srt = '1\n00:00:01,000 --> 00:00:03,000\nimportado uno\n\n2\n00:00:05,000 --> 00:00:07,000\nimportado dos\n';
function diferida() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }

class Elemento {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase(); this.value = ''; this.textContent = ''; this.style = { cssText: '' };
        this.childNodes = []; this.options = []; this.dataset = {}; this.listeners = new Map(); this.scrollTop = 0;
        this.hidden = false; this.disabled = false; this.src = ''; this.currentTime = 0; this.paused = true;
    }
    set innerHTML(v) { if (v === '') this.childNodes = []; }
    append(...nodos) { this.childNodes.push(...nodos); }
    appendChild(nodo) { this.append(nodo); }
    replaceChildren(...nodos) { this.childNodes = nodos; }
    addEventListener(tipo, fn) { if (!this.listeners.has(tipo)) this.listeners.set(tipo, new Set()); this.listeners.get(tipo).add(fn); }
    removeEventListener(tipo, fn) { this.listeners.get(tipo)?.delete(fn); }
    async emitir(tipo) { for (const fn of this.listeners.get(tipo) || []) await fn({ target: this }); }
    getAttribute(nombre) { return this[nombre] || null; }
    removeAttribute(nombre) { this[nombre] = ''; }
    load() {} pause() { this.paused = true; }
}

function principal() {
    const handlers = {}, archivos = new Map(); let apertura = 'entrada.srt';
    archivos.set(apertura, srt);
    const ruta = path.join(raiz, 'src/main/ipc.js'), requerir = createRequire(ruta);
    const electron = { ipcMain: { handle: (id, fn) => { handlers[id] = fn; } }, BrowserWindow: { fromWebContents: () => null },
        dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [apertura] }),
            showSaveDialog: async (_win, opts) => ({ canceled: false, filePath: opts.defaultPath }) } };
    const context = vm.createContext({ module: { exports: {} }, console, require: (id) =>
        id === 'electron' ? electron : id === 'fs' ? { readFileSync: (p) => archivos.get(p), writeFileSync: (p, v) => archivos.set(p, v) } : requerir(id) });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    context.module.exports.register({ validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios, bins: {}, ffmpeg: {}, whisper, license: { isPremium: () => true }, ass: require('../src/main/ass') });
    const ejecutar = (id, datos) => handlers[`subitor:${id}`](ipcPrueba.evento(), datos);
    return { archivos, abrir: (p) => { apertura = p; }, api: {
        importarSRT: () => ejecutar('importar-srt'), guardarProyecto: (p) => ejecutar('guardar-proyecto', p),
        abrirProyecto: () => ejecutar('abrir-proyecto'), guardarTexto: (p) => ejecutar('guardar-texto', p),
        exportarASS: (p) => ejecutar('export-ass', p),
    } };
}

async function renderer() {
    const elementos = new Map(), main = principal();
    const el = (id) => { if (!elementos.has(id)) elementos.set(id, new Elemento()); return elementos.get(id); };
    const api = { ...main.api, getEstado: async () => ({ premium: true, cuota: {}, modelosPermitidos: [], binariosOk: {} }) };
    const window = { subitor: api, addEventListener() {}, AppTimeline: {
        init() {}, setCallbacks() {}, finalizarArrastre() {}, movePlayhead() {}, total: () => 10,
        render() { el('timelineTrack').replaceChildren(new Elemento()); }, playhead: new Elemento(),
    }, AppPreview: { init() {}, update() {}, refresh() {}, esperar: async () => {}, overrides: () => null } };
    api.resolverEstilo = async (opts) => require('../src/main/ass').resolverEstilo(opts);
    const context = vm.createContext({ window, console, setTimeout: () => 0, clearTimeout() {},
        document: { getElementById: el, createElement: (tag) => new Elemento(tag) } });
    for (const archivo of ['src/shared/timestamps.js', 'src/shared/proyectos.js', 'src/renderer/js/license.js',
        'src/renderer/js/export.js', 'src/renderer/js/editor.js', 'src/renderer/js/player.js', 'src/renderer/js/app.js']) {
        vm.runInContext(fs.readFileSync(path.join(raiz, archivo), 'utf8'), context, { filename: archivo });
    }
    await new Promise(setImmediate);
    const app = window.App, editor = window.AppEditor;
    app.pistas.original.subs.push(cue('anterior A', 0, 2), cue('anterior B', 20, 23, 7));
    app.pistas.traduccion.subs.push(cue('previous A', 4, 6));
    app.pistas.original.base = copiar(app.pistas.original.subs);
    app.pistas.traduccion.base = copiar(app.pistas.traduccion.subs);
    app.selectedId = 7; app.current = 900;
    el('selPalabras').value = '0'; el('selModo').value = 'normal'; el('selPista').value = 'original';
    editor.render(); window.AppTimeline.render();
    return { app, editor, api, context, window, el, main,
        importar: () => context.importarSRTEnCabezal(), tradicional: () => context.importarSRT(),
        cambiar: async (nombre) => { el('selPista').value = nombre; await el('selPista').emitir('change'); },
        estado: () => copiar({ pistas: app.pistas, selectedId: app.selectedId, current: app.current, pistaActiva: app.pistaActiva,
            historiales: vm.runInContext('({ original: historialActual(window.App.pistas.original), traduccion: historialActual(window.App.pistas.traduccion) })', context) }),
    };
}

test('SRT cabezal: botón diferenciado y selector disponible con Traducción vacía', async () => {
    const html = fs.readFileSync(path.join(raiz, 'src/renderer/index.html'), 'utf8');
    assert.match(html, /id="btnImportarSRTEnCabezal"/);
    const r = await renderer(); r.app.pistas.traduccion.subs = []; r.context.refreshBotones();
    assert.equal(r.el('selPista').disabled, false);
    await r.el('btnImportarSRTEnCabezal').emitir('click');
    assert.equal(r.app.subs.length, 4);
});

for (const posicion of [0, 900]) {
    for (const destino of ['original', 'traduccion']) {
        test(`SRT cabezal: ${destino} en ${posicion}s agrega sin reemplazar ni tocar la otra pista`, async () => {
            const r = await renderer(); await r.cambiar(destino); r.app.current = posicion;
            const otra = destino === 'original' ? 'traduccion' : 'original';
            const antes = copiar(r.app.pistas[destino].subs), intacta = copiar(r.app.pistas[otra]);
            const seleccion = r.app.selectedId;
            await r.importar();
            const subs = r.app.subs;
            assert.equal(subs.length, antes.length + 2);
            for (const previo of antes) assert.deepEqual(copiar(subs.find((s) => s.id === previo.id)), previo);
            assert.deepEqual(copiar(r.app.pistas[otra]), intacta);
            assert.deepEqual(Array.from(subs.filter((s) => s.text.startsWith('importado')), (s) => [s.start, s.end]), [[posicion + 1, posicion + 3], [posicion + 5, posicion + 7]]);
            assert.equal(r.app.selectedId, seleccion);
            assert.equal(r.app.current, posicion);
            assert.strictEqual(subs, r.app.pistas[destino].subs);
            assert.equal(new Set(subs.map((s) => s.id)).size, subs.length);
            assert.ok(subs.every((s, i) => Number.isSafeInteger(s.id) && s.id > 0 && (!i || s.start >= subs[i - 1].start)));
        });
    }
}

test('SRT cabezal: orden estable, solapamientos y archivo desordenado conservan tiempos exactos', async () => {
    const r = await renderer(); r.app.current = 0;
    const nuevos = [cue('tarde', 20, 25), cue('solapado', 1, 22), cue('empate', 0, 1)];
    r.api.importarSRT = async () => ({ ok: true, subtitulos: nuevos });
    await r.importar();
    assert.deepEqual(Array.from(r.app.subs, (s) => s.text), ['anterior A', 'empate', 'solapado', 'anterior B', 'tarde']);
    assert.deepEqual(nuevos, [cue('tarde', 20, 25), cue('solapado', 1, 22), cue('empate', 0, 1)]);
    assert.equal(r.app.subs.find((s) => s.text === 'solapado').end, 22);
});

test('SRT cabezal: conserva precisión y no recorta por duración del video ni por límite de palabras', async () => {
    const r = await renderer(); r.app.current = 0.123456789; r.el('selPalabras').value = '1';
    r.app.video = { ruta: 'video.mp4', nombre: 'video.mp4', dur: 1 };
    r.api.importarSRT = async () => ({ ok: true, subtitulos: [cue('muchas palabras sin segmentar', 1.000001234, 9999.987654321)] });
    await r.importar();
    const s = r.app.subs.find((s) => s.text === 'muchas palabras sin segmentar');
    assert.equal(s.start, 0.123456789 + 1.000001234); assert.equal(s.end, 0.123456789 + 9999.987654321);
    assert.equal(r.app.subs.length, 3); assert.equal(r.app.pistas.original.base, null);
});

for (const destino of ['original', 'traduccion']) {
    test(`SRT cabezal: un Undo/Redo completo en ${destino} restaura base, selección e historial independiente`, async () => {
        const r = await renderer(); await r.cambiar(destino);
        const otra = destino === 'original' ? 'traduccion' : 'original';
        await r.cambiar(otra); r.editor.update(r.app.subs[0].id, 'text', 'edición otra pista'); r.editor.undo();
        await r.cambiar(destino); const antes = copiar(r.app.subs), base = copiar(r.app.pistas[destino].base);
        const seleccionado = r.app.subs.find((s) => s.id === r.app.selectedId).text;
        await r.importar(); const resultado = Array.from(r.app.subs, ({ start, end, text }) => ({ start, end, text }));
        assert.equal(r.app.pistas[destino].base, null);
        assert.equal(r.editor.undo(), true);
        assert.deepEqual(Array.from(r.app.subs, ({ start, end, text }) => ({ start, end, text })), antes.map(({ start, end, text }) => ({ start, end, text })));
        assert.deepEqual(copiar(r.app.pistas[destino].base), base);
        assert.equal(r.app.subs.find((s) => s.id === r.app.selectedId).text, seleccionado);
        assert.equal(r.editor.undo(), false);
        assert.equal(r.editor.redo(), true); assert.equal(r.app.pistas[destino].base, null);
        assert.deepEqual(Array.from(r.app.subs, ({ start, end, text }) => ({ start, end, text })), resultado);
        await r.cambiar(otra); assert.equal(r.editor.redo(), true); assert.equal(r.app.subs[0].text, 'edición otra pista');
    });
}

for (const caso of ['cancelado', 'vacío', 'inválido', 'texto inválido', 'error de lectura']) {
    test(`SRT cabezal: ${caso} conserva selección, referencias, base, Undo y Redo`, async () => {
        const r = await renderer(); r.editor.update(1, 'text', 'edición'); r.editor.undo();
        const antes = r.estado(), subs = r.app.subs, base = r.app.pistas.original.base;
        r.api.importarSRT = async () => {
            if (caso === 'error de lectura') throw Error('no se pudo leer');
            return caso === 'cancelado' ? { ok: false } : { ok: true, subtitulos: caso === 'vacío' ? [] : [cue(caso === 'texto inválido' ? {} : 'mal', 2, caso === 'inválido' ? 1 : 3)] };
        };
        await r.importar(); assert.deepEqual(r.estado(), antes);
        assert.strictEqual(r.app.subs, subs); assert.strictEqual(r.app.pistas.original.base, base);
        assert.equal(r.editor.redo(), true);
    });
}

for (const posicion of [-1, NaN, Infinity, '900']) {
    test(`SRT cabezal: rechaza cabezal ${posicion} antes de abrir el diálogo`, async () => {
        const r = await renderer(); let dialogos = 0; r.app.current = posicion;
        r.api.importarSRT = async () => { dialogos++; return { ok: true, subtitulos: [cue('nuevo')] }; };
        const antes = r.estado(); await r.importar(); assert.deepEqual(r.estado(), antes); assert.equal(dialogos, 0);
    });
}

test('SRT cabezal: suma que pierde el intervalo representable se rechaza sin cambios parciales', async () => {
    const r = await renderer(); r.app.current = Number.MAX_VALUE; const antes = r.estado();
    await r.importar(); assert.deepEqual(r.estado(), antes); assert.match(r.el('mensaje').textContent, /Error/);
});

test('SRT cabezal: captura el tiempo al iniciar y conserva ediciones hechas durante la espera', async () => {
    const r = await renderer(), d = diferida(); r.api.importarSRT = () => d.promise;
    const tarea = r.importar(); r.app.current = 30; r.editor.update(1, 'text', 'edición durante espera');
    d.resolve({ ok: true, subtitulos: [cue('nuevo')] }); await tarea;
    assert.equal(r.app.subs.find((s) => s.text === 'nuevo').start, 901);
    assert.equal(r.app.subs.find((s) => s.id === 1).text, 'edición durante espera');
    assert.equal(r.editor.undo(), true); assert.equal(r.app.subs[0].text, 'edición durante espera');
    assert.equal(r.editor.undo(), true); assert.equal(r.app.subs[0].text, 'anterior A');
});

for (const cambio of ['proyecto', 'video', 'srt tradicional', 'pista', 'pista ida y vuelta', 'identidad de pista']) {
    test(`SRT cabezal: descarta respuesta tras cambio de ${cambio}`, async () => {
        const r = await renderer(), d = diferida(); r.api.importarSRT = () => d.promise;
        const tarea = r.importar();
        if (cambio === 'proyecto') {
            r.api.abrirProyecto = async () => ({ ok: true, datos: { version: 2, pistas: { original: { subs: [cue('otro documento')] }, traduccion: { subs: [] } } } });
            await r.context.abrirProyecto();
        } else if (cambio === 'video') {
            r.api.importarVideo = async () => ({ ok: true, ruta: 'B.mp4', nombre: 'B.mp4', url: 'subitor://b/', duracion: 10 });
            await r.context.importar();
        } else if (cambio === 'srt tradicional') {
            r.api.importarSRT = async () => ({ ok: true, subtitulos: [cue('reemplazo tradicional')] }); await r.tradicional();
        } else if (cambio === 'identidad de pista') {
            r.app.pistas.original = { subs: [cue('nueva pista')], base: null }; r.app.subs = r.app.pistas.original.subs;
        } else { await r.cambiar('traduccion'); if (cambio === 'pista ida y vuelta') await r.cambiar('original'); }
        const antes = r.estado(); d.resolve({ ok: true, subtitulos: [cue('obsoleto')] }); await tarea;
        assert.deepEqual(r.estado(), antes);
    });
}

test('SRT cabezal: dos importaciones consecutivas tienen Undo independiente', async () => {
    const r = await renderer(); await r.importar(); r.app.current = 50; await r.importar();
    assert.equal(r.app.subs.length, 6); assert.equal(new Set(r.app.subs.map((s) => s.id)).size, 6);
    assert.equal(r.editor.undo(), true); assert.equal(r.app.subs.length, 4);
    assert.equal(r.editor.undo(), true); assert.equal(r.app.subs.length, 2);
    assert.equal(r.editor.redo(), true); assert.equal(r.editor.redo(), true); assert.equal(r.app.subs.length, 6);
});

test('SRT cabezal: dos diálogos fuera de orden solo aplican el último', async () => {
    const r = await renderer(), a = diferida(), b = diferida(); let n = 0;
    r.api.importarSRT = () => (++n === 1 ? a.promise : b.promise);
    const primera = r.importar(); r.app.current = 10; const segunda = r.importar();
    b.resolve({ ok: true, subtitulos: [cue('último')] }); await segunda;
    const antes = r.estado(); a.resolve({ ok: true, subtitulos: [cue('viejo')] }); await primera;
    assert.deepEqual(r.estado(), antes); assert.equal(r.app.subs.find((s) => s.text === 'último').start, 11);
});

for (const fallo of ['lista', 'timeline', 'preview']) {
    test(`SRT cabezal: fallo de ${fallo} revierte modelo, DOM, selección e historial`, async () => {
        const r = await renderer(); r.editor.update(1, 'text', 'pendiente'); r.editor.undo();
        const antes = r.estado(), subs = r.app.subs, nodos = [...r.el('listaSubs').childNodes];
        const objeto = fallo === 'lista' ? r.editor : fallo === 'timeline' ? r.window.AppTimeline : r.window.AppPreview;
        const metodo = fallo === 'preview' ? 'refresh' : 'render', original = objeto[metodo];
        objeto[metodo] = function (...args) { original.apply(this, args); throw Error('fallo de dibujo'); };
        await r.importar(); objeto[metodo] = original;
        assert.deepEqual(r.estado(), antes); assert.strictEqual(r.app.subs, subs);
        assert.deepEqual(r.el('listaSubs').childNodes, nodos); assert.equal(r.editor.redo(), true);
    });
}

test('SRT cabezal: parser real rechaza un archivo con bloque inválido sin insertar los anteriores', async () => {
    const r = await renderer(); r.main.archivos.set('entrada.srt', srt + '\n3\n00:00:09,000 --> 00:00:08,000\ninválido\n');
    const antes = r.estado(); await r.importar(); assert.deepEqual(r.estado(), antes);
    assert.match(r.el('mensaje').textContent, /Error/);
});

test('SRT cabezal: guardar v2, reabrir y exportar SRT/ASS usa el documento completo', async () => {
    const r = await renderer(); await r.importar(); const subs = copiar(r.app.subs);
    await r.context.guardarProyecto();
    const proyecto = JSON.parse(r.main.archivos.get('subtitulos.subito'));
    assert.equal(proyecto.version, 2); assert.equal(proyecto.pistas.original.base, null);
    r.main.abrir('subtitulos.subito'); await r.context.abrirProyecto();
    assert.deepEqual(Array.from(r.app.subs, ({ start, end, text }) => ({ start, end, text })), subs.map(({ start, end, text }) => ({ start, end, text })));
    assert.equal(r.editor.undo(), false);
    await r.window.AppExport.srt(); await r.window.AppExport.ass();
    const exportado = whisper.parsearSrt(r.main.archivos.get('subtitulos.srt'));
    assert.equal(exportado.length, subs.length); assert.equal(exportado.find((s) => s.text === 'importado uno').start, 901);
    const ass = r.main.archivos.get('subtitulos.ass');
    assert.match(ass, /0:15:01\.00,0:15:03\.00/); assert.match(ass, /anterior A/); assert.match(ass, /importado dos/);
});

test('SRT cabezal: importación tradicional sigue reemplazando, sin offset y con base propia', async () => {
    const r = await renderer(); await r.importar(); const otra = copiar(r.app.pistas.traduccion);
    await r.tradicional(); assert.equal(r.app.subs.length, 2); assert.equal(r.app.subs[0].start, 1);
    assert.equal(r.app.subs[0].text, 'importado uno'); assert.deepEqual(copiar(r.app.pistas.original.base), copiar(r.app.subs));
    assert.deepEqual(copiar(r.app.pistas.traduccion), otra); assert.equal(r.editor.undo(), false);
});

test('SRT cabezal: pista vacía selecciona un importado y Undo recupera selección vacía y base null', async () => {
    const r = await renderer(); r.app.pistas.traduccion = { subs: [], base: null }; await r.cambiar('traduccion');
    await r.importar(); assert.ok(r.app.subs.some((s) => s.id === r.app.selectedId));
    assert.equal(r.editor.undo(), true); assert.equal(r.app.subs.length, 0); assert.equal(r.app.selectedId, null);
    assert.equal(r.app.pistas.traduccion.base, null); assert.equal(r.editor.redo(), true); assert.equal(r.app.subs.length, 2);
});

test('SRT cabezal: un error obsoleto no sobrescribe mensajes del nuevo documento', async () => {
    const r = await renderer(), d = diferida(); r.api.importarSRT = () => d.promise;
    const tarea = r.importar(); await r.cambiar('traduccion');
    r.el('mensaje').textContent = 'mensaje vigente';
    d.reject(Error('error antiguo')); await tarea; assert.equal(r.el('mensaje').textContent, 'mensaje vigente');
});

for (const aplicar of [false, true]) {
    test(`SRT cabezal: ${aplicar ? 'aplicar invalida' : 'cancelar conserva'} una transcripción pendiente`, async () => {
        const r = await renderer(), d = diferida(); let cancelaciones = 0;
        r.app.video = { url: 'subitor://a/', ruta: 'A.mp4', nombre: 'A.mp4', dur: 1000 };
        r.api.onTranscribeProgress = () => () => {};
        r.api.transcribir = () => d.promise;
        r.api.cancelarTranscripcion = async () => { cancelaciones++; return { ok: true }; };
        const tarea = r.context.transcribir(false);
        if (!aplicar) r.api.importarSRT = async () => ({ ok: false });
        await r.importar(); const antes = r.estado();
        d.resolve({ subtitulos: [cue('transcripción pendiente')] }); await tarea;
        assert.equal(cancelaciones, aplicar ? 1 : 0);
        if (aplicar) assert.deepEqual(r.estado(), antes);
        else assert.equal(r.app.subs[0].text, 'transcripción pendiente');
    });
}

test('SRT cabezal: añadir o dividir después de insertar, Undo y Redo no duplica IDs', async () => {
    const r = await renderer(); await r.importar(); r.editor.undo(); r.editor.redo();
    const s = r.app.subs[0]; r.editor.split((s.start + s.end) / 2, s.id); r.editor.add();
    assert.equal(new Set(r.app.subs.map((s) => s.id)).size, r.app.subs.length);
    assert.ok(r.app.subs.every((s) => Number.isSafeInteger(s.id) && s.id > 0));
});

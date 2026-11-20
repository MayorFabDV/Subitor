'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const raiz = path.join(__dirname, '..');
const copiar = (dato) => JSON.parse(JSON.stringify(dato));
const contenido = (subs) => Array.from(subs, (s) => ({ start: s.start, end: s.end, text: s.text }));
const segmento = (text = 'uno dos tres cuatro cinco seis') => ({ id: 1, start: 0.123456789, end: 6.987654321, text });

function principal({ ruta = 'C:\\virtual\\proyecto.subito', disco = false } = {}) {
    const handlers = {}, archivos = new Map(), guardados = [];
    let cancelado = false, falloEscritura = false;
    const archivo = path.join(raiz, 'src/main/ipc.js');
    const requerir = createRequire(archivo);
    const fakeFs = {
        readFileSync: (p) => archivos.get(p), existsSync: () => false,
        writeFileSync: (p, texto) => { if (falloEscritura) throw Error('error de disco simulado'); archivos.set(p, texto); },
    };
    const electron = {
        ipcMain: { handle: (id, fn) => { handlers[id] = fn; } },
        BrowserWindow: { fromWebContents: () => null },
        dialog: {
            showSaveDialog: async () => ({ canceled: cancelado, filePath: ruta }),
            showOpenDialog: async () => ({ canceled: cancelado, filePaths: [ruta] }),
        },
    };
    const context = vm.createContext({ module: { exports: {} }, console, require: (id) =>
        id === 'electron' ? electron : id === 'fs' ? (disco ? fs : fakeFs) : requerir(id),
    });
    vm.runInContext(fs.readFileSync(archivo, 'utf8'), context, { filename: archivo });
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    context.module.exports.register({ validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios, ffmpeg: { duracion: () => 0 }, bins: {}, registrarVideo: () => 'subitor://nuevo/' });
    const emisor = {};
    const ejecutar = (nombre, datos) => handlers[`subitor:${nombre}`](ipcPrueba.evento(emisor), datos);
    return {
        ejecutar, guardados,
        poner(datos) { archivos.set(ruta, JSON.stringify(datos)); },
        leer: () => JSON.parse(disco ? fs.readFileSync(ruta, 'utf8') : archivos.get(ruta)),
        cancelar: (valor) => { cancelado = valor; },
        fallar: () => { falloEscritura = true; },
        api: {
            async guardarProyecto(datos) {
                guardados.push(copiar(datos));
                return ejecutar('guardar-proyecto', datos);
            },
            abrirProyecto: () => ejecutar('abrir-proyecto'),
        },
    };
}

async function renderer(main = principal()) {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) {
            const listeners = new Map();
            elementos.set(id, {
                value: '', style: {}, options: [], load() {},
                addEventListener(tipo, fn) {
                    if (!listeners.has(tipo)) listeners.set(tipo, []);
                    listeners.get(tipo).push(fn);
                },
                async emitir(tipo) { for (const fn of listeners.get(tipo) || []) await fn({ target: this }); },
            });
        }
        return elementos.get(id);
    };
    const api = { ...main.api, getEstado: async () => ({ premium: false, cuota: {}, modelosPermitidos: [], binariosOk: {} }) };
    const window = {
        addEventListener() {}, subitor: api,
        AppTimeline: { init() {}, setCallbacks() {}, render() {}, total: () => 20 }, AppPlayer: { init() {} },
    };
    const context = vm.createContext({ window, document: { getElementById: el }, console, setTimeout: () => 0, clearTimeout() {} });
    for (const nombre of ['../../shared/timestamps.js', '../../shared/proyectos.js', 'license.js', 'editor.js', 'app.js']) {
        const ruta = path.join(raiz, 'src/renderer/js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        if (nombre === 'editor.js') window.AppEditor.render = () => {};
    }
    await new Promise(setImmediate);
    const app = window.App, editor = window.AppEditor;
    const cambiar = async (nombre) => {
        el('selPista').value = nombre;
        await el('selPista').emitir('change');
        assert.strictEqual(app.subs, app.pistas[nombre].subs);
    };
    app.subs.push(segmento());
    app.pistas.traduccion.subs.push(segmento('one two three four five six'));
    for (const nombre of ['original', 'traduccion']) { await cambiar(nombre); editor.fijarBase(); }
    await cambiar('original');
    return {
        app, editor, api, el, main, cambiar,
        guardar: () => context.guardarProyecto(), abrir: () => context.abrirProyecto(),
        estado: () => copiar({ video: app.video, pistas: app.pistas, subs: app.subs, pistaActiva: app.pistaActiva, selectedId: app.selectedId,
            historiales: vm.runInContext('({ original: historialActual(window.App.pistas.original), traduccion: historialActual(window.App.pistas.traduccion) })', context) }),
    };
}

test('F11: guardar y reabrir conserva ambas bases, aunque cada pista tenga otro límite', async () => {
    const r = await renderer();
    const bases = copiar({ original: r.app.pistas.original.base, traduccion: r.app.pistas.traduccion.base });
    r.editor.limitarPalabras(1);
    await r.cambiar('traduccion'); r.editor.limitarPalabras(3);
    const visibles = copiar(r.app.pistas);
    r.el('selPalabras').value = '3';
    await r.guardar();
    const guardado = r.main.leer();
    assert.equal(guardado.version, 2);
    assert.deepEqual(guardado.pistas.original.base, bases.original);
    assert.deepEqual(guardado.pistas.traduccion.base, bases.traduccion);
    await r.abrir();
    for (const nombre of ['original', 'traduccion']) {
        await r.cambiar(nombre);
        assert.deepEqual(contenido(r.app.subs), contenido(visibles[nombre].subs));
        assert.deepEqual(copiar(r.app.pistas[nombre].base), bases[nombre]);
        assert.equal(r.editor.undo(), false);
        assert.equal(r.editor.redo(), false);
        assert.equal(r.editor.limitarPalabras(10), true);
        assert.deepEqual(contenido(r.app.subs), contenido(bases[nombre]));
    }
});

test('F11: los mismos cambios de límite producen el mismo resultado tras reabrir', async () => {
    const r = await renderer();
    const esperados = [];
    for (const max of [1, 2, 3, 10, 1, 0]) {
        r.editor.limitarPalabras(max);
        esperados.push(contenido(r.app.subs));
    }
    r.editor.limitarPalabras(2);
    await r.guardar(); await r.abrir();
    for (const [i, max] of [1, 2, 3, 10, 1, 0].entries()) {
        r.editor.limitarPalabras(max);
        assert.deepEqual(contenido(r.app.subs), esperados[i]);
    }
});

for (const cambio of ['texto', 'tiempo', 'dividir', 'unir', 'añadir', 'eliminar']) {
    test(`F11: edición manual de ${cambio} conserva base=null durante ciclos de guardado`, async () => {
        const r = await renderer();
        r.editor.limitarPalabras(2);
        const s = r.app.subs[0];
        if (cambio === 'texto') r.editor.update(s.id, 'text', 'edición manual protegida');
        if (cambio === 'tiempo') r.editor.update(s.id, 'start', s.start + 0.00001);
        if (cambio === 'dividir') r.editor.split(s.start + (s.end - s.start) / 2, s.id);
        if (cambio === 'unir') r.editor.mergeNext(s.id);
        if (cambio === 'añadir') r.editor.add();
        if (cambio === 'eliminar') r.editor.remove(s.id);
        const editados = contenido(r.app.subs);
        for (let i = 0; i < 2; i++) {
            await r.guardar();
            assert.strictEqual(r.main.leer().pistas.original.base, null);
            await r.abrir();
            assert.strictEqual(r.app.pistas.original.base, null);
            assert.deepEqual(contenido(r.app.subs), editados);
            assert.equal(r.editor.limitarPalabras(10), false);
            assert.equal(r.editor.limitarPalabras(0), false);
        }
    });
}

test('F11: proyectos antiguos sin base cargan sin inferir una fuente canónica', async () => {
    const r = await renderer();
    const legado = { version: 1, pistaActiva: 'original', limitePalabras: 1,
        pistas: { original: { subs: [segmento('texto manual del archivo')] }, traduccion: { subs: [segmento('manual translation')] } } };
    r.main.poner(legado);
    await r.abrir();
    for (const nombre of ['original', 'traduccion']) {
        await r.cambiar(nombre);
        assert.strictEqual(r.app.pistas[nombre].base, null);
        r.el('selPalabras').value = '0';
        await r.el('selPalabras').emitir('change');
        assert.match(r.el('mensaje').textContent, /base de segmentación/);
        assert.doesNotMatch(r.el('mensaje').textContent, /ediciones manuales/);
        assert.equal(r.editor.limitarPalabras(1), true);
        const divididos = contenido(r.app.subs);
        assert.equal(r.editor.limitarPalabras(10), false);
        assert.deepEqual(contenido(r.app.subs), divididos);
        assert.equal(r.editor.undo(), true);
        assert.deepEqual(contenido(r.app.subs), contenido(legado.pistas[nombre].subs));
    }
});

test('F11: bases y segmentos restaurados no comparten referencias entre pistas ni con el payload', async () => {
    const r = await renderer();
    const compartido = [segmento()];
    const pista = { subs: compartido, base: compartido };
    const datos = { version: 2, pistas: { original: pista, traduccion: pista }, pistaActiva: 'original' };
    r.api.abrirProyecto = async () => ({ ok: true, nombre: 'alias.subito', datos });
    await r.abrir();
    const o = r.app.pistas.original, t = r.app.pistas.traduccion;
    assert.notStrictEqual(o, t);
    assert.notStrictEqual(o.subs, t.subs);
    assert.notStrictEqual(o.base, t.base);
    assert.notStrictEqual(o.subs, o.base);
    assert.notStrictEqual(o.base[0], t.base[0]);
    assert.notStrictEqual(o.subs[0], o.base[0]);
    o.base[0].text = 'solo esta base';
    assert.equal(t.base[0].text, segmento().text);
    assert.equal(o.subs[0].text, segmento().text);
    assert.equal(compartido[0].text, segmento().text);
});

test('F11: Undo/Redo después de cargar conserva bases e historiales por pista', async () => {
    const r = await renderer();
    r.editor.limitarPalabras(1);
    await r.guardar(); await r.abrir();
    const fragmentos = contenido(r.app.subs);
    r.editor.limitarPalabras(10);
    assert.equal(r.editor.undo(), true);
    assert.deepEqual(contenido(r.app.subs), fragmentos);
    assert.equal(r.editor.tieneBase(), true);
    assert.equal(r.editor.redo(), true);
    assert.equal(r.app.subs[0].text, segmento().text);
    r.editor.update(1, 'text', 'edición nueva');
    assert.equal(r.editor.tieneBase(), false);
    await r.cambiar('traduccion');
    assert.equal(r.editor.undo(), false);
    await r.cambiar('original');
    assert.equal(r.editor.undo(), true);
    assert.equal(r.editor.tieneBase(), true);
    assert.ok(r.editor.byId(r.app.selectedId));
});

for (const defecto of ['tipo', 'no-finito', 'intervalo', 'texto-antiguo', 'tiempo-antiguo', 'limite-interno', 'base-vacia', 'base-sin-segmentos']) {
    test(`F11: base inválida (${defecto}) no sustituye datos, video, selección ni historial`, async () => {
        const r = await renderer();
        r.editor.limitarPalabras(1);
        const datos = { version: 2, pistaActiva: 'original', video: { ruta: 'nuevo.mp4', nombre: 'nuevo.mp4' }, pistas: copiar(r.app.pistas) };
        const pista = datos.pistas.original;
        if (defecto === 'tipo') pista.base = 'no es una lista';
        if (defecto === 'no-finito') pista.base[0].start = NaN;
        if (defecto === 'intervalo') pista.base[0].end = pista.base[0].start;
        if (defecto === 'texto-antiguo') pista.base[0].text = 'texto antiguo que no debe recuperarse';
        if (defecto === 'tiempo-antiguo') pista.base[0].end += 1;
        if (defecto === 'limite-interno') { pista.subs[0].end += 0.001; pista.subs[1].start += 0.001; }
        if (defecto === 'base-vacia') pista.base = [];
        if (defecto === 'base-sin-segmentos') pista.subs = [];
        r.editor.update(r.app.subs[0].id, 'text', 'pendiente de rehacer');
        r.editor.undo();
        const antes = r.estado();
        const pistaAnterior = r.app.pistas.original;
        r.api.abrirProyecto = async () => ({ ok: true, nombre: 'inválido.subito', datos, videoInfo: { url: 'subitor://nuevo/', duracion: 20 } });
        await r.abrir();
        assert.deepEqual(r.estado(), antes);
        assert.strictEqual(r.app.pistas.original, pistaAnterior);
        assert.match(r.el('mensaje').textContent, /error|base|inválid/i);
        assert.equal(r.editor.redo(), true);
    });
}

test('F11: una base inválida en la pista inactiva también se rechaza antes de cargar', async () => {
    const r = await renderer();
    const datos = { version: 2, pistas: copiar(r.app.pistas), pistaActiva: 'original' };
    datos.pistas.traduccion.base[0].text = 'otra traducción obsoleta';
    const antes = r.estado();
    r.main.poner(datos);
    await r.abrir();
    assert.deepEqual(r.estado(), antes);
});

test('F11: pista activa inválida se detecta antes de asignar las bases preparadas', async () => {
    const r = await renderer();
    const antes = r.estado();
    r.main.poner({ version: 2, pistas: copiar(r.app.pistas), pistaActiva: 'inexistente' });
    await r.abrir();
    assert.deepEqual(r.estado(), antes);
});

test('F11: main rechaza una base inválida antes de escribir el proyecto anterior', async () => {
    const r = await renderer();
    await r.guardar();
    const anterior = r.main.leer();
    const datos = { version: 2, pistas: copiar(r.app.pistas) };
    datos.pistas.traduccion.base[0].end = 0;
    await assert.rejects(r.main.ejecutar('guardar-proyecto', datos));
    assert.deepEqual(r.main.leer(), anterior);
    r.main.poner(datos);
    await assert.rejects(r.main.ejecutar('abrir-proyecto'));
});

test('F11: cancelar o fallar la escritura conserva las bases y el trabajo en memoria', async () => {
    const r = await renderer();
    r.editor.limitarPalabras(2);
    const antes = r.estado();
    r.main.cancelar(true);
    await r.guardar(); await r.abrir();
    assert.deepEqual(r.estado(), antes);
    r.main.cancelar(false); r.main.fallar();
    await r.guardar();
    assert.deepEqual(r.estado(), antes);
});

test('F11: una base vacía válida se conserva como array, distinta de null', async () => {
    const r = await renderer();
    r.main.poner({ version: 2, pistas: { original: { subs: [], base: [] }, traduccion: { subs: [], base: [] } } });
    await r.abrir();
    assert.deepEqual(copiar(r.app.pistas.original.base), []);
    assert.deepEqual(copiar(r.app.pistas.traduccion.base), []);
    assert.notStrictEqual(r.app.pistas.original.base, r.app.pistas.traduccion.base);
    assert.equal(r.app.selectedId, null);
});

test('F11: bases con huecos, solapamientos y texto multilínea recomponen sin cambiar tiempos', async () => {
    const r = await renderer();
    r.app.subs.splice(0, 1, segmento('uno\ndos tres'), { id: 2, start: 2, end: 4, text: 'bloque solapado' }, { id: 3, start: 12, end: 14, text: 'tras hueco' });
    r.editor.fijarBase();
    const base = contenido(r.app.pistas.original.base);
    r.editor.limitarPalabras(1);
    await r.guardar(); await r.abrir();
    assert.equal(r.editor.limitarPalabras(0), true);
    assert.deepEqual(contenido(r.app.subs), base);
});

test('F11 integración: guardar y reabrir un archivo .subito real conserva la base', async () => {
    const directorio = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f11-'));
    try {
        const ruta = path.join(directorio, 'proyecto.subito');
        const r = await renderer(principal({ ruta, disco: true }));
        r.editor.limitarPalabras(1);
        await r.guardar();
        const escrito = JSON.parse(fs.readFileSync(ruta, 'utf8'));
        assert.equal(escrito.pistas.original.base[0].text, segmento().text);
        await r.abrir();
        assert.equal(r.editor.limitarPalabras(10), true);
        assert.deepEqual(contenido(r.app.subs), contenido([segmento()]));
    } finally {
        fs.rmSync(directorio, { recursive: true, force: true });
    }
});

test('F11: una sesión nueva recupera la base del archivo, no la de la sesión anterior', async () => {
    const main = principal();
    const escritor = await renderer(main);
    escritor.app.subs[0].text = 'fuente distinta guardada en disco';
    escritor.editor.fijarBase();
    const baseGuardada = contenido(escritor.app.pistas.original.base);
    escritor.editor.limitarPalabras(1);
    await escritor.guardar();
    const lector = await renderer(main);
    assert.notDeepEqual(contenido(lector.app.pistas.original.base), baseGuardada);
    await lector.abrir();
    assert.equal(lector.editor.limitarPalabras(0), true);
    assert.deepEqual(contenido(lector.app.subs), baseGuardada);
    assert.notStrictEqual(lector.app.pistas.original.base, escritor.app.pistas.original.base);
    assert.equal(escritor.app.subs.length, 5);
});

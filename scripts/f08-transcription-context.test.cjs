'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');

const raiz = path.join(__dirname, '..');
const copiar = (valor) => JSON.parse(JSON.stringify(valor));
const cue = (text) => ({ id: 1, start: 0, end: 4, text });
const resultado = (text) => ({ ok: true, subtitulos: [cue(text)] });
function diferida() {
    let resolve, reject;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
}

class Elemento {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.value = '';
        this.textContent = '';
        this.style = {};
        this.hidden = true;
        this.children = [];
        this.listeners = new Map();
    }
    set innerHTML(valor) {
        this.children = [];
        if (this.tagName === 'SELECT') this.value = '';
    }
    get options() { return this.children; }
    appendChild(e) {
        this.children.push(e);
        if (this.tagName === 'SELECT' && !this.value) this.value = e.value;
    }
    addEventListener(tipo, fn) {
        if (!this.listeners.has(tipo)) this.listeners.set(tipo, []);
        this.listeners.get(tipo).push(fn);
    }
    async emitir(tipo) { for (const fn of this.listeners.get(tipo) || []) await fn({ target: this }); }
    load() {}
    focus() {}
}

async function renderer() {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) elementos.set(id, new Elemento(id.startsWith('sel') ? 'select' : 'div'));
        return elementos.get(id);
    };
    const solicitudes = [];
    let cancelaciones = 0;
    let cierresArrastre = 0;
    let lecturasEstado = 0;
    const handlers = {
        'subitor:get-estado': async () => ({
            premium: true, licencia: {}, cuota: {}, modelosPermitidos: [{ nombre: 'ggml-small.bin' }],
            binariosOk: { whisper: true, ffmpeg: true, ffprobe: true },
        }),
        'subitor:cancel-transcribe': async () => ({ ok: true }),
    };
    const ipc = new EventEmitter();
    ipc.invoke = async (canal, datos) => {
        if (canal === 'subitor:transcribe') {
            const d = diferida();
            solicitudes.push({ ...d, opts: datos });
            return d.promise;
        }
        if (canal === 'subitor:cancel-transcribe') cancelaciones++;
        if (canal === 'subitor:get-estado') lecturasEstado++;
        if (!handlers[canal]) throw new Error(`IPC no simulado: ${canal}`);
        return handlers[canal](datos);
    };
    const window = {
        addEventListener() {}, AppPlayer: { init() {}, prepararMedio: async (url) => ({ url, duracion: 0, aviso: null }) },
        AppTimeline: {
            init() {}, setCallbacks() {}, render() {}, total: () => 20,
            finalizarArrastre() { cierresArrastre++; },
        },
    };
    const preload = vm.createContext({ require: () => ({
        ipcRenderer: ipc, contextBridge: { exposeInMainWorld: (nombre, api) => { window[nombre] = api; } },
    }) });
    vm.runInContext(fs.readFileSync(path.join(raiz, 'preload.cjs'), 'utf8'), preload);
    let timerId = 0;
    const timers = new Map();
    const context = vm.createContext({
        window, document: { getElementById: el, createElement: (tag) => new Elemento(tag) }, console,
        setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
        clearTimeout: (id) => timers.delete(id),
    });
    for (const nombre of ['../../shared/timestamps.js', '../../shared/proyectos.js', 'license.js', 'editor.js', 'app.js']) {
        const ruta = path.join(raiz, 'src/renderer/js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        if (nombre === 'editor.js') window.AppEditor.render = () => {};
    }
    await new Promise(setImmediate);
    const app = window.App;
    const editor = window.AppEditor;
    app.video = { ruta: 'A.mp4', nombre: 'A.mp4', url: 'subitor://a/', dur: 20 };
    app.subs.push(cue('Original A'));
    app.pistas.traduccion.subs.push(cue('Translation A'));
    app.selectedId = 1;
    editor.fijarBase();
    el('selPalabras').value = '0';
    el('selModelo').value = 'ggml-small.bin';

    return {
        app, editor, el, ipc, window, handlers, solicitudes, context,
        ejecutar: (nombre, ...args) => context[nombre](...args),
        async cambiarPista(nombre) {
            el('selPista').value = nombre;
            await el('selPista').emitir('change');
        },
        iniciar(traducir = false) {
            const tarea = context.transcribir(traducir);
            return { tarea, trabajo: solicitudes[solicitudes.length - 1] };
        },
        progreso(trabajo, progreso) {
            ipc.emit('subitor:transcribe-progress', {}, { operacionId: trabajo.opts.operacionId, progreso });
        },
        cancelaciones: () => cancelaciones,
        lecturasEstado: () => lecturasEstado,
        cierres: () => cierresArrastre,
        datos() {
            return copiar({ video: app.video, pistas: app.pistas, subs: app.subs,
                pistaActiva: app.pistaActiva, selectedId: app.selectedId, estado: app.estado,
                historiales: vm.runInContext('({ original: historialActual(window.App.pistas.original), traduccion: historialActual(window.App.pistas.traduccion) })', context),
            });
        },
        aviso() { return el('mensaje').textContent; },
        progresoVisible() { return [el('progresoWrap').hidden, el('progresoBar').style.width, el('progresoTxt').textContent]; },
        async cargar(tipo) {
            if (tipo === 'SRT') {
                handlers['subitor:importar-srt'] = async () => ({ ok: true, nombre: 'B.srt', subtitulos: [cue('SRT B')] });
                return context.importarSRT();
            }
            if (tipo === 'video' || tipo === 'mismo-video') {
                const nombre = tipo === 'mismo-video' ? 'A.mp4' : 'B.mp4';
                handlers['subitor:import'] = async () => ({ ok: true, nombre, ruta: nombre, url: 'subitor://b/', duracion: 20 });
                return context.importar();
            }
            handlers['subitor:abrir-proyecto'] = async () => ({
                ok: true, nombre: 'B.subito',
                videoInfo: tipo === 'proyecto-sin-video' ? null : { url: 'subitor://b/', duracion: 20 },
                datos: {
                    video: tipo === 'proyecto-sin-video' ? null : { ruta: 'B.mp4', nombre: 'B.mp4' },
                    pistaActiva: 'original',
                    pistas: { original: { subs: [cue('Proyecto B')] }, traduccion: { subs: [cue('Translation B')] } },
                },
            });
            return context.abrirProyecto();
        },
    };
}

for (const traducir of [false, true]) {
    for (const tipo of ['video', 'mismo-video', 'proyecto', 'proyecto-sin-video', 'SRT']) {
        test(`F08: resultado tardío de ${traducir ? 'traducción' : 'transcripción'} no modifica ${tipo} B`, async () => {
            const r = await renderer();
            const a = r.iniciar(traducir);
            await r.cargar(tipo);
            r.editor.add();
            r.editor.update(r.app.selectedId, 'text', 'edición B');
            r.editor.undo();
            const antes = r.datos();
            const aviso = r.aviso();
            const lecturas = r.lecturasEstado();
            const cierres = r.cierres();
            a.trabajo.resolve({ ...resultado('resultado obsoleto A'), aviso: 'aviso antiguo' });
            await a.tarea;
            assert.deepEqual(r.datos(), antes);
            assert.equal(r.aviso(), aviso);
            assert.equal(r.lecturasEstado(), lecturas);
            assert.equal(r.cierres(), cierres);
            assert.equal(r.editor.redo(), true);
        });
    }
}

for (const volver of [false, true]) {
    test(`F08: cambiar de pista${volver ? ' y volver' : ''} invalida la operación original`, async () => {
        const r = await renderer();
        const a = r.iniciar(true);
        await r.cambiarPista('traduccion');
        if (volver) await r.cambiarPista('original');
        const antes = r.datos();
        a.trabajo.resolve(resultado('traducción obsoleta'));
        await a.tarea;
        assert.deepEqual(r.datos(), antes);
        assert.ok(r.cancelaciones() >= 1);
    });
}

test('F08: editar la pista destino durante la espera impide sobrescribir trabajo manual', async () => {
    const r = await renderer();
    const a = r.iniciar();
    r.editor.update(1, 'text', 'edición mientras transcribe');
    const antes = r.datos();
    a.trabajo.resolve(resultado('no debe reemplazar la edición'));
    await a.tarea;
    assert.deepEqual(r.datos(), antes);
    assert.equal(r.editor.undo(), true);
    assert.equal(r.app.subs[0].text, 'Original A');
});

for (const tipo of ['video', 'proyecto', 'SRT']) {
    test(`F08: cancelar el diálogo de ${tipo} no invalida una transcripción vigente`, async () => {
        const r = await renderer();
        const a = r.iniciar();
        const canal = tipo === 'video' ? 'subitor:import' : tipo === 'proyecto' ? 'subitor:abrir-proyecto' : 'subitor:importar-srt';
        r.handlers[canal] = async () => ({ ok: false });
        await r.ejecutar(tipo === 'video' ? 'importar' : tipo === 'proyecto' ? 'abrirProyecto' : 'importarSRT');
        a.trabajo.resolve(resultado('resultado autorizado'));
        await a.tarea;
        assert.equal(r.app.subs[0].text, 'resultado autorizado');
        assert.equal(r.cancelaciones(), 0);
    });
}

test('F08: un SRT inválido no invalida el contexto vigente', async () => {
    const r = await renderer();
    const a = r.iniciar();
    r.handlers['subitor:importar-srt'] = async () => ({ ok: true, subtitulos: [{ start: 2, end: 1, text: 'inválido' }] });
    await r.ejecutar('importarSRT');
    a.trabajo.resolve(resultado('resultado autorizado'));
    await a.tarea;
    assert.equal(r.app.subs[0].text, 'resultado autorizado');
});

for (const error of ['Error de Whisper A', 'Cuota diaria superada A', 'Transcripción cancelada.']) {
    test(`F08: error obsoleto (${error}) no sobrescribe notificaciones del documento nuevo`, async () => {
        const r = await renderer();
        const a = r.iniciar();
        await r.cargar('video');
        const antes = r.datos();
        const aviso = r.aviso();
        a.trabajo.reject(new Error(error));
        await a.tarea;
        assert.deepEqual(r.datos(), antes);
        assert.equal(r.aviso(), aviso);
        assert.equal(r.el('licenciaModal').hidden, true);
    });
}

test('F08: callbacks de progreso ya encolados de A se ignoran después de cambiar de documento', async () => {
    const r = await renderer();
    const a = r.iniciar();
    const listener = r.ipc.listeners('subitor:transcribe-progress')[0];
    await r.cargar('video');
    const antes = r.progresoVisible();
    r.progreso(a.trabajo, 80);
    listener({}, { operacionId: a.trabajo.opts.operacionId, progreso: 90 });
    assert.deepEqual(r.progresoVisible(), antes);
    a.trabajo.resolve(resultado('obsoleto'));
    await a.tarea;
    assert.equal(r.ipc.listenerCount('subitor:transcribe-progress'), 0);
});

test('F08: cancelar descarta incluso una respuesta exitosa y no inicia otra petición', async () => {
    const r = await renderer();
    const a = r.iniciar();
    const antes = r.datos();
    await r.ejecutar('transcribir', false);
    assert.equal(r.solicitudes.length, 1);
    assert.equal(r.cancelaciones(), 1);
    a.trabajo.resolve(resultado('éxito después de cancelar'));
    await a.tarea;
    assert.deepEqual(r.datos(), antes);
    assert.match(r.aviso(), /cancelad/i);
    assert.equal(r.el('progresoWrap').hidden, true);
});

test('F08: operaciones consecutivas tienen IDs distintos y B ignora el progreso tardío de A', async () => {
    const r = await renderer();
    const a = r.iniciar();
    const listenerAntiguo = r.ipc.listeners('subitor:transcribe-progress')[0];
    a.trabajo.resolve(resultado('resultado A'));
    await a.tarea;
    const b = r.iniciar(true);
    assert.equal(typeof a.trabajo.opts.operacionId, 'string');
    assert.notEqual(a.trabajo.opts.operacionId, b.trabajo.opts.operacionId);
    r.progreso(b.trabajo, 25);
    assert.equal(r.el('progresoTxt').textContent, '25%');
    const ui = r.progresoVisible();
    r.progreso(a.trabajo, 99);
    listenerAntiguo({}, { operacionId: a.trabajo.opts.operacionId, progreso: 100 });
    assert.deepEqual(r.progresoVisible(), ui);
    assert.equal(r.el('btnTraducir').textContent, 'Cancelar');
    b.trabajo.resolve(resultado('resultado B'));
    await b.tarea;
    assert.equal(r.app.pistas.traduccion.subs[0].text, 'resultado B');
    assert.equal(r.app.pistas.original.subs[0].text, 'resultado A');
    assert.equal(r.ipc.listenerCount('subitor:transcribe-progress'), 0);
});

for (const rechazar of [false, true]) {
    test(`F08: refresco de estado ${rechazar ? 'fallido' : 'exitoso'} tardío no altera el documento nuevo`, async () => {
        const r = await renderer();
        const refresco = diferida();
        r.handlers['subitor:get-estado'] = () => refresco.promise;
        const a = r.iniciar();
        a.trabajo.resolve(resultado('resultado A'));
        await new Promise(setImmediate);
        assert.equal(r.app.subs[0].text, 'resultado A');
        await r.cargar('video');
        const antes = r.datos();
        const aviso = r.aviso();
        if (rechazar) refresco.reject(new Error('Error de estado antiguo'));
        else refresco.resolve({ premium: false, cuota: {}, modelosPermitidos: [], binariosOk: {} });
        await a.tarea;
        assert.deepEqual(r.datos(), antes);
        assert.equal(r.aviso(), aviso);
    });
}

test('F08: no se inicia B mientras sigue pendiente la confirmación de cancelación de A', async () => {
    const r = await renderer();
    const cancelacion = diferida();
    r.handlers['subitor:cancel-transcribe'] = () => cancelacion.promise;
    const a = r.iniciar();
    const cancelar = r.ejecutar('transcribir', false);
    a.trabajo.resolve(resultado('resultado cancelado'));
    await new Promise(setImmediate);
    const repetir = r.ejecutar('transcribir', true);
    assert.equal(r.solicitudes.length, 1);
    cancelacion.resolve({ ok: true });
    await Promise.all([cancelar, repetir, a.tarea]);
    const b = r.iniciar(true);
    assert.equal(r.solicitudes.length, 2);
    b.trabajo.resolve(resultado('B autorizado'));
    await b.tarea;
    assert.equal(r.app.subs[0].text, 'B autorizado');
});

test('Traducción: un fallo nativo que menciona una ruta cancelados no se presenta como cancelación del usuario', async () => {
    const r = await renderer(), a = r.iniciar(true);
    a.trabajo.reject(Error('ffmpeg falló: no se pudo leer C:\\Videos\\cancelados\\prueba.mp4'));
    await a.tarea;
    assert.match(r.aviso(), /^Error:.*ffmpeg/);
    assert.equal(r.cancelaciones(), 0); assert.equal(r.progresoVisible()[0], true);
});

test('Traducción: un aborto no solicitado se informa como interrupción inesperada y no como acción del usuario', async () => {
    const r = await renderer(), a = r.iniciar(true);
    a.trabajo.reject(Error('Transcripción cancelada.')); await a.tarea;
    assert.match(r.aviso(), /^Error:.*sin.*cancelación.*usuario/i);
    assert.equal(r.cancelaciones(), 0);
});

test('Traducción: el rechazo IPC de seguridad no se oculta bajo el mensaje de cancelación', async () => {
    const r = await renderer(), a = r.iniciar(true);
    a.trabajo.reject(Error('Transcripción cancelada por seguridad: Solicitud IPC no autorizada.')); await a.tarea;
    assert.match(r.aviso(), /^Error:.*IPC.*autorizad/i); assert.equal(r.cancelaciones(), 0);
});

test('Traducción/Fase 3: reflejar las pestañas no emite change ni cancela la selección automática del resultado', async () => {
    const r = await renderer(); r.el('selIdioma').value = 'auto'; let cambios = 0;
    r.el('selPista').addEventListener('change', () => cambios++);
    const a = r.iniciar(true); r.context.refreshBotones(); r.context.sincronizarPistasUI();
    await r.el('tabPistaOriginal').emitir('click');
    assert.equal(r.cancelaciones(), 0); assert.equal(cambios, 0);
    assert.doesNotThrow(() => require('../src/main/ipc-seguro').validarOpcionesTranscripcion(a.trabajo.opts));
    a.trabajo.resolve(resultado('English translation')); await a.tarea;
    assert.equal(r.app.pistaActiva, 'traduccion'); assert.equal(r.el('selPista').value, 'traduccion');
    assert.equal(r.app.pistas.original.subs[0].text, 'Original A'); assert.equal(cambios, 0); assert.equal(r.cancelaciones(), 0);
});

test('F08: preload correlaciona el progreso y mantiene el callback numérico', async () => {
    const r = await renderer();
    const recibidos = [];
    const off = r.window.subitor.onTranscribeProgress((p) => recibidos.push(p), 'B');
    r.ipc.emit('subitor:transcribe-progress', {}, { operacionId: 'A', progreso: 90 });
    r.ipc.emit('subitor:transcribe-progress', {}, { operacionId: 'B', progreso: 25 });
    r.ipc.emit('subitor:transcribe-progress', {}, 50);
    off();
    r.ipc.emit('subitor:transcribe-progress', {}, { operacionId: 'B', progreso: 75 });
    assert.deepEqual(recibidos, [25]);
    const legado = [];
    const quitar = r.window.subitor.onTranscribeProgress((p) => legado.push(p));
    r.ipc.emit('subitor:transcribe-progress', {}, 33);
    quitar();
    assert.deepEqual(legado, [33]);
});

test('F08: main conserva la correlación de progreso y resultado sin gestionar procesos nuevos', async () => {
    const ruta = path.join(raiz, 'src/main/ipc.js');
    const requerir = createRequire(ruta);
    const handlers = {};
    const enviados = [];
    const electron = { ipcMain: { handle: (id, fn) => { handlers[id] = fn; } } };
    const context = vm.createContext({ module: { exports: {} }, require: (id) =>
        id === 'electron' ? electron : id === 'fs' ? { unlinkSync() {} } : requerir(id),
    });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), context);
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    context.module.exports.register({
        validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios,
        paths: { modelo: () => 'modelo.bin', dirTemp: () => '/virtual' },
        bins: { whisper: 'whisper.exe', ffmpeg: 'ffmpeg.exe' },
        ffmpeg: { extraerAudio: async () => {} }, license: { isPremium: () => true },
        quota: { consumir: () => ({ ok: true }) },
        whisper: {
            esModeloSoloIngles: () => false,
            async transcribir(opts) { opts.onProgress(25); return { srtPath: '/virtual/a.srt', subtitulos: [cue('A')] }; },
        },
    });
    const res = await handlers['subitor:transcribe'](ipcPrueba.evento({ send: (...args) => enviados.push(args) }), {
        ruta: 'A.mp4', operacionId: 'operacion-A',
    });
    assert.equal(res.operacionId, 'operacion-A');
    assert.equal(enviados[0][1].operacionId, 'operacion-A');
    assert.equal(enviados[0][1].progreso, 25);
    const legado = await handlers['subitor:transcribe'](ipcPrueba.evento({ send: (...args) => enviados.push(args) }), { ruta: 'A.mp4' });
    assert.equal(legado.operacionId, undefined);
    assert.equal(enviados[1][1], 25);
});

test('F08: un resultado obsoleto inválido se descarta antes de validar o notificar errores', async () => {
    const r = await renderer();
    const a = r.iniciar();
    await r.cargar('video');
    const antes = r.datos();
    const aviso = r.aviso();
    a.trabajo.resolve({ subtitulos: [{ start: NaN, end: 0, text: 'inválido y antiguo' }] });
    await a.tarea;
    assert.deepEqual(r.datos(), antes);
    assert.equal(r.aviso(), aviso);
});

test('F08: una cancelación fallida y tardía no sobrescribe el aviso de B', async () => {
    const r = await renderer();
    const cancelacion = diferida();
    r.handlers['subitor:cancel-transcribe'] = () => cancelacion.promise;
    const a = r.iniciar();
    await r.cargar('video');
    const antes = r.datos();
    const aviso = r.aviso();
    a.trabajo.reject(new Error('Error antiguo de Whisper'));
    cancelacion.reject(new Error('Error antiguo al cancelar'));
    await a.tarea;
    assert.deepEqual(r.datos(), antes);
    assert.equal(r.aviso(), aviso);
});

test('F08: después de cargar B se espera el cierre de A antes de iniciar una nueva operación', async () => {
    const r = await renderer();
    const a = r.iniciar();
    await r.cargar('video');
    await r.ejecutar('transcribir', false);
    assert.equal(r.solicitudes.length, 1);
    const antes = r.datos();
    a.trabajo.resolve(resultado('A obsoleta'));
    await a.tarea;
    assert.deepEqual(r.datos(), antes);
    const b = r.iniciar();
    r.progreso(b.trabajo, 30);
    r.progreso(a.trabajo, 90);
    assert.equal(r.el('progresoTxt').textContent, '30%');
    b.trabajo.resolve(resultado('B autorizada'));
    await b.tarea;
    assert.equal(r.app.video.nombre, 'B.mp4');
    assert.equal(r.app.subs[0].text, 'B autorizada');
});

for (const tipo of ['proyecto-invalido', 'SRT-vacio', 'video-error']) {
    test(`F08: ${tipo} no reemplaza el contexto autorizado de A`, async () => {
        const r = await renderer();
        const a = r.iniciar();
        if (tipo === 'proyecto-invalido') {
            r.handlers['subitor:abrir-proyecto'] = async () => ({ ok: true, datos: {
                pistas: { original: { subs: [{ start: 4, end: 1, text: 'inválido' }] } },
            } });
            await r.ejecutar('abrirProyecto');
        } else if (tipo === 'SRT-vacio') {
            r.handlers['subitor:importar-srt'] = async () => ({ ok: true, subtitulos: [] });
            await r.ejecutar('importarSRT');
        } else {
            r.handlers['subitor:import'] = async () => { throw new Error('No se pudo importar el video'); };
            await assert.rejects(r.ejecutar('importar'));
        }
        a.trabajo.resolve(resultado('A autorizada'));
        await a.tarea;
        assert.equal(r.app.subs[0].text, 'A autorizada');
        assert.equal(r.cancelaciones(), 0);
    });
}

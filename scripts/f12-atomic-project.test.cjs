'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const raiz = path.join(__dirname, '..');
const copiar = (v) => JSON.parse(JSON.stringify(v));
const turno = () => new Promise(setImmediate);
function diferida() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
const cue = (text = 'B', id = 1) => ({ id, start: id - 1, end: id + 1, text });
function proyecto(text = 'B') {
    return { version: 2, video: null, pistas: {
        original: { subs: [cue(text)], base: [cue(text)] },
        traduccion: { subs: [cue(`${text} EN`)], base: [cue(`${text} EN`)] },
    }, pistaActiva: 'original', limitePalabras: 0, estilo: { modo: 'normal', plantilla: '', overrides: null } };
}
function conVideo(text = 'B') {
    const datos = proyecto(text);
    datos.video = { ruta: 'C:\\media\\B.mp4', nombre: 'B.mp4', dur: 20 };
    return { ok: true, nombre: 'B.subito', datos, videoInfo: { url: 'subitor://b/', duracion: 20 } };
}

class Elemento {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase(); this.style = {}; this.options = []; this.value = ''; this.textContent = '';
        this.listeners = new Map(); this.src = ''; this.currentSrc = ''; this.currentTime = 0; this.duration = 20;
        this.paused = true; this.hidden = false;
    }
    addEventListener(tipo, fn) { if (!this.listeners.has(tipo)) this.listeners.set(tipo, new Set()); this.listeners.get(tipo).add(fn); }
    removeEventListener(tipo, fn) { this.listeners.get(tipo)?.delete(fn); }
    async emitir(tipo, datos = {}) { for (const fn of [...(this.listeners.get(tipo) || [])]) await fn({ target: this, ...datos }); }
    getAttribute(nombre) { return this[nombre] || null; }
    removeAttribute(nombre) { this[nombre] = ''; }
    pause() { this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
    load() {}
}

async function renderer() {
    const elementos = new Map(), preparados = [];
    let modoVideo = 'listo', cierres = 0;
    const el = (id) => { if (!elementos.has(id)) elementos.set(id, new Elemento()); return elementos.get(id); };
    const api = {
        getEstado: async () => ({ premium: false, cuota: {}, modelosPermitidos: [], binariosOk: {} }),
        resolverEstilo: async (opciones) => require('../src/main/ass').resolverEstilo(opciones),
        abrirProyecto: async () => ({ ok: true, nombre: 'B.subito', datos: proyecto() }),
    };
    const window = {
        addEventListener() {}, subitor: api,
        AppTimeline: { init() {}, setCallbacks() {}, render() {}, movePlayhead() {}, total: () => 20, finalizarArrastre() { cierres++; } },
        AppPreview: { init() {}, refresh() {}, update() {}, refrescarEstilo() {}, overrides: () => ({ color: '#ffffff', colorContorno: '#000000', fuente: 'Arial', posicion: 'abajo' }) },
    };
    const context = vm.createContext({
        window, console, setTimeout, clearTimeout,
        document: {
            getElementById: el,
            createElement(tag) {
                if (tag !== 'video') return new Elemento(tag);
                if (modoVideo === 'fallar') throw Error('falló preparar video');
                const e = new Elemento(tag);
                e.load = () => {
                    if (!e.src || modoVideo === 'pendiente') return;
                    queueMicrotask(() => { e.currentSrc = e.src; e.emitir(modoVideo === 'no-compatible' ? 'error' : 'loadeddata'); });
                };
                preparados.push(e);
                return e;
            },
        },
    });
    for (const nombre of ['../../shared/timestamps.js', '../../shared/proyectos.js', 'license.js', 'editor.js', 'player.js', 'app.js']) {
        const ruta = path.join(raiz, 'src/renderer/js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        if (nombre === 'editor.js') window.AppEditor.render = () => {};
    }
    await turno();
    const app = window.App, editor = window.AppEditor;
    app.video = { ruta: 'A.mp4', nombre: 'A.mp4', url: 'subitor://a/', dur: 20 };
    app.subs.push(cue('A'), cue('A2', 2)); app.selectedId = 2; app.current = 3;
    editor.reasignarIds(); editor.fijarBase(); editor.update(1, 'text', 'edición pendiente'); editor.undo();
    Object.assign(el('videoPlayer'), { src: app.video.url, currentSrc: app.video.url, currentTime: 3, paused: false });
    for (const [id, valor] of Object.entries({ selModo: 'creepy', selPlantilla: 'vertical', colTexto: '#e53935', colContorno: '#112233', selFuente: 'Arial', selPosicion: 'arriba', selPalabras: '2', selPista: 'original' })) el(id).value = valor;
    return {
        app, editor, api, el, preparados, context, window,
        abrir: () => context.abrirProyecto(), guardar: () => context.guardarProyecto(),
        modo: (valor) => { modoVideo = valor; },
        estado() {
            return copiar({ video: app.video, videoReferencia: app.videoReferencia, pistas: app.pistas, subs: app.subs,
                pistaActiva: app.pistaActiva, selectedId: app.selectedId, current: app.current,
                controles: Object.fromEntries(['selModo','selPlantilla','colTexto','colContorno','selFuente','selPosicion','selPalabras','selPista'].map((id) => [id, el(id).value])),
                media: { src: el('videoPlayer').src, currentTime: el('videoPlayer').currentTime, paused: el('videoPlayer').paused },
                historiales: vm.runInContext('({ original: historialActual(window.App.pistas.original), traduccion: historialActual(window.App.pistas.traduccion) })', context),
            });
        },
        aviso: () => el('mensaje').textContent,
        cierres: () => cierres,
    };
}

function main(datos = proyecto()) {
    const ruta = path.join(raiz, 'src/main/ipc.js'), requerir = createRequire(ruta), handlers = {};
    let texto = JSON.stringify(datos), permiso = true, existe = true, duracion = 20, registros = 0, escrituras = 0;
    const fakeFs = {
        constants: { R_OK: 4 }, readFileSync: () => texto, existsSync: () => existe,
        statSync: () => ({ isFile: () => true }), accessSync() { if (!permiso) throw Object.assign(Error('denegado'), { code: 'EACCES' }); },
        writeFileSync() { escrituras++; },
    };
    const electron = { ipcMain: { handle: (id, fn) => { handlers[id] = fn; } }, BrowserWindow: { fromWebContents: () => null },
        dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['C:\\proyectos\\B.subito'] }) } };
    const context = vm.createContext({ module: { exports: {} }, console, require: (id) => id === 'fs' ? fakeFs : id === 'electron' ? electron : requerir(id) });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), context);
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    context.module.exports.register({ validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios, bins: {}, ffmpeg: { duracion: async () => { if (duracion instanceof Error) throw duracion; return duracion; } }, registrarVideo: () => { registros++; return 'subitor://b/'; } });
    return {
        abrir: () => handlers['subitor:abrir-proyecto'](ipcPrueba.evento()),
        corrupto: () => { texto = '{no JSON'; }, faltar: () => { existe = false; }, denegar: () => { permiso = false; },
        duracion: (v) => { duracion = v; }, registros: () => registros, escrituras: () => escrituras, texto: () => texto,
    };
}

for (const [nombre, cambiar] of [
    ['versión futura', (p) => { p.version = 99; }], ['versión string', (p) => { p.version = '2'; }],
    ['pistas ausentes', (p) => { delete p.pistas; }], ['Original ausente', (p) => { delete p.pistas.original; }],
    ['Traducción ausente en v2', (p) => { delete p.pistas.traduccion; }], ['lista incorrecta', (p) => { p.pistas.original.subs = {}; }],
    ['texto incorrecto', (p) => { p.pistas.original.subs[0].text = {}; }], ['ID incorrecto', (p) => { p.pistas.original.subs[0].id = true; }],
    ['tiempo inválido', (p) => { p.pistas.original.subs[0].end = 0; }], ['base obsoleta', (p) => { p.pistas.original.base[0].text = 'antiguo'; }],
    ['pista activa inexistente', (p) => { p.pistaActiva = '__proto__'; }], ['video string', (p) => { p.video = 'B.mp4'; }],
    ['ruta incorrecta', (p) => { p.video = { ruta: 42, nombre: 'B.mp4' }; }], ['URL remota', (p) => { p.video = { ruta: 'https://example.com/B.mp4' }; }],
    ['duración incorrecta', (p) => { p.video = { ruta: 'B.mp4', nombre: 'B.mp4', dur: -1 }; }],
    ['límite incorrecto', (p) => { p.limitePalabras = '2'; }], ['modo incorrecto', (p) => { p.estilo.modo = {}; }],
    ['overrides incorrectos', (p) => { p.estilo.overrides = []; }], ['color incorrecto', (p) => { p.estilo.overrides = { color: 'rojo' }; }],
]) {
    test(`F12: ${nombre} se rechaza sin modificar documento, controles ni Redo`, async () => {
        const r = await renderer(), p = proyecto(); cambiar(p);
        r.api.abrirProyecto = async () => ({ ok: true, datos: p });
        const antes = r.estado();
        await r.abrir();
        assert.deepEqual(r.estado(), antes);
        assert.equal(r.editor.redo(), true);
    });
}

test('F12: versión 2 válida sin video retira el video anterior y reinicia el documento coherentemente', async () => {
    const r = await renderer();
    await r.abrir();
    assert.equal(r.app.video, null);
    assert.equal(r.el('videoPlayer').src, '');
    assert.equal(r.el('videoPlayer').paused, true);
    assert.equal(r.app.current, 0);
    assert.equal(r.app.subs[0].text, 'B');
    assert.equal(r.app.selectedId, 1);
    assert.strictEqual(r.app.subs, r.app.pistas.original.subs);
    assert.equal(r.editor.undo(), false); assert.equal(r.editor.redo(), false);
    assert.notStrictEqual(r.app.pistas.original.base, r.app.pistas.traduccion.base);
});

test('F12: proyecto legado válido mantiene bases desconocidas y no hereda video ni estilo', async () => {
    const r = await renderer();
    r.api.abrirProyecto = async () => ({ ok: true, datos: { pistas: { original: { subs: [cue('legado')] } } } });
    await r.abrir();
    assert.equal(r.app.subs[0].text, 'legado');
    assert.equal(r.app.pistas.original.base, null); assert.equal(r.app.pistas.traduccion.base, null);
    assert.equal(r.app.video, null); assert.equal(r.el('selModo').value, 'normal');
});

for (const caso of ['faltante', 'inaccesible', 'extensión no compatible', 'sin duración']) {
    test(`F12 main: medio ${caso} permite abrir sin video y no escribe el original`, async () => {
        const p = conVideo().datos;
        if (caso === 'extensión no compatible') p.video.ruta = 'B.exe';
        const m = main(p), original = m.texto();
        if (caso === 'faltante') m.faltar();
        if (caso === 'inaccesible') m.denegar();
        if (caso === 'sin duración') m.duracion(0);
        const res = await m.abrir();
        assert.equal(res.ok, true); assert.equal(res.videoInfo, null); assert.ok(res.avisoVideo);
        assert.equal(m.registros(), 0); assert.equal(m.escrituras(), 0); assert.equal(m.texto(), original);
    });
}

test('F12: video ausente conserva la referencia al guardar, pero nunca el reproductor anterior', async () => {
    const r = await renderer(), datos = conVideo().datos;
    r.api.abrirProyecto = async () => ({ ok: true, datos, videoInfo: null, avisoVideo: 'Video no encontrado' });
    await r.abrir();
    assert.equal(r.app.video, null); assert.equal(r.el('videoPlayer').src, '');
    let guardado;
    r.api.guardarProyecto = async (p) => { guardado = p; return { ok: false }; };
    await r.guardar();
    assert.equal(guardado.video.ruta, datos.video.ruta);
    assert.equal(guardado.pistas.original.subs[0].text, 'B');
});

test('F12: códec no reproducible carga subtítulos sin mezclar el video previo', async () => {
    const r = await renderer(); r.modo('no-compatible'); r.api.abrirProyecto = async () => conVideo();
    await r.abrir();
    assert.equal(r.app.subs[0].text, 'B'); assert.equal(r.app.video, null); assert.equal(r.el('videoPlayer').src, '');
});

test('F12: el video se prepara fuera del reproductor visible antes del reemplazo', async () => {
    const r = await renderer(); r.modo('pendiente'); r.api.abrirProyecto = async () => conVideo();
    const antes = r.estado(), apertura = r.abrir(); await turno();
    assert.deepEqual(r.estado(), antes); assert.equal(r.preparados.length, 1);
    const media = r.preparados[0]; media.currentSrc = media.src; await media.emitir('loadeddata');
    await apertura;
    assert.equal(r.app.video.ruta, conVideo().datos.video.ruta); assert.equal(r.el('videoPlayer').src, 'subitor://b/');
    assert.equal(r.app.current, 0);
});

test('F12: un error preparando el video conserva el documento y el historial anteriores', async () => {
    const r = await renderer(); r.modo('fallar'); r.api.abrirProyecto = async () => conVideo();
    const antes = r.estado(); await r.abrir(); assert.deepEqual(r.estado(), antes); assert.equal(r.editor.redo(), true);
});

for (const fallo of ['reproductor', 'lista', 'timeline', 'preview']) {
    test(`F12: fallo aplicando ${fallo} restaura estado, controles, referencias e historial`, async () => {
        const r = await renderer();
        r.api.abrirProyecto = async () => conVideo();
        const antes = r.estado(), pistas = r.app.pistas, video = r.app.video;
        if (fallo === 'reproductor') {
            let primera = true;
            r.el('videoPlayer').load = () => { if (primera) { primera = false; throw Error('falló load visible'); } };
        } else if (fallo === 'preview') {
            r.window.AppPreview.refresh = () => { if (r.app.subs[0].text === 'B') throw Error('falló preview nuevo'); };
        } else {
            const objeto = fallo === 'lista' ? r.editor : r.window.AppTimeline;
            objeto.render = () => { if (r.app.subs[0].text === 'B') throw Error('falló render nuevo'); };
        }
        await r.abrir();
        assert.deepEqual(r.estado(), antes); assert.strictEqual(r.app.pistas, pistas); assert.strictEqual(r.app.video, video);
        assert.equal(r.editor.redo(), true);
    });
}

test('F12: JSON corrupto se rechaza en main antes de preparar video', async () => {
    const m = main(); m.corrupto(); await assert.rejects(m.abrir()); assert.equal(m.registros(), 0); assert.equal(m.escrituras(), 0);
});

test('F12: error inesperado de FFprobe rechaza la carga y mantiene el documento abierto', async () => {
    const r = await renderer(), m = main(conVideo().datos); m.duracion(Error('falló preparar el medio'));
    r.api.abrirProyecto = m.abrir; const antes = r.estado(); await r.abrir(); assert.deepEqual(r.estado(), antes);
});

for (const caso of ['cancelar', 'error']) {
    test(`F12: ${caso} de apertura conserva documento, reproducción y Redo`, async () => {
        const r = await renderer(), antes = r.estado();
        r.api.abrirProyecto = async () => { if (caso === 'error') throw Error('falló leer'); return { ok: false }; };
        await r.abrir(); assert.deepEqual(r.estado(), antes); assert.equal(r.editor.redo(), true);
    });
}

for (const errorViejo of [false, true]) {
    test(`F12: dos aperturas fuera de orden descartan ${errorViejo ? 'error' : 'resultado'} antiguo`, async () => {
        const r = await renderer(), a = diferida(), b = diferida(); let n = 0;
        r.api.abrirProyecto = () => (++n === 1 ? a.promise : b.promise);
        const primera = r.abrir(), segunda = r.abrir(); b.resolve({ ok: true, nombre: 'nuevo.subito', datos: proyecto('nuevo') });
        await segunda; const antes = r.estado(), aviso = r.aviso();
        if (errorViejo) a.reject(Error('error antiguo')); else a.resolve({ ok: true, datos: proyecto('antiguo') });
        await primera; assert.deepEqual(r.estado(), antes); assert.equal(r.aviso(), aviso);
    });
}

test('F12: una preparación multimedia antigua no sustituye una apertura posterior', async () => {
    const r = await renderer(); r.modo('pendiente'); r.api.abrirProyecto = async () => conVideo();
    const primera = r.abrir(); await turno();
    r.api.abrirProyecto = async () => ({ ok: true, nombre: 'C.subito', datos: proyecto('C') });
    await r.abrir();
    const antes = r.estado();
    for (const e of r.preparados) { e.currentSrc = e.src; await e.emitir('loadeddata'); await e.emitir('error'); }
    await primera; assert.deepEqual(r.estado(), antes); assert.equal(r.app.subs[0].text, 'C');
});

test('F12: eventos tardíos del medio anterior no cambian el playhead de un proyecto sin video', async () => {
    const r = await renderer(); await r.abrir();
    r.el('videoPlayer').currentTime = 17;
    await r.el('videoPlayer').emitir('timeupdate'); await r.el('videoPlayer').emitir('loadedmetadata');
    assert.equal(r.app.current, 0); assert.equal(r.app.video, null);
});

test('F12: reapertura válida conserva recomposición F11 y mantiene pistas independientes', async () => {
    const r = await renderer(); await r.abrir();
    r.editor.update(1, 'text', 'edición manual');
    let guardado;
    r.api.guardarProyecto = async (p) => { guardado = copiar(p); return { ok: false }; };
    await r.guardar(); r.api.abrirProyecto = async () => ({ ok: true, datos: guardado }); await r.abrir();
    assert.equal(r.app.subs[0].text, 'edición manual'); assert.equal(r.app.pistas.original.base, null);
    assert.equal(r.app.pistas.traduccion.base[0].text, 'B EN'); assert.equal(r.editor.undo(), false);
    assert.notStrictEqual(r.app.pistas.original.subs, r.app.pistas.traduccion.subs);
});

test('F12: un fallo de aplicación no cancela una transcripción válida del documento anterior', async () => {
    const r = await renderer(), trabajo = diferida(); let cancelaciones = 0;
    r.api.onTranscribeProgress = () => () => {};
    r.api.transcribir = () => trabajo.promise;
    r.api.cancelarTranscripcion = async () => { cancelaciones++; return { ok: true }; };
    const tarea = r.context.transcribir(false);
    r.editor.render = () => { if (r.app.subs[0].text === 'B') throw Error('no se pudo aplicar'); };
    const antes = r.estado(); await r.abrir();
    assert.deepEqual(r.estado(), antes); assert.equal(cancelaciones, 0);
    assert.equal(r.el('btnTranscribir').textContent, 'Cancelar');
    trabajo.resolve({ subtitulos: [cue('transcripción A autorizada')] });
    await tarea;
    assert.equal(r.app.subs.map((s) => s.text).join(' '), 'transcripción A autorizada');
});

test('F12: rollback conserva también la secuencia interna de IDs', async () => {
    const r = await renderer(), p = proyecto();
    p.pistas.original.subs = Array.from({ length: 8 }, (_, i) => cue('B', i + 1));
    p.pistas.original.base = copiar(p.pistas.original.subs);
    r.api.abrirProyecto = async () => ({ ok: true, datos: p });
    r.editor.render = () => { if (r.app.subs[0].text === 'B') throw Error('falló dibujar'); };
    await r.abrir(); r.editor.add();
    assert.equal(r.app.selectedId, 3);
    assert.equal(new Set(r.app.subs.map((s) => s.id)).size, 3);
});

for (const tipo of ['video', 'srt', 'error-video']) {
    test(`F12: carga ${tipo} anterior no reemplaza un proyecto posterior`, async () => {
        const r = await renderer(), pendiente = diferida();
        r.api.importarVideo = () => pendiente.promise;
        r.api.importarSRT = () => pendiente.promise;
        const anterior = tipo === 'srt' ? r.context.importarSRT() : r.context.importar();
        await r.abrir(); const antes = r.estado(), aviso = r.aviso();
        if (tipo === 'error-video') pendiente.reject(Error('error antiguo de importación'));
        else pendiente.resolve(tipo === 'srt' ? { ok: true, subtitulos: [cue('SRT anterior')] }
            : { ok: true, nombre: 'anterior.mp4', ruta: 'anterior.mp4', url: 'subitor://viejo/', duracion: 10 });
        await anterior; assert.deepEqual(r.estado(), antes); assert.equal(r.aviso(), aviso);
    });
}

test('F12: preparación cancelada antes de cargar no toca el documento ni deja el medio activo', async () => {
    const r = await renderer(); r.modo('pendiente'); const antes = r.estado();
    assert.equal(await r.window.AppPlayer.prepararMedio('subitor://cancelado/', { cancelarAl: (fn) => fn() }), null);
    assert.deepEqual(r.estado(), antes); assert.equal(r.preparados[0].src, '');
});

test('F12: preparación que excede el plazo ofrece una carga sin video', async () => {
    const r = await renderer(); r.modo('pendiente'); const antes = r.estado();
    const medio = await r.window.AppPlayer.prepararMedio('subitor://lento/', { timeoutMs: 5 });
    assert.equal(medio.url, null); assert.ok(medio.aviso); assert.deepEqual(r.estado(), antes);
});

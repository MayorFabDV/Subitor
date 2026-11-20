'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function elemento() {
    const listeners = new Map();
    return {
        value: '', style: {}, options: [],
        load() {},
        addEventListener(tipo, fn) {
            if (!listeners.has(tipo)) listeners.set(tipo, []);
            listeners.get(tipo).push(fn);
        },
        async emitir(tipo, evento = {}) {
            for (const fn of listeners.get(tipo) || []) await fn({ target: this, ...evento });
        },
    };
}

async function cargarRenderer() {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) elementos.set(id, elemento());
        return elementos.get(id);
    };
    const api = {
        async getEstado() {
            return {
                premium: false, cuota: { usadas: 0, limiteDiario: 3 },
                modelosPermitidos: [],
                binariosOk: { whisper: false, ffmpeg: false, ffprobe: false },
            };
        },
        onTranscribeProgress: () => () => {},
    };
    const window = Object.assign(elemento(), {
        subitor: api,
        AppTimeline: { init() {}, setCallbacks() {}, render() {}, total: () => 10 },
        AppPlayer: { init() {} },
    });
    const context = vm.createContext({
        window, document: { getElementById: el }, console,
        setTimeout: () => 0, clearTimeout() {},
    });
    for (const nombre of ['../../shared/timestamps.js', '../../shared/proyectos.js', 'license.js', 'editor.js', 'app.js']) {
        const ruta = path.join(__dirname, '..', 'src', 'renderer', 'js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        if (nombre === 'editor.js') window.AppEditor.render = () => {};
    }
    await new Promise(setImmediate);

    const app = window.App;
    const editor = window.AppEditor;
    const cambiar = async (nombre) => {
        el('selPista').value = nombre;
        await el('selPista').emitir('change');
        assert.strictEqual(app.subs, app.pistas[nombre].subs);
    };
    for (const nombre of ['original', 'traduccion']) {
        app.pistas[nombre].subs.push({ id: 1, start: 0, end: 4, text: nombre });
        await cambiar(nombre);
        editor.fijarBase();
    }
    await cambiar('original');

    return {
        app, editor, api, el, cambiar,
        ejecutar: (nombre, ...args) => context[nombre](...args),
        async tecla(key, shiftKey = false) {
            let prevenido = false;
            await window.emitir('keydown', {
                key, ctrlKey: true, shiftKey,
                preventDefault() { prevenido = true; },
            });
            assert.equal(prevenido, true);
        },
    };
}

function comprobarPista(app, nombre, texto) {
    assert.equal(app.pistas[nombre].subs[0].text, texto);
    assert.strictEqual(app.subs, app.pistas[app.pistaActiva].subs);
}

for (const origen of ['original', 'traduccion']) {
    test(`F02: Undo en la otra pista no recupera snapshots de ${origen}`, async () => {
        const { app, editor, cambiar } = await cargarRenderer();
        const otra = origen === 'original' ? 'traduccion' : 'original';
        await cambiar(origen);
        editor.update(1, 'text', `${origen} editada`);
        await cambiar(otra);

        assert.equal(editor.undo(), false);
        comprobarPista(app, otra, otra);
        comprobarPista(app, origen, `${origen} editada`);
    });
}

test('F02: Ctrl+Z/Ctrl+Y/Ctrl+Shift+Z restauran snapshots y bases de cada pista', async () => {
    const { app, editor, cambiar, tecla } = await cargarRenderer();
    editor.update(1, 'text', 'original editada');
    await cambiar('traduccion');
    editor.update(1, 'text', 'traduccion editada');

    await tecla('z');
    comprobarPista(app, 'traduccion', 'traduccion');
    assert.equal(app.pistas.traduccion.base[0].text, 'traduccion');
    comprobarPista(app, 'original', 'original editada');
    await cambiar('original');
    await tecla('z');
    comprobarPista(app, 'original', 'original');
    assert.equal(app.pistas.original.base[0].text, 'original');
    await tecla('y');
    comprobarPista(app, 'original', 'original editada');
    assert.equal(app.pistas.original.base, null);
    await cambiar('traduccion');
    await tecla('z', true);
    comprobarPista(app, 'traduccion', 'traduccion editada');
    assert.equal(app.pistas.traduccion.base, null);
});

test('F02: una nueva edición invalida solo el Redo de la pista activa', async () => {
    const { app, editor, cambiar } = await cargarRenderer();
    editor.update(1, 'text', 'original editada');
    assert.equal(editor.undo(), true);
    await cambiar('traduccion');
    editor.update(1, 'text', 'traduccion editada');
    assert.equal(editor.undo(), true);
    await cambiar('original');
    editor.update(1, 'text', 'nuevo cambio original');

    assert.equal(editor.redo(), false);
    await cambiar('traduccion');
    assert.equal(editor.redo(), true);
    comprobarPista(app, 'traduccion', 'traduccion editada');
    comprobarPista(app, 'original', 'nuevo cambio original');
});

test('F02: el límite de 50 snapshots se aplica por pista', async () => {
    const { app, editor, cambiar } = await cargarRenderer();
    for (const nombre of ['original', 'traduccion']) {
        await cambiar(nombre);
        for (let i = 1; i <= 55; i++) editor.update(1, 'text', `${nombre} ${i}`);
    }
    for (const nombre of ['original', 'traduccion']) {
        await cambiar(nombre);
        for (let i = 0; i < 50; i++) assert.equal(editor.undo(), true);
        assert.equal(editor.undo(), false);
        comprobarPista(app, nombre, `${nombre} 5`);
    }
});

for (const destino of ['original', 'traduccion']) {
    for (const operacion of ['importarSRT', 'transcribir']) {
        test(`F02: ${operacion} limpia ${destino} sin perder el Redo de la otra pista`, async () => {
            const { app, editor, api, cambiar, ejecutar } = await cargarRenderer();
            const otra = destino === 'original' ? 'traduccion' : 'original';
            for (const nombre of [otra, destino]) {
                await cambiar(nombre);
                editor.update(1, 'text', `${nombre} previa`);
                editor.update(1, 'text', `${nombre} anterior`);
                assert.equal(editor.undo(), true);
            }
            const nuevos = [{ start: 0, end: 4, text: 'contenido nuevo' }];
            if (operacion === 'importarSRT') {
                api.importarSRT = async () => ({ ok: true, nombre: 'nuevo.srt', subtitulos: nuevos });
                await ejecutar('importarSRT');
            } else {
                app.video = { ruta: 'video.mp4', nombre: 'video.mp4', dur: 10 };
                api.transcribir = async () => ({ subtitulos: nuevos });
                // El destino de una transcripción no depende de la pista que esté seleccionada.
                await cambiar(otra);
                await ejecutar('transcribir', destino === 'traduccion');
            }

            assert.equal(app.pistaActiva, destino);
            comprobarPista(app, destino, 'contenido nuevo');
            assert.equal(editor.undo(), false);
            assert.equal(editor.redo(), false);
            editor.update(1, 'text', 'edicion nueva');
            assert.equal(editor.undo(), true);
            comprobarPista(app, destino, 'contenido nuevo');
            assert.equal(editor.undo(), false);
            await cambiar(otra);
            assert.equal(editor.redo(), true);
            comprobarPista(app, otra, `${otra} anterior`);
            assert.equal(editor.undo(), true);
            comprobarPista(app, otra, `${otra} previa`);
            assert.equal(editor.undo(), true);
            comprobarPista(app, otra, otra);
        });
    }
}

for (const operacion of ['importarSRT', 'transcribir']) {
    test(`F02: ${operacion} conserva Undo de la segmentación nueva, sin restaurar la carga anterior`, async () => {
        const { app, editor, api, el, ejecutar } = await cargarRenderer();
        editor.update(1, 'text', 'contenido anterior');
        el('selPalabras').value = '2';
        const nuevos = [{ start: 0, end: 4, text: 'uno dos tres cuatro' }];
        if (operacion === 'importarSRT') {
            api.importarSRT = async () => ({ ok: true, subtitulos: nuevos });
            await ejecutar('importarSRT');
        } else {
            app.video = { ruta: 'video.mp4', nombre: 'video.mp4', dur: 10 };
            api.transcribir = async () => ({ subtitulos: nuevos });
            await ejecutar('transcribir', false);
        }
        assert.equal(app.subs.length, 2);
        assert.equal(editor.undo(), true);
        assert.equal(app.subs.length, 1);
        comprobarPista(app, 'original', 'uno dos tres cuatro');
        assert.equal(editor.undo(), false);
        assert.equal(editor.redo(), true);
        assert.equal(app.subs.length, 2);
    });
}

for (const caso of ['srt-cancelado', 'srt-vacio', 'transcripcion-cancelada', 'transcripcion-fallida']) {
    test(`F02: ${caso} conserva el historial de ambas pistas`, async () => {
        const { app, editor, api, cambiar, ejecutar } = await cargarRenderer();
        for (const nombre of ['original', 'traduccion']) {
            await cambiar(nombre);
            editor.update(1, 'text', `${nombre} previa`);
            editor.update(1, 'text', `${nombre} editada`);
            assert.equal(editor.undo(), true);
        }
        await cambiar('original');
        if (caso.startsWith('srt')) {
            api.importarSRT = async () => caso === 'srt-cancelado'
                ? { ok: false } : { ok: true, subtitulos: [] };
            await ejecutar('importarSRT');
        } else {
            app.video = { ruta: 'video.mp4', nombre: 'video.mp4', dur: 10 };
            api.transcribir = async () => {
                throw new Error(caso === 'transcripcion-cancelada' ? 'Transcripción cancelada.' : 'Error de Whisper');
            };
            await ejecutar('transcribir', false);
        }
        for (const nombre of ['original', 'traduccion']) {
            await cambiar(nombre);
            assert.equal(editor.redo(), true);
            comprobarPista(app, nombre, `${nombre} editada`);
            assert.equal(editor.undo(), true);
            comprobarPista(app, nombre, `${nombre} previa`);
            assert.equal(editor.undo(), true);
            comprobarPista(app, nombre, nombre);
        }
    });
}

for (const operacion of ['abrirProyecto', 'importar']) {
    test(`F02: ${operacion} descarta el historial de ambas pistas del documento anterior`, async () => {
        const { app, editor, api, cambiar, ejecutar } = await cargarRenderer();
        for (const nombre of ['original', 'traduccion']) {
            await cambiar(nombre);
            editor.update(1, 'text', `${nombre} previa`);
            editor.update(1, 'text', `${nombre} anterior`);
            assert.equal(editor.undo(), true);
        }
        if (operacion === 'abrirProyecto') {
            api.abrirProyecto = async () => ({
                ok: true, nombre: 'nuevo.subito', videoInfo: null,
                datos: {
                    pistaActiva: 'original',
                    pistas: {
                        original: { subs: [{ id: 1, start: 0, end: 4, text: 'nuevo original' }] },
                        traduccion: { subs: [{ id: 1, start: 0, end: 4, text: 'nueva traduccion' }] },
                    },
                },
            });
        } else {
            api.importarVideo = async () => ({ ok: true, ruta: 'nuevo.mp4', nombre: 'nuevo.mp4', duracion: 10 });
        }
        await ejecutar(operacion);
        for (const nombre of ['original', 'traduccion']) {
            await cambiar(nombre);
            assert.equal(editor.undo(), false);
            assert.equal(editor.redo(), false);
            if (operacion === 'abrirProyecto') {
                comprobarPista(app, nombre, nombre === 'original' ? 'nuevo original' : 'nueva traduccion');
            } else {
                assert.equal(app.subs.length, 0);
            }
        }
    });
}

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function cargarRenderer() {
    const elementos = new Map();
    const guardados = [];
    const document = {
        getElementById(id) {
            if (!elementos.has(id)) {
                const listeners = new Map();
                elementos.set(id, {
                    value: '',
                    style: {},
                    options: [],
                    addEventListener(tipo, fn) {
                        if (!listeners.has(tipo)) listeners.set(tipo, []);
                        listeners.get(tipo).push(fn);
                    },
                    async emitir(tipo) {
                        for (const fn of listeners.get(tipo) || []) await fn({ target: this });
                    },
                });
            }
            return elementos.get(id);
        },
    };
    const window = {
        addEventListener() {},
        AppTimeline: { init() {}, setCallbacks() {}, render() {}, total: () => 10 },
        AppPlayer: { init() {} },
        subitor: {
            async getEstado() {
                return {
                    premium: false,
                    cuota: { usadas: 0, limiteDiario: 3 },
                    modelosPermitidos: [],
                    binariosOk: { whisper: false, ffmpeg: false, ffprobe: false },
                };
            },
            async guardarProyecto(datos) {
                guardados.push(JSON.parse(JSON.stringify(datos)));
                return { ok: true, nombre: 'regresion.subito' };
            },
        },
    };
    const context = vm.createContext({
        window,
        document,
        console,
        setTimeout: () => 0,
        clearTimeout() {},
    });
    const cargar = (nombre) => {
        const ruta = path.join(__dirname, '..', 'src', 'renderer', 'js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
    };
    cargar('../../shared/timestamps.js');
    cargar('../../shared/proyectos.js');
    cargar('license.js');
    cargar('editor.js');
    // Se ejercita la lógica real; el dibujo de la lista y el timeline queda fuera de F01.
    window.AppEditor.render = () => {};
    cargar('app.js');
    await new Promise(setImmediate);

    return {
        app: window.App,
        editor: window.AppEditor,
        guardados,
        guardar: () => document.getElementById('btnGuardarProyecto').emitir('click'),
        async cambiarPista(nombre) {
            const selector = document.getElementById('selPista');
            selector.value = nombre;
            await selector.emitir('change');
        },
    };
}

test('F01: al arrancar, App.subs referencia la pista Original', async () => {
    const { app } = await cargarRenderer();

    assert.equal(app.video, null);
    assert.equal(app.pistaActiva, 'original');
    assert.strictEqual(app.subs, app.pistas.original.subs);
    assert.notStrictEqual(app.subs, app.pistas.traduccion.subs);
});

test('F01: añadir, editar, eliminar y guardar funciona sin importar medios', async () => {
    const { app, editor, guardar, guardados } = await cargarRenderer();

    editor.add();
    const primero = app.subs[0].id;
    editor.update(primero, 'text', 'Texto creado manualmente');
    editor.update(primero, 'start', 0.2);
    editor.update(primero, 'end', 1.5);
    editor.add();
    const segundo = app.subs[1].id;
    editor.update(segundo, 'text', 'Eliminar este subtítulo');
    editor.remove(segundo);
    await guardar();

    assert.equal(guardados.length, 1);
    assert.deepEqual(guardados[0].pistas.original.subs, [
        { id: primero, start: 0.2, end: 1.5, text: 'Texto creado manualmente' },
    ]);
    assert.deepEqual(guardados[0].pistas.traduccion.subs, []);
    assert.equal(guardados[0].video, null);
    assert.strictEqual(app.subs, app.pistas.original.subs);

    editor.remove(primero);
    await guardar();
    assert.equal(guardados.length, 2);
    assert.deepEqual(guardados[1].pistas.original.subs, []);
    assert.equal(app.subs.length, 0);
    assert.strictEqual(app.subs, app.pistas.original.subs);
});

test('F01: cambiar de pista mantiene referencias y guarda cada pista por separado', async () => {
    const { app, editor, guardar, guardados, cambiarPista } = await cargarRenderer();
    const original = app.pistas.original.subs;
    const traduccion = app.pistas.traduccion.subs;

    editor.add();
    editor.update(app.selectedId, 'text', 'Texto original');
    traduccion.push({ id: 100, start: 0, end: 1, text: 'English text' });
    await cambiarPista('traduccion');
    assert.strictEqual(app.subs, traduccion);
    assert.notStrictEqual(app.subs, original);
    editor.update(100, 'text', 'Edited English text');
    editor.add();
    editor.remove(app.selectedId);
    await guardar();

    assert.equal(guardados.length, 1);
    assert.equal(guardados[0].pistaActiva, 'traduccion');
    assert.equal(guardados[0].pistas.original.subs[0].text, 'Texto original');
    assert.deepEqual(guardados[0].pistas.traduccion.subs, [
        { id: 100, start: 0, end: 1, text: 'Edited English text' },
    ]);

    await cambiarPista('original');
    assert.strictEqual(app.subs, original);
    assert.strictEqual(app.pistas.traduccion.subs, traduccion);
    assert.equal(app.subs[0].text, 'Texto original');
});

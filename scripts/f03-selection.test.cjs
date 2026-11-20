'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function cargarRenderer() {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) {
            const listeners = new Map();
            elementos.set(id, {
                value: '', style: {}, options: [],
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
    };
    const window = {
        addEventListener() {},
        AppTimeline: { init() {}, setCallbacks() {}, render() {}, total: () => 100 },
        AppPlayer: { init() {} },
        subitor: {
            async getEstado() {
                return {
                    premium: false, cuota: { usadas: 0, limiteDiario: 3 },
                    modelosPermitidos: [],
                    binariosOk: { whisper: false, ffmpeg: false, ffprobe: false },
                };
            },
        },
    };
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
    return {
        app, editor,
        agregar(texto) {
            editor.add();
            const s = app.subs[app.subs.length - 1];
            editor.update(s.id, 'text', texto, false);
            return s;
        },
        async cambiar(nombre) {
            el('selPista').value = nombre;
            await el('selPista').emitir('change');
            assert.strictEqual(app.subs, app.pistas[nombre].subs);
        },
    };
}

function seleccion(app, editor, texto) {
    assert.strictEqual(app.subs, app.pistas[app.pistaActiva].subs);
    assert.equal(new Set(app.subs.map((s) => s.id)).size, app.subs.length);
    if (texto === null) {
        assert.equal(app.selectedId, null);
        return;
    }
    const seleccionado = editor.byId(app.selectedId);
    assert.ok(seleccionado, `selectedId=${app.selectedId} debe existir`);
    assert.equal(seleccionado.text, texto);
}

test('F03: Undo remapea un ID que desaparece tras renumerar', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    const a = agregar('A');
    agregar('B');
    const c = agregar('C');
    editor.remove(a.id);
    editor.select(c.id);
    editor.update(c.id, 'text', 'C editada');

    assert.equal(editor.undo(), true);
    seleccion(app, editor, 'C');
    assert.equal(app.subs.findIndex((s) => s.id === app.selectedId), 1);
});

test('F03: Undo no selecciona otro subtítulo que recibió el ID anterior', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    const a = agregar('A');
    const b = agregar('B');
    agregar('C');
    editor.remove(a.id);
    editor.select(b.id);
    editor.update(b.id, 'text', 'B editada');

    for (let i = 0; i < 3; i++) {
        assert.equal(editor.undo(), true);
        seleccion(app, editor, 'B');
        assert.equal(editor.redo(), true);
        seleccion(app, editor, 'B editada');
    }
});

test('F03: añadir con huecos conserva la selección al deshacer y rehacer', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    agregar('A');
    const b = agregar('B');
    agregar('C');
    editor.remove(b.id);
    agregar('D');
    seleccion(app, editor, 'D');

    assert.equal(editor.undo(), true);
    seleccion(app, editor, 'C');
    assert.equal(editor.redo(), true);
    seleccion(app, editor, 'D');
    assert.deepEqual(Array.from(app.subs, (s) => s.text), ['A', 'C', 'D']);
});

test('F03: eliminar el seleccionado conserva la identidad en Undo y Redo', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    agregar('A');
    const b = agregar('B');
    agregar('C');
    editor.select(b.id);
    editor.remove(b.id);
    seleccion(app, editor, 'C');

    assert.equal(editor.undo(), true);
    seleccion(app, editor, 'B');
    assert.equal(editor.redo(), true);
    seleccion(app, editor, 'C');
});

test('F03: Redo de dividir remapea el fragmento cuyo ID no coincide con su posición', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    const a = agregar('uno dos');
    agregar('B');
    agregar('C');
    editor.select(a.id);
    editor.split(0.5);
    seleccion(app, editor, 'dos');
    assert.notEqual(app.selectedId, app.subs.findIndex((s) => s.id === app.selectedId) + 1);

    for (let i = 0; i < 3; i++) {
        assert.equal(editor.undo(), true);
        seleccion(app, editor, 'uno dos');
        assert.equal(editor.redo(), true);
        seleccion(app, editor, 'dos');
        assert.deepEqual(Array.from(app.subs, (s) => s.text), ['uno', 'dos', 'B', 'C']);
    }
});

test('F03: unir con huecos conserva el subtítulo seleccionado al restaurar', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    const a = agregar('A');
    agregar('B');
    const c = agregar('C');
    agregar('D');
    editor.remove(a.id);
    editor.select(c.id);
    editor.mergeNext(c.id);
    seleccion(app, editor, 'C D');

    assert.equal(editor.undo(), true);
    seleccion(app, editor, 'C');
    assert.equal(editor.redo(), true);
    seleccion(app, editor, 'C D');
});

test('F03: restaurar una lista vacía deja selectedId en null', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    agregar('A');
    assert.equal(editor.undo(), true);
    assert.equal(app.subs.length, 0);
    seleccion(app, editor, null);
    assert.equal(editor.redo(), true);
    seleccion(app, editor, 'A');
    editor.remove(app.selectedId);
    seleccion(app, editor, null);
    assert.equal(editor.undo(), true);
    seleccion(app, editor, 'A');
    assert.equal(editor.redo(), true);
    seleccion(app, editor, null);
});

test('F03: un snapshot con selección inexistente usa una selección válida', async () => {
    const { app, editor, agregar } = await cargarRenderer();
    const a = agregar('A');
    app.selectedId = 999;
    editor.update(a.id, 'text', 'A editada');

    assert.equal(editor.undo(), true);
    seleccion(app, editor, 'A');
    assert.equal(editor.redo(), true);
    seleccion(app, editor, 'A editada');
});

for (const operacion of ['añadir', 'dividir']) {
    test(`F03: ${operacion} no duplica IDs tras Undo en una pista más corta`, async () => {
        const { app, editor, agregar, cambiar } = await cargarRenderer();
        agregar('uno dos');
        agregar('B');
        agregar('C');
        await cambiar('traduccion');
        agregar('Translation');
        assert.equal(editor.undo(), true);
        await cambiar('original');

        if (operacion === 'añadir') agregar('D');
        else editor.split(0.5);
        seleccion(app, editor, operacion === 'añadir' ? 'D' : 'dos');
        assert.equal(app.subs.length, 4);
        assert.equal(editor.undo(), true);
        seleccion(app, editor, 'uno dos');
        assert.equal(editor.redo(), true);
        seleccion(app, editor, operacion === 'añadir' ? 'D' : 'dos');
    });
}

test('F03: ambas pistas restauran su selección con IDs no consecutivos', async () => {
    const { app, editor, agregar, cambiar } = await cargarRenderer();
    for (const nombre of ['original', 'traduccion']) {
        await cambiar(nombre);
        const a = agregar(`${nombre} A`);
        const b = agregar(`${nombre} B`);
        agregar(`${nombre} C`);
        editor.remove(a.id);
        editor.select(b.id);
        editor.update(b.id, 'text', `${nombre} B editada`);
    }
    for (const nombre of ['original', 'traduccion']) {
        await cambiar(nombre);
        assert.equal(editor.undo(), true);
        seleccion(app, editor, `${nombre} B`);
        assert.equal(editor.redo(), true);
        seleccion(app, editor, `${nombre} B editada`);
    }
});

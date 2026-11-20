'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const tiempos = require('../src/shared/timestamps');

const textoBase = 'uno dos tres cuatro';
const segmento = () => ({ id: 1, start: 0.123456789, end: 4.987654321, text: textoBase });
const copiar = (valor) => JSON.parse(JSON.stringify(valor));
const contenido = (subs) => Array.from(subs, (s) => ({ start: s.start, end: s.end, text: s.text }));

async function cargarRenderer() {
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
                async emitir(tipo) {
                    for (const fn of listeners.get(tipo) || []) await fn({ target: this });
                },
            });
        }
        return elementos.get(id);
    };
    const guardados = [];
    const api = {
        async getEstado() {
            return { premium: false, cuota: {}, modelosPermitidos: [], binariosOk: {} };
        },
        async guardarProyecto(datos) {
            guardados.push(copiar(datos));
            return { ok: true, nombre: 'regresion.subito' };
        },
    };
    const window = {
        addEventListener() {}, subitor: api,
        AppTimeline: { init() {}, setCallbacks() {}, render() {}, total: () => 20 },
        AppPlayer: { init() {} },
    };
    const context = vm.createContext({
        window, document: { getElementById: el }, console,
        setTimeout: () => 0, clearTimeout() {},
    });
    for (const nombre of ['../../shared/timestamps.js', '../../shared/proyectos.js', 'license.js', 'editor.js', 'app.js']) {
        const ruta = path.join(__dirname, '..', 'src/renderer/js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        if (nombre === 'editor.js') window.AppEditor.render = () => {};
    }
    await new Promise(setImmediate);
    const app = window.App;
    const editor = window.AppEditor;
    app.subs.push(segmento());
    app.selectedId = 1;
    editor.fijarBase();

    return {
        app, editor, el, api, guardados,
        async limite(max) {
            el('selPalabras').value = String(max);
            await el('selPalabras').emitir('change');
        },
        async cambiar(nombre) {
            el('selPista').value = nombre;
            await el('selPista').emitir('change');
        },
        ejecutar: (nombre) => context[nombre](),
    };
}

function comprobarEstado(app, editor) {
    assert.strictEqual(app.subs, app.pistas[app.pistaActiva].subs);
    assert.equal(new Set(app.subs.map((s) => s.id)).size, app.subs.length);
    assert.doesNotThrow(() => tiempos.validarSubtitulos(app.subs));
    if (app.subs.length) assert.ok(editor.byId(app.selectedId));
    else assert.equal(app.selectedId, null);
}

test('F06: reducir a una palabra y aumentar a diez recupera la base completa', async () => {
    const { app, editor, limite } = await cargarRenderer();
    const base = app.pistas.original.base;
    const antes = copiar(base);
    await limite(1);
    assert.equal(app.subs.length, 4);
    await limite(10);
    assert.deepEqual(contenido(app.subs), contenido(antes));
    assert.strictEqual(app.pistas.original.base, base);
    assert.deepEqual(copiar(base), antes);
    comprobarEstado(app, editor);
});

test('F06: ciclos de reducción y aumento reconstruyen desde la misma fuente', async () => {
    const { app, editor } = await cargarRenderer();
    app.subs[0].text = 'uno dos tres cuatro cinco seis';
    editor.fijarBase();
    const base = copiar(app.pistas.original.base);
    for (const [max, cantidad] of [[1, 6], [2, 3], [3, 2], [6, 1], [2, 3], [10, 1], [1, 6], [0, 1]]) {
        assert.equal(editor.limitarPalabras(max), true);
        assert.equal(app.subs.length, cantidad);
        assert.equal(app.subs.map((s) => s.text).join(' '), base[0].text);
        assert.equal(app.subs[0].start, base[0].start);
        assert.equal(app.subs[app.subs.length - 1].end, base[0].end);
        comprobarEstado(app, editor);
    }
});

for (const segundoInicio of [2, 8]) {
    test(`F06: recomponer respeta los bloques base y ${segundoInicio === 2 ? 'solapamientos' : 'huecos'} legítimos`, async () => {
        const { app, editor } = await cargarRenderer();
        app.subs.push({ id: 2, start: segundoInicio, end: segundoInicio + 2, text: 'cinco seis' });
        editor.fijarBase();
        const base = copiar(app.pistas.original.base);
        assert.equal(editor.limitarPalabras(1), true);
        assert.equal(app.subs.length, 6);
        assert.equal(editor.limitarPalabras(10), true);
        assert.deepEqual(contenido(app.subs), contenido(base));
        comprobarEstado(app, editor);
    });
}

for (const max of [1, 0]) {
    test(`F06: repetir el límite ${max} no cambia referencias, IDs, selección ni historial`, async () => {
        const { app, editor } = await cargarRenderer();
        if (max === 1) editor.limitarPalabras(1);
        editor.select(app.subs[app.subs.length - 1].id);
        const referencia = app.subs;
        const antes = copiar(app.pistas);
        const selectedId = app.selectedId;
        assert.equal(editor.limitarPalabras(max), false);
        assert.strictEqual(app.subs, referencia);
        assert.deepEqual(copiar(app.pistas), antes);
        assert.equal(app.selectedId, selectedId);
        if (max === 1) assert.equal(editor.undo(), true);
        assert.equal(editor.undo(), false);
    });
}

test('F06: una recomposición idéntica tras Undo conserva el Redo pendiente', async () => {
    const { app, editor } = await cargarRenderer();
    editor.limitarPalabras(1);
    editor.limitarPalabras(0);
    assert.equal(editor.undo(), true);
    assert.equal(app.subs.length, 4);
    editor.select(app.subs[2].id);
    const selectedId = app.selectedId;
    assert.equal(editor.limitarPalabras(1), false);
    assert.equal(app.selectedId, selectedId);
    assert.equal(editor.redo(), true);
    assert.equal(app.subs.length, 1);
    comprobarEstado(app, editor);
});

test('F06: Undo/Redo restaura la segmentación, la base y la selección previa', async () => {
    const { app, editor } = await cargarRenderer();
    editor.limitarPalabras(1);
    editor.select(app.subs[2].id);
    const fragmentos = contenido(app.subs);
    const base = copiar(app.pistas.original.base);
    assert.equal(editor.limitarPalabras(10), true);
    for (let i = 0; i < 3; i++) {
        assert.equal(editor.undo(), true);
        assert.deepEqual(contenido(app.subs), fragmentos);
        assert.equal(editor.byId(app.selectedId).text, 'tres');
        assert.deepEqual(copiar(app.pistas.original.base), base);
        assert.equal(editor.redo(), true);
        assert.deepEqual(contenido(app.subs), contenido(base));
        comprobarEstado(app, editor);
    }
});

for (const operacion of ['texto', 'inicio', 'fin', 'dividir', 'unir', 'añadir', 'eliminar']) {
    test(`F06: edición manual de ${operacion} impide recomponer desde una base anterior`, async () => {
        const { app, editor } = await cargarRenderer();
        editor.limitarPalabras(1);
        const s = app.subs[1];
        if (operacion === 'texto') editor.update(s.id, 'text', 'edición manual');
        if (operacion === 'inicio') editor.update(s.id, 'start', s.start + 0.00001);
        if (operacion === 'fin') editor.update(s.id, 'end', s.end - 0.00001);
        if (operacion === 'dividir') editor.split(s.start + (s.end - s.start) / 2, s.id);
        if (operacion === 'unir') editor.mergeNext(s.id);
        if (operacion === 'añadir') editor.add();
        if (operacion === 'eliminar') editor.remove(s.id);
        assert.equal(editor.tieneBase(), false);
        const antes = copiar(app.pistas);
        const referencia = app.subs;
        const selectedId = app.selectedId;
        assert.equal(editor.limitarPalabras(10), false);
        assert.equal(editor.limitarPalabras(0), false);
        assert.deepEqual(copiar(app.pistas), antes);
        assert.strictEqual(app.subs, referencia);
        assert.equal(app.selectedId, selectedId);
        comprobarEstado(app, editor);
    });
}

test('F06: reducir después de editar divide lo actual sin recuperar el texto antiguo', async () => {
    const { app, editor } = await cargarRenderer();
    editor.limitarPalabras(1);
    const editado = app.subs[1];
    const { start, end } = editado;
    editor.update(editado.id, 'text', 'cambio manual');
    assert.equal(editor.limitarPalabras(1), true);
    assert.equal(app.subs.map((s) => s.text).join(' '), 'uno cambio manual tres cuatro');
    assert.equal(app.subs[1].start, start);
    assert.equal(app.subs[2].end, end);
    const antes = contenido(app.subs);
    assert.equal(editor.limitarPalabras(10), false);
    assert.deepEqual(contenido(app.subs), antes);
    assert.equal(editor.tieneBase(), false);
});

test('F06: deshacer una edición manual recupera la base y habilita recomposición segura', async () => {
    const { app, editor } = await cargarRenderer();
    editor.limitarPalabras(1);
    editor.update(app.subs[1].id, 'text', 'cambio manual');
    assert.equal(editor.limitarPalabras(10), false);
    assert.equal(editor.undo(), true);
    assert.equal(editor.tieneBase(), true);
    assert.equal(editor.limitarPalabras(10), true);
    assert.equal(app.subs.length, 1);
    assert.equal(app.subs[0].text, textoBase);
});

test('F06: las bases, ediciones y historiales de Original y Traducción permanecen aislados', async () => {
    const { app, editor, cambiar } = await cargarRenderer();
    editor.limitarPalabras(1);
    editor.update(app.subs[1].id, 'text', 'cambio manual');
    const original = copiar(app.pistas.original);
    app.pistas.traduccion.subs.push({ id: 1, start: 1, end: 5, text: 'one two three four' });
    await cambiar('traduccion');
    editor.fijarBase();
    editor.limitarPalabras(2);
    const traduccion = contenido(app.subs);
    assert.equal(editor.limitarPalabras(10), true);
    assert.equal(app.subs[0].text, 'one two three four');
    assert.deepEqual(copiar(app.pistas.original), original);
    await cambiar('original');
    assert.equal(editor.limitarPalabras(10), false);
    assert.equal(editor.undo(), true);
    assert.equal(editor.limitarPalabras(10), true);
    assert.equal(app.subs[0].text, textoBase);
    await cambiar('traduccion');
    assert.equal(editor.undo(), true);
    assert.deepEqual(contenido(app.subs), traduccion);
    assert.equal(app.pistas.original.subs[0].text, textoBase);
    comprobarEstado(app, editor);
});

test('F06: una base temporalmente inválida no reemplaza la lista ni agrega historial', async () => {
    const { app, editor } = await cargarRenderer();
    app.pistas.original.base[0].end = 0;
    const antes = copiar(app.pistas);
    assert.equal(editor.limitarPalabras(1), false);
    assert.deepEqual(copiar(app.pistas), antes);
    assert.equal(editor.undo(), false);
});

test('F06: una partición no representable se rechaza sin desplazar tiempos', async () => {
    const { app, editor } = await cargarRenderer();
    app.subs[0] = { id: 1, start: 1, end: 1 + Number.EPSILON, text: 'uno dos' };
    editor.fijarBase();
    const antes = copiar(app.pistas);
    assert.equal(editor.limitarPalabras(1), false);
    assert.deepEqual(copiar(app.pistas), antes);
    assert.equal(editor.undo(), false);
});

test('F06: guardar y abrir un proyecto recompuesto conserva contenido y tiempos', async () => {
    const { app, editor, limite, api, guardados, ejecutar } = await cargarRenderer();
    await limite(1);
    await limite(10);
    await ejecutar('guardarProyecto');
    assert.deepEqual(contenido(guardados[0].pistas.original.subs), contenido([segmento()]));
    api.abrirProyecto = async () => ({ ok: true, nombre: 'guardado.subito', datos: copiar(guardados[0]) });
    await ejecutar('abrirProyecto');
    assert.equal(editor.undo(), false);
    assert.equal(editor.redo(), false);
    assert.equal(editor.limitarPalabras(1), true);
    assert.equal(editor.limitarPalabras(10), true);
    assert.deepEqual(contenido(app.subs), contenido([segmento()]));
    comprobarEstado(app, editor);
});

test('F06: un proyecto antiguo fragmentado no inventa una base anterior que no se persistió', async () => {
    const { app, editor, limite, api, guardados, ejecutar } = await cargarRenderer();
    await limite(1);
    await ejecutar('guardarProyecto');
    const guardado = copiar(guardados[0]);
    guardado.version = 1;
    delete guardado.pistas.original.base;
    delete guardado.pistas.traduccion.base;
    assert.equal(guardado.pistas.original.base, undefined);
    api.abrirProyecto = async () => ({ ok: true, nombre: 'fragmentado.subito', datos: guardado });
    await ejecutar('abrirProyecto');
    assert.equal(app.pistas.original.base, null);
    const antes = contenido(app.subs);
    assert.equal(editor.limitarPalabras(10), false);
    assert.equal(editor.limitarPalabras(0), false);
    assert.deepEqual(contenido(app.subs), antes);
    comprobarEstado(app, editor);
});

test('F06: las ediciones guardadas sobreviven a cargar, reducir y aumentar el límite', async () => {
    const { app, editor, limite, api, guardados, ejecutar } = await cargarRenderer();
    await limite(1);
    editor.update(app.subs[1].id, 'text', 'cambio manual');
    await ejecutar('guardarProyecto');
    const guardado = copiar(guardados[0]);
    api.abrirProyecto = async () => ({ ok: true, nombre: 'editado.subito', datos: guardado });
    await ejecutar('abrirProyecto');
    const cargados = contenido(app.subs);
    assert.equal(editor.limitarPalabras(1), true);
    assert.equal(app.subs.map((s) => s.text).join(' '), 'uno cambio manual tres cuatro');
    const divididos = contenido(app.subs);
    assert.equal(editor.limitarPalabras(10), false);
    assert.deepEqual(contenido(app.subs), divididos);
    assert.equal(app.pistas.original.base, null);
    assert.equal(editor.undo(), true);
    assert.deepEqual(contenido(app.subs), cargados);
    comprobarEstado(app, editor);
});

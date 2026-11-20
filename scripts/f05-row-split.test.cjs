'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Elemento {
    constructor(tagName = 'div') {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.dataset = {};
        this.style = {};
        this.value = '';
        this.listeners = new Map();
    }

    set innerHTML(valor) { this.children = []; }
    get options() { return this.children.filter((e) => e.tagName === 'OPTION'); }
    appendChild(elemento) {
        elemento.parentElement = this;
        this.children.push(elemento);
        return elemento;
    }
    append(...elementos) { elementos.forEach((e) => this.appendChild(e)); }
    addEventListener(tipo, fn) {
        if (!this.listeners.has(tipo)) this.listeners.set(tipo, []);
        this.listeners.get(tipo).push(fn);
    }
    closest(selector) {
        if (this.tagName.toLowerCase() === selector) return this;
        return this.parentElement ? this.parentElement.closest(selector) : null;
    }
    async emitir(tipo, datos = {}) {
        let detenido = false;
        const evento = {
            target: this, preventDefault() {},
            stopPropagation() { detenido = true; }, ...datos,
        };
        for (const fn of this.listeners.get(tipo) || []) await fn(evento);
        if (!detenido && this.parentElement) await this.parentElement.emitir(tipo, evento);
    }
}

async function cargarRenderer() {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) elementos.set(id, new Elemento());
        return elementos.get(id);
    };
    const window = Object.assign(new Elemento('window'), {
        AppTimeline: { init() {}, setCallbacks() {}, render() {} },
        AppPlayer: { init() {} },
        subitor: {
            async getEstado() {
                return { premium: false, cuota: {}, modelosPermitidos: [], binariosOk: {} };
            },
        },
    });
    const context = vm.createContext({
        window, document: { getElementById: el, createElement: (tag) => new Elemento(tag) },
        console, setTimeout: () => 0, clearTimeout() {},
    });
    for (const nombre of ['../../shared/timestamps.js', '../../shared/proyectos.js', 'license.js', 'editor.js', 'app.js']) {
        const ruta = path.join(__dirname, '..', 'src/renderer/js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
    }
    await new Promise(setImmediate);
    const app = window.App;
    const editor = window.AppEditor;
    app.subs.push(
        { id: 11, start: 0, end: 100, text: 'no tocar seleccionado' },
        { id: 42, start: 10, end: 18, text: 'uno dos tres cuatro' }
    );
    app.current = 3;
    app.selectedId = 11;
    editor.fijarBase();
    editor.render();

    return {
        app, editor, el, context,
        async dividirFila(id) {
            const fila = el('listaSubs').children.find((e) => Number(e.dataset.id) === id);
            assert.ok(fila, `Debe existir la fila ${id}`);
            const boton = fila.children.find((e) => e.tagName === 'BUTTON' && e.textContent === 'Dividir');
            await boton.emitir('click');
        },
        async cambiar(nombre) {
            el('selPista').value = nombre;
            await el('selPista').emitir('change');
            assert.strictEqual(app.subs, app.pistas[nombre].subs);
        },
        async tecla(key) {
            let prevenido = false;
            await window.emitir('keydown', {
                key, ctrlKey: true,
                preventDefault() { prevenido = true; },
            });
            assert.equal(prevenido, true);
        },
    };
}

function comprobarDivision(app, editor, tiempo) {
    assert.strictEqual(app.subs, app.pistas[app.pistaActiva].subs);
    assert.equal(app.subs.length, 3);
    assert.equal(app.subs[0].text, 'no tocar seleccionado');
    assert.equal(app.subs[0].start, 0);
    assert.equal(app.subs[0].end, 100);
    assert.equal(app.subs[1].text, 'uno dos');
    assert.equal(app.subs[1].end, tiempo);
    assert.equal(app.subs[2].text, 'tres cuatro');
    assert.equal(app.subs[2].start, tiempo);
    assert.equal(app.subs[2].end, 18);
    assert.strictEqual(editor.byId(app.selectedId), app.subs[2]);
    assert.equal(new Set(app.subs.map((s) => s.id)).size, 3);
    assert.ok(app.subs.every((s) => s.end > s.start));
}

test('F05: Dividir en una fila no seleccionada afecta solo a esa fila y usa su mitad temporal', async () => {
    const { app, editor, dividirFila } = await cargarRenderer();
    const anterior = app.subs[0];
    await dividirFila(42);
    comprobarDivision(app, editor, 14);
    assert.strictEqual(app.subs[0], anterior);
    assert.equal(app.current, 3);
    assert.equal(app.pistas.original.base, null);
});

test('F05: Dividir en la fila seleccionada tampoco interpreta su ID como segundos', async () => {
    const { app, editor, dividirFila } = await cargarRenderer();
    editor.select(42);
    app.current = 17;
    await dividirFila(42);
    comprobarDivision(app, editor, 14);
});

test('F05: la división de fila conserva selección, base e IDs en ciclos Undo/Redo', async () => {
    const { app, editor, dividirFila } = await cargarRenderer();
    await dividirFila(42);
    for (let i = 0; i < 3; i++) {
        assert.equal(editor.undo(), true);
        assert.equal(app.subs.length, 2);
        assert.equal(app.subs[1].text, 'uno dos tres cuatro');
        assert.equal(app.subs[1].end, 18);
        assert.equal(editor.byId(app.selectedId).text, 'no tocar seleccionado');
        assert.equal(app.pistas.original.base[1].text, 'uno dos tres cuatro');
        assert.equal(editor.redo(), true);
        comprobarDivision(app, editor, 14);
    }
    assert.equal(editor.undo(), true);
    assert.equal(editor.undo(), false);
});

for (const key of ['d', 'k']) {
    test(`F05: Ctrl+${key.toUpperCase()} sigue dividiendo el seleccionado en el playhead`, async () => {
        const { app, editor, tecla } = await cargarRenderer();
        editor.select(42);
        app.current = 12.3456789;
        await tecla(key);
        comprobarDivision(app, editor, app.current);
    });
}

test('F05: el botón general Dividir sigue usando selección y playhead', async () => {
    const { app, editor, el } = await cargarRenderer();
    editor.select(42);
    app.current = 15.25;
    await el('btnSplit').emitir('click');
    comprobarDivision(app, editor, 15.25);
});

test('F05: split permite indicar un destino distinto del seleccionado', async () => {
    const { app, editor } = await cargarRenderer();
    editor.split(12.25, 42);
    comprobarDivision(app, editor, 12.25);
});

test('F05: un destino inexistente no divide el subtítulo seleccionado', async () => {
    const { app, editor } = await cargarRenderer();
    const antes = JSON.stringify(app.pistas);
    editor.split(4, 999);
    assert.equal(JSON.stringify(app.pistas), antes);
    assert.equal(app.selectedId, 11);
    assert.equal(editor.undo(), false);
});

test('F05: un tiempo inválido para la fila destino no consume Redo ni altera la selección', async () => {
    const { app, editor } = await cargarRenderer();
    editor.update(11, 'text', 'edición anterior');
    assert.equal(editor.undo(), true);
    const destino = app.subs[1].id;
    const antes = JSON.stringify(app.pistas);
    const selectedId = app.selectedId;
    for (const tiempo of [NaN, Infinity, -1, 10, 18]) {
        editor.split(tiempo, destino);
        assert.equal(JSON.stringify(app.pistas), antes);
        assert.equal(app.selectedId, selectedId);
    }
    assert.equal(editor.redo(), true);
    assert.equal(app.subs[0].text, 'edición anterior');
});

test('F05: el botón de fila admite intervalos cortos y no redondea la mitad', async () => {
    const { app, editor, dividirFila } = await cargarRenderer();
    app.subs[1].start = 1;
    app.subs[1].end = 1.0000000001;
    const mitad = 1 + (app.subs[1].end - 1) / 2;
    await dividirFila(42);
    assert.equal(app.subs.length, 3);
    assert.equal(app.subs[1].end, mitad);
    assert.equal(app.subs[2].start, mitad);
    assert.ok(app.subs[1].start < mitad && mitad < app.subs[2].end);
    assert.strictEqual(editor.byId(app.selectedId), app.subs[2]);
});

test('F05: si no existe mitad representable se conserva la fila y el historial', async () => {
    const { app, editor, dividirFila, context } = await cargarRenderer();
    app.subs[1].start = 1;
    app.subs[1].end = 1 + Number.EPSILON;
    const antes = JSON.stringify(app.pistas);
    const historial = vm.runInContext('historialActual()', context);
    await dividirFila(42);
    assert.equal(JSON.stringify(app.pistas), antes);
    assert.equal(app.selectedId, 11);
    assert.equal(historial.undo.length, 0);
    assert.equal(historial.redo.length, 0);
    assert.equal(editor.undo(), false);
});

test('F05: la división de una fila en Traducción mantiene independiente el historial de Original', async () => {
    const { app, editor, dividirFila, cambiar } = await cargarRenderer();
    editor.update(11, 'text', 'edición original');
    assert.equal(editor.undo(), true);
    const original = JSON.stringify(app.pistas.original);
    app.pistas.traduccion.subs.push(
        { id: 11, start: 0, end: 100, text: 'no tocar seleccionado' },
        { id: 42, start: 10, end: 18, text: 'uno dos tres cuatro' }
    );
    await cambiar('traduccion');
    editor.fijarBase();
    await dividirFila(42);
    comprobarDivision(app, editor, 14);
    assert.equal(JSON.stringify(app.pistas.original), original);
    assert.equal(editor.undo(), true);
    assert.equal(app.subs.length, 2);
    assert.equal(editor.redo(), true);
    comprobarDivision(app, editor, 14);
    await cambiar('original');
    assert.equal(editor.redo(), true);
    assert.equal(app.subs[0].text, 'edición original');
});

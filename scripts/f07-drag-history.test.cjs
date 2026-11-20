'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Elemento {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.dataset = {};
        this.style = {};
        this.value = '';
        this.className = '';
        this.listeners = new Map();
        this.rect = { left: 0, width: 1000 };
        this.classList = { contains: (clase) => this.className.split(' ').includes(clase) };
    }
    set innerHTML(valor) { this.children = []; }
    get options() { return this.children.filter((e) => e.tagName === 'OPTION'); }
    appendChild(e) { e.parentElement = this; this.children.push(e); return e; }
    append(...elementos) { elementos.forEach((e) => this.appendChild(e)); }
    remove() {
        const padre = this.parentElement;
        if (padre) padre.children.splice(padre.children.indexOf(this), 1);
        this.parentElement = null;
    }
    querySelectorAll(selector) {
        return this.children.flatMap((e) => [
            ...(e.classList.contains(selector.slice(1)) ? [e] : []),
            ...e.querySelectorAll(selector),
        ]);
    }
    getBoundingClientRect() { return this.rect; }
    load() {}
    addEventListener(tipo, fn) {
        if (!this.listeners.has(tipo)) this.listeners.set(tipo, new Set());
        this.listeners.get(tipo).add(fn);
    }
    removeEventListener(tipo, fn) { this.listeners.get(tipo)?.delete(fn); }
    async emitir(tipo, datos = {}) {
        let detenido = false;
        const evento = { target: this, preventDefault() {}, stopPropagation() { detenido = true; }, ...datos };
        for (const fn of [...(this.listeners.get(tipo) || [])]) await fn(evento);
        if (!detenido && this.parentElement) await this.parentElement.emitir(tipo, evento);
    }
}

const copiar = (valor) => JSON.parse(JSON.stringify(valor));
const estado = (app) => copiar({ subs: app.subs, base: app.pistas[app.pistaActiva].base, selectedId: app.selectedId });

async function cargarRenderer() {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) elementos.set(id, new Elemento());
        return elementos.get(id);
    };
    const api = {
        async getEstado() { return { premium: false, cuota: {}, modelosPermitidos: [], binariosOk: {} }; },
        onTranscribeProgress: () => () => {},
    };
    const window = Object.assign(new Elemento('window'), { subitor: api, AppPlayer: { init() {} } });
    const document = Object.assign(new Elemento('document'), {
        hidden: false, getElementById: el, createElement: (tag) => new Elemento(tag),
    });
    const context = vm.createContext({ window, document, console, setTimeout: () => 0, clearTimeout() {} });
    for (const nombre of ['../../shared/timestamps.js', '../../shared/proyectos.js', 'license.js', 'export.js', 'editor.js', 'timeline.js', 'app.js']) {
        const ruta = path.join(__dirname, '..', 'src/renderer/js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        if (nombre === 'editor.js') window.AppEditor.render = () => {};
    }
    await new Promise(setImmediate);
    const app = window.App;
    const editor = window.AppEditor;
    const timeline = window.AppTimeline;
    app.video = { ruta: 'video.mp4', nombre: 'video.mp4', dur: 20 };
    app.subs.push(
        { id: 1, start: 2, end: 8, text: 'uno dos tres cuatro' },
        { id: 2, start: 10, end: 12, text: 'segundo bloque' }
    );
    app.selectedId = 2;
    editor.fijarBase();
    timeline.render();
    const listenersIniciales = () => [window, document].map((emisor) =>
        [...emisor.listeners.values()].reduce((total, lista) => total + lista.size, 0));
    const iniciales = listenersIniciales();

    return {
        app, editor, timeline, api, el, window, document, context,
        historial: () => vm.runInContext('historialActual()', context),
        ejecutar: (nombre, ...args) => context[nombre](...args),
        async iniciar(edge = 'end', id = 1) {
            const bloque = timeline.track.querySelectorAll('.timeline-block').find((b) => Number(b.dataset.id) === id);
            assert.ok(bloque);
            const borde = bloque.children.find((e) => e.classList.contains(edge === 'start' ? 'izq' : 'der'));
            await borde.emitir('mousedown', { button: 0, clientX: editor.byId(id)[edge] * 50 });
        },
        mover: (t, datos = {}) => window.emitir('mousemove', { clientX: t * 50, buttons: 1, ...datos }),
        soltar: () => window.emitir('mouseup'),
        async cambiar(nombre) {
            el('selPista').value = nombre;
            await el('selPista').emitir('change');
        },
        cerrado() {
            assert.equal(timeline.drag, null);
            assert.deepEqual(listenersIniciales(), iniciales);
        },
    };
}

for (const edge of ['start', 'end']) {
    test(`F07: 120 movimientos de ${edge} son un Undo y mantienen el repintado`, async () => {
        const r = await cargarRenderer();
        const antes = estado(r.app);
        await r.iniciar(edge);
        for (let i = 1; i <= 120; i++) {
            const t = edge === 'start' ? 2 + i / 120 : 8 + i / 60;
            await r.mover(t);
            assert.ok(Math.abs(r.app.subs[0][edge] - t) < 1e-12);
            const bloque = r.timeline.track.querySelectorAll('.timeline-block')[0];
            const valor = edge === 'start' ? bloque.style.left : bloque.style.width;
            assert.ok(Math.abs(parseFloat(valor) - (edge === 'start' ? t / 20 : (t - 2) / 20) * 100) < 1e-10);
        }
        await r.soltar();
        r.cerrado();
        const final = estado(r.app);
        assert.equal(r.historial().undo.length, 1);
        assert.equal(r.editor.undo(), true);
        assert.deepEqual(estado(r.app), antes);
        assert.equal(r.editor.undo(), false);
        assert.equal(r.editor.redo(), true);
        assert.deepEqual(estado(r.app), final);
    });
}

for (const movimientos of [[], [8, 8, 8], [9, 10, 8]]) {
    test(`F07: gesto sin cambio neto (${movimientos.join(',')}) conserva base, selección y Redo`, async () => {
        const r = await cargarRenderer();
        r.editor.update(2, 'text', 'edición pendiente');
        r.editor.undo();
        const antes = estado(r.app);
        const base = r.app.pistas.original.base;
        await r.iniciar();
        for (const t of movimientos) await r.mover(t);
        await r.soltar();
        r.cerrado();
        assert.deepEqual(estado(r.app), antes);
        assert.strictEqual(r.app.pistas.original.base, base);
        assert.equal(r.historial().undo.length, 0);
        assert.equal(r.editor.redo(), true);
        assert.equal(r.app.subs[1].text, 'edición pendiente');
    });
}

test('F07: movimientos inválidos no crean historial ni alteran la base', async () => {
    const r = await cargarRenderer();
    const antes = estado(r.app);
    await r.iniciar();
    for (const t of [1, 2, NaN, -1]) await r.mover(t);
    await r.soltar();
    r.cerrado();
    assert.deepEqual(estado(r.app), antes);
    assert.equal(r.editor.undo(), false);
});

test('F07: movimientos válidos e inválidos confirman únicamente el último valor válido', async () => {
    const r = await cargarRenderer();
    const antes = estado(r.app);
    await r.iniciar();
    for (const t of [9, 1, 10, NaN]) await r.mover(t);
    await r.soltar();
    assert.equal(r.app.subs[0].end, 10);
    assert.equal(r.historial().undo.length, 1);
    r.editor.undo();
    assert.deepEqual(estado(r.app), antes);
});

test('F07: Escape cancela y conserva el Redo anterior', async () => {
    const r = await cargarRenderer();
    r.editor.update(2, 'text', 'edición pendiente');
    r.editor.undo();
    const antes = estado(r.app);
    const base = r.app.pistas.original.base;
    await r.iniciar();
    await r.mover(9);
    await r.window.emitir('keydown', { key: 'Escape' });
    r.cerrado();
    assert.deepEqual(estado(r.app), antes);
    assert.strictEqual(r.app.pistas.original.base, base);
    await r.mover(11);
    await r.soltar();
    assert.deepEqual(estado(r.app), antes);
    assert.equal(r.editor.redo(), true);
});

for (const interrupcion of ['blur', 'ocultar', 'pagehide', 'beforeunload', 'boton-perdido', 'contextmenu', 'Tab']) {
    test(`F07: ${interrupcion} cierra el arrastre con una acción confirmada`, async () => {
        const r = await cargarRenderer();
        const antes = estado(r.app);
        await r.iniciar();
        await r.mover(9);
        if (interrupcion === 'ocultar') {
            r.document.hidden = true;
            await r.document.emitir('visibilitychange');
        } else if (interrupcion === 'boton-perdido') await r.mover(11, { buttons: 0 });
        else if (interrupcion === 'Tab') await r.window.emitir('keydown', { key: 'Tab' });
        else await r.window.emitir(interrupcion);
        r.cerrado();
        assert.equal(r.app.subs[0].end, 9);
        assert.equal(r.historial().undo.length, 1);
        r.editor.undo();
        assert.deepEqual(estado(r.app), antes);
    });
}

test('F07: mouseup global fuera del bloque cierra y elimina los listeners', async () => {
    const r = await cargarRenderer();
    await r.iniciar();
    await r.mover(9);
    await r.soltar();
    r.cerrado();
    await r.mover(11);
    assert.equal(r.app.subs[0].end, 9);
    assert.equal(r.historial().undo.length, 1);
});

test('F07: comenzar otro gesto finaliza el anterior sin duplicar listeners', async () => {
    const r = await cargarRenderer();
    await r.iniciar();
    await r.mover(9);
    await r.iniciar('start');
    await r.mover(3);
    await r.soltar();
    r.cerrado();
    assert.equal(r.historial().undo.length, 2);
    r.editor.undo();
    assert.equal(r.app.subs[0].start, 2);
    assert.equal(r.app.subs[0].end, 9);
    r.editor.undo();
    assert.equal(r.app.subs[0].end, 8);
});

test('F07: cambiar de pista confirma solo el gesto de la pista de origen', async () => {
    const r = await cargarRenderer();
    r.app.pistas.traduccion.subs.push({ id: 1, start: 1, end: 5, text: 'translation' });
    await r.iniciar();
    await r.mover(9);
    await r.cambiar('traduccion');
    r.cerrado();
    await r.mover(4);
    assert.equal(r.app.subs[0].end, 5);
    assert.equal(r.editor.undo(), false);
    await r.cambiar('original');
    assert.equal(r.editor.undo(), true);
    assert.equal(r.app.subs[0].end, 8);
});

test('F07: un cambio de contexto imprevisto descarta eventos tardíos sin escribir en la otra pista', async () => {
    const r = await cargarRenderer();
    r.app.pistas.traduccion.subs.push({ id: 1, start: 1, end: 5, text: 'translation' });
    await r.iniciar();
    await r.mover(9);
    r.app.pistaActiva = 'traduccion';
    r.app.subs = r.app.pistas.traduccion.subs;
    await r.mover(4);
    r.cerrado();
    assert.equal(r.app.subs[0].end, 5);
    assert.equal(r.editor.undo(), false);
    await r.cambiar('original');
    assert.equal(r.editor.undo(), true);
    assert.equal(r.app.subs[0].end, 8);
});

for (const operacion of ['abrirProyecto', 'importarSRT', 'importar', 'transcribir']) {
    test(`F07: ${operacion} cierra el gesto antes de reemplazar contenido`, async () => {
        const r = await cargarRenderer();
        const nuevos = [{ id: 1, start: 1, end: 4, text: 'contenido nuevo' }];
        r.api.abrirProyecto = async () => ({ ok: true, nombre: 'nuevo.subito', datos: {
            pistas: { original: { subs: copiar(nuevos) }, traduccion: { subs: [] } }, pistaActiva: 'original',
        } });
        r.api.importarSRT = async () => ({ ok: true, nombre: 'nuevo.srt', subtitulos: copiar(nuevos) });
        r.api.importarVideo = async () => ({ ok: true, nombre: 'nuevo.mp4', ruta: 'nuevo.mp4', duracion: 20 });
        r.api.transcribir = async () => ({ subtitulos: copiar(nuevos) });
        await r.iniciar();
        await r.mover(9);
        await r.ejecutar(operacion, false);
        r.cerrado();
        const despues = estado(r.app);
        await r.mover(11);
        await r.soltar();
        assert.deepEqual(estado(r.app), despues);
        assert.equal(r.editor.undo(), false);
        assert.equal(r.editor.redo(), false);
    });
}

test('F07: abrir y cancelar un diálogo confirma el gesto y no deja transacción abierta', async () => {
    const r = await cargarRenderer();
    let resolver;
    r.api.abrirProyecto = () => new Promise((resolve) => { resolver = resolve; });
    await r.iniciar();
    await r.mover(9);
    const abrir = r.ejecutar('abrirProyecto');
    r.cerrado();
    resolver({ ok: false });
    await abrir;
    assert.equal(r.historial().undo.length, 1);
    assert.equal(r.editor.undo(), true);
    assert.equal(r.app.subs[0].end, 8);
});

test('F07: un resultado asíncrono cierra un gesto iniciado mientras se esperaba la carga', async () => {
    const r = await cargarRenderer();
    let resolver;
    r.api.importarSRT = () => new Promise((resolve) => { resolver = resolve; });
    const importar = r.ejecutar('importarSRT');
    await r.iniciar();
    await r.mover(9);
    resolver({ ok: true, subtitulos: [{ start: 0, end: 1, text: 'nuevo' }] });
    await importar;
    r.cerrado();
    await r.mover(11);
    assert.equal(r.app.subs[0].end, 1);
    assert.equal(r.editor.undo(), false);
});

for (const operacion of ['texto', 'dividir', 'unir', 'recomponer', 'añadir', 'eliminar']) {
    test(`F07: ${operacion} conserva su propio Undo después de un arrastre`, async () => {
        const r = await cargarRenderer();
        const antes = estado(r.app);
        await r.iniciar();
        await r.mover(9);
        const finalArrastre = estado(r.app);
        if (operacion === 'texto') {
            const input = r.editor._inputText(r.app.subs[1]);
            await input.emitir('focus');
            input.value = 'texto editado';
            await input.emitir('input');
        }
        if (operacion === 'dividir') r.editor.split(4, 1);
        if (operacion === 'unir') r.editor.mergeNext(1);
        if (operacion === 'recomponer') r.editor.limitarPalabras(2);
        if (operacion === 'añadir') r.editor.add();
        if (operacion === 'eliminar') r.editor.remove(2);
        r.cerrado();
        assert.equal(r.editor.undo(), true);
        assert.deepEqual(estado(r.app), finalArrastre);
        assert.equal(r.editor.undo(), true);
        assert.deepEqual(estado(r.app), antes);
    });
}

test('F07: Ctrl+Z durante el arrastre lo finaliza y deshace como una acción', async () => {
    const r = await cargarRenderer();
    const antes = estado(r.app);
    await r.iniciar();
    await r.mover(9);
    await r.window.emitir('keydown', { key: 'z', ctrlKey: true });
    r.cerrado();
    assert.deepEqual(estado(r.app), antes);
    assert.equal(r.editor.redo(), true);
    assert.equal(r.app.subs[0].end, 9);
});

test('F07: seleccionar otro bloque finaliza el gesto antes de cambiar la selección', async () => {
    const r = await cargarRenderer();
    await r.iniciar();
    await r.mover(9);
    r.editor.select(1);
    r.cerrado();
    assert.equal(r.app.selectedId, 1);
    assert.equal(r.historial().undo.length, 1);
});

test('F07: un arrastre largo no expulsa las ediciones previas del historial', async () => {
    const r = await cargarRenderer();
    for (let i = 1; i <= 10; i++) r.editor.update(2, 'text', `edición ${i}`);
    await r.iniciar();
    for (let i = 1; i <= 200; i++) await r.mover(8 + i / 100);
    await r.soltar();
    assert.equal(r.historial().undo.length, 11);
    r.editor.undo();
    assert.equal(r.app.subs[0].end, 8);
    r.editor.undo();
    assert.equal(r.app.subs[1].text, 'edición 9');
});

for (const operacion of ['guardarProyecto', 'exportarSRT', 'exportarSRTTraduccion', 'exportarASS', 'exportarASSTraduccion']) {
    test(`F07: ${operacion} finaliza el gesto antes de enviar los datos`, async () => {
        const r = await cargarRenderer();
        r.app.pistas.traduccion.subs.push({ id: 1, start: 0, end: 2, text: 'translation' });
        const envios = [];
        r.api.guardarProyecto = async (datos) => { envios.push(datos); return { ok: false }; };
        r.api.guardarTexto = async (datos) => { envios.push(datos); return { ok: false }; };
        r.api.exportarASS = async (datos) => { envios.push(datos); return { ok: false }; };
        await r.iniciar();
        await r.mover(9);
        await r.ejecutar(operacion);
        r.cerrado();
        assert.equal(envios.length, 1);
        assert.equal(r.historial().undo.length, 1);
        r.editor.undo();
        assert.equal(r.app.subs[0].end, 8);
    });
}

for (const tiempo of [8, 9]) {
    test(`F07: Ctrl+Y con tiempo final ${tiempo} respeta la invalidación de Redo`, async () => {
        const r = await cargarRenderer();
        r.editor.update(2, 'text', 'edición pendiente');
        r.editor.undo();
        await r.iniciar();
        await r.mover(tiempo);
        await r.window.emitir('keydown', { key: 'y', ctrlKey: true });
        r.cerrado();
        assert.equal(r.app.subs[0].end, tiempo);
        assert.equal(r.app.subs[1].text, tiempo === 8 ? 'edición pendiente' : 'segundo bloque');
        assert.equal(r.editor.undo(), true);
        assert.equal(r.app.subs[0].end, 8);
        assert.equal(r.editor.undo(), false);
    });
}

test('F07: reemplazar el array fuera del flujo normal descarta el gesto sin contaminar el contenido nuevo', async () => {
    const r = await cargarRenderer();
    await r.iniciar();
    await r.mover(9);
    r.app.pistas.original.subs = [{ id: 1, start: 0, end: 2, text: 'nuevo' }];
    r.app.subs = r.app.pistas.original.subs;
    r.app.selectedId = 1;
    await r.mover(11);
    r.cerrado();
    assert.equal(r.app.subs[0].end, 2);
    assert.equal(r.editor.undo(), false);
});

test('F07: una geometría temporalmente inválida no modifica los tiempos', async () => {
    const r = await cargarRenderer();
    const antes = estado(r.app);
    await r.iniciar();
    r.timeline.track.rect.width = 0;
    await r.mover(9);
    await r.soltar();
    r.cerrado();
    assert.deepEqual(estado(r.app), antes);
    assert.equal(r.editor.undo(), false);
});

test('F07: un error inesperado de movimiento cancela el gesto y elimina los listeners', async () => {
    const r = await cargarRenderer();
    const antes = estado(r.app);
    const errores = [];
    r.context.console = { ...console, error: (...args) => errores.push(args) };
    await r.iniciar();
    await r.mover(9);
    r.timeline.setCallbacks({ onEdit: () => { throw new Error('fallo simulado'); } });
    await r.mover(10);
    r.cerrado();
    assert.deepEqual(estado(r.app), antes);
    assert.equal(errores.length, 1);
    assert.equal(r.editor.undo(), false);
});

for (const movimientos of [[8.1], [9, 8.1]]) {
    test(`F07: volver a la coordenada inicial conserva el timestamp fraccionario exacto (${movimientos.join(',')})`, async () => {
        const r = await cargarRenderer();
        r.app.subs[0].end = 8.1;
        r.editor.fijarBase();
        const antes = estado(r.app);
        const base = r.app.pistas.original.base;
        await r.iniciar();
        for (const t of movimientos) await r.mover(t);
        await r.soltar();
        r.cerrado();
        assert.deepEqual(estado(r.app), antes);
        assert.strictEqual(r.app.pistas.original.base, base);
        assert.equal(r.editor.undo(), false);
    });
}

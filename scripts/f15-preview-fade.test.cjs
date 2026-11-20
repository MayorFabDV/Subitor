'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ass = require('../src/main/ass');
const raiz = path.join(__dirname, '..');
const copiar = (v) => JSON.parse(JSON.stringify(v));
const cue = (id, start, end, text) => ({ id, start, end, text });
const turno = () => new Promise(setImmediate);
function diferida() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

class Reloj {
    constructor() { this.ahora = 0; this.siguiente = 0; this.tareas = new Map(); }
    setTimeout = (fn, ms) => { const id = this.siguiente++; this.tareas.set(id, { fn, vence: this.ahora + ms, activa: true }); return id; };
    clearTimeout = (id) => { const tarea = this.tareas.get(id); if (tarea) tarea.activa = false; };
    avanzar(ms) {
        const hasta = this.ahora + ms;
        while (true) {
            const proxima = [...this.tareas.entries()].filter(([, t]) => t.activa && t.vence <= hasta).sort((a, b) => a[1].vence - b[1].vence)[0];
            if (!proxima) break;
            const [, t] = proxima; this.ahora = t.vence; t.activa = false; t.fn();
        }
        this.ahora = hasta;
    }
    // Simula un callback ya encolado incluso si clearTimeout lo canceló después.
    ejecutarTarde(id) { assert.ok(this.tareas.has(id), 'debe existir el callback que se fuerza'); this.tareas.get(id).fn(); }
    activas() { return [...this.tareas.values()].filter((t) => t.activa).length; }
}

class Elemento {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase(); this.listeners = new Map(); this.childNodes = []; this.options = [];
        this.style = {}; this.value = ''; this.textContent = ''; this.hidden = true; this.dataset = {};
        this.currentTime = 0; this.paused = true; this.src = ''; this.currentSrc = ''; this.scrollTop = 0; this.reflows = 0;
    }
    addEventListener(tipo, fn) { if (!this.listeners.has(tipo)) this.listeners.set(tipo, new Set()); this.listeners.get(tipo).add(fn); }
    removeEventListener(tipo, fn) { this.listeners.get(tipo)?.delete(fn); }
    async emitir(tipo) { for (const fn of [...(this.listeners.get(tipo) || [])]) await fn({ target: this }); }
    cantidadListeners() { return [...this.listeners.values()].reduce((n, lista) => n + lista.size, 0); }
    get offsetWidth() { this.reflows++; return 100; }
    set innerHTML(v) { if (v === '') this.childNodes = []; }
    append(...nodos) { this.childNodes.push(...nodos); }
    appendChild(nodo) { this.append(nodo); if (nodo.tagName === 'OPTION') this.options.push(nodo); }
    replaceChildren(...nodos) { this.childNodes = nodos; this.options = nodos.filter((e) => e.tagName === 'OPTION'); }
    getAttribute(nombre) { return this[nombre] || null; }
    removeAttribute(nombre) { this[nombre] = ''; }
    load() {} pause() { this.paused = true; } play() { this.paused = false; return Promise.resolve(); }
}

async function entorno({ aplicacion = false } = {}) {
    const reloj = new Reloj(), elementos = new Map();
    const el = (id) => { if (!elementos.has(id)) elementos.set(id, new Elemento()); return elementos.get(id); };
    for (const [id, value] of Object.entries({ selModo: 'normal', selPalabras: '0', colTexto: '#ffffff', colContorno: '#000000', selFuente: 'Arial', selPosicion: 'abajo', selPista: 'original' })) el(id).value = value;
    const ventana = new Elemento(), window = Object.assign(ventana, { subitor: {
        getEstilos: async () => ass.estilos(), resolverEstilo: async (opts) => ass.resolverEstilo(opts),
        getEstado: async () => ({ premium: true, cuota: {}, modelosPermitidos: [], binariosOk: {} }),
    }, AppTimeline: { init() {}, setCallbacks(cb) { this.callbacks = cb; }, render() {}, total: () => 10, movePlayhead() {}, finalizarArrastre() {} } });
    const context = vm.createContext({ window, console, setTimeout: reloj.setTimeout, clearTimeout: reloj.clearTimeout,
        document: { getElementById: el, createElement: (tag) => new Elemento(tag) } });
    for (const archivo of ['src/shared/timestamps.js', 'src/shared/proyectos.js', 'src/renderer/js/license.js',
        'src/renderer/js/editor.js', 'src/renderer/js/player.js', 'src/renderer/js/preview.js', ...(aplicacion ? ['src/renderer/js/app.js'] : [])]) {
        vm.runInContext(fs.readFileSync(path.join(raiz, archivo), 'utf8'), context, { filename: archivo });
    }
    const app = window.App, preview = window.AppPreview;
    app.pistas.original.subs.push(cue(1, 0, 1, 'A'), cue(2, 2, 3, 'B'), cue(3, 4, 5, 'C'));
    app.pistas.traduccion.subs.push(cue(1, 0, 5, 'Traducción'));
    app.selectedId = 1; app.current = 0.5;
    if (!aplicacion) await preview.init();
    await turno(); await preview.esperar();
    const ir = (t) => { app.current = t; el('videoPlayer').currentTime = t; preview.update(t); };
    ir(0.5);
    return { app, preview, reloj, el, window, context, ir,
        reemplazar(id) { const nuevo = new Elemento(); elementos.set(id, nuevo); return nuevo; },
        hueco() { ir(1.5); assert.notEqual(preview._timerOcultar, null); return preview._timerOcultar; },
        visible(texto) { assert.equal(el('videoOverlay').hidden, false); assert.equal(el('subTexto').textContent, texto); assert.equal(el('subTexto').style.opacity, '1'); },
        estado: () => copiar({ oculto: el('videoOverlay').hidden, texto: el('subTexto').textContent, estilo: el('subTexto').style, overlay: el('videoOverlay').style }),
    };
}

test('F15: transición directa A → B conserva estilos y no reinicia la aparición', async () => {
    const r = await entorno(), reflows = r.el('subTexto').reflows, estilo = copiar(r.el('subTexto').style);
    r.ir(2.5); r.visible('B'); assert.equal(r.el('subTexto').reflows, reflows);
    assert.deepEqual(copiar(r.el('subTexto').style), estilo);
});

test('F15: fade de A pendiente se cancela al mostrar B mientras el overlay aún es visible', async () => {
    const r = await entorno(); r.hueco(); r.reloj.avanzar(100); r.ir(2.5);
    assert.equal(r.preview._timerOcultar, null); r.reloj.avanzar(1000); r.visible('B');
});

test('F15: callback cancelado de A, forzado tarde, no modifica el DOM ni borra el fade de B', async () => {
    const r = await entorno(), viejo = r.hueco(); r.ir(2.5); const antes = r.estado();
    r.reloj.ejecutarTarde(viejo); assert.deepEqual(r.estado(), antes);
    const nuevo = r.hueco(); r.reloj.ejecutarTarde(viejo);
    assert.equal(r.preview._timerOcultar, nuevo, 'A no puede borrar el identificador del temporizador actual');
});

test('F15: saltos rápidos A → hueco → B → hueco → C descartan todos los callbacks anteriores', async () => {
    const r = await entorno(), a = r.hueco(); r.ir(2.5); const b = r.hueco(); r.ir(4.5);
    r.reloj.ejecutarTarde(a); r.reloj.ejecutarTarde(b); r.reloj.avanzar(1000); r.visible('C');
});

test('F15: vuelve del hueco al mismo subtítulo, aunque tenga idéntico texto e ID', async () => {
    const r = await entorno(), viejo = r.hueco(); r.ir(0.5);
    r.reloj.ejecutarTarde(viejo); r.visible('A');
});

test('F15: un fade legítimo termina a su plazo aunque haya timeupdates repetidos en el hueco', async () => {
    const r = await entorno(), timer = r.hueco();
    assert.equal(r.el('subTexto').style.transitionDuration, '0.3s');
    for (let i = 0; i < 4; i++) { r.reloj.avanzar(50); r.ir(1.5); }
    assert.equal(r.preview._timerOcultar, timer, 'no rearmar el fade con cada actualización');
    r.reloj.avanzar(99); assert.equal(r.el('videoOverlay').hidden, false);
    r.reloj.avanzar(1); assert.equal(r.el('videoOverlay').hidden, true); assert.equal(r.preview._timerOcultar, null);
});

test('F15: regresar después de completar la salida mantiene el fade de entrada del modo', async () => {
    const r = await entorno(); r.hueco(); r.reloj.avanzar(300); r.ir(2.5); r.visible('B');
    assert.equal(r.el('subTexto').style.transitionDuration, '0.2s');
});

test('F15: interrumpir una salida usa fadeIn sin volver a opacidad cero ni forzar reflow', async () => {
    const r = await entorno(), reflows = r.el('subTexto').reflows; r.hueco(); r.reloj.avanzar(100); r.ir(2.5);
    r.visible('B'); assert.equal(r.el('subTexto').style.transitionDuration, '0.2s');
    assert.equal(r.el('subTexto').reflows, reflows);
});

test('F15: sin fade se oculta inmediatamente y no deja un setTimeout de duración cero', async () => {
    const r = await entorno(); r.preview.estilo = { ...r.preview.estilo, fadeIn: 0, fadeOut: 0 };
    const activas = r.reloj.activas(); r.ir(1.5);
    assert.equal(r.el('videoOverlay').hidden, true); assert.equal(r.preview._timerOcultar, null);
    assert.equal(r.reloj.activas(), activas); r.ir(2.5); r.visible('B');
    assert.equal(r.el('subTexto').style.transitionDuration, '0s');
});

for (const evento of ['seeking', 'seeked', 'pause', 'play']) {
    test(`F15: evento nativo ${evento} sincroniza el subtítulo vigente y cancela el fade anterior`, async () => {
        const r = await entorno(), viejo = r.hueco();
        r.app.video = { url: 'subitor://vigente/' }; r.el('videoPlayer').src = r.el('videoPlayer').currentSrc = r.app.video.url;
        r.el('videoPlayer').currentTime = 2.5; await r.el('videoPlayer').emitir(evento);
        r.reloj.ejecutarTarde(viejo); r.visible('B');
    });
}

test('F15: AppPlayer.setTime actualiza el preview inmediatamente, incluso sin medio', async () => {
    const r = await entorno({ aplicacion: true }), viejo = r.hueco();
    r.window.AppPlayer.setTime(2.5); r.visible('B'); assert.equal(r.app.current, 2.5);
    r.reloj.ejecutarTarde(viejo); r.visible('B');
});

for (const destino of ['traduccion', 'original']) {
    test(`F15: cambio de pista a ${destino} invalida la ocultación anterior con los eventos reales de app`, async () => {
        const r = await entorno({ aplicacion: true });
        if (destino === 'original') { r.el('selPista').value = 'traduccion'; await r.el('selPista').emitir('change'); r.ir(5.5); }
        const viejo = destino === 'original' ? r.preview._timerOcultar : r.hueco();
        r.app.current = 0.5; r.el('selPista').value = destino; await r.el('selPista').emitir('change');
        const antes = r.estado(); r.reloj.ejecutarTarde(viejo); assert.deepEqual(r.estado(), antes);
        r.visible(destino === 'original' ? 'A' : 'Traducción');
    });
}

for (const cambio of ['proyecto', 'video', 'pista con texto idéntico']) {
    test(`F15: ${cambio} sustituido no recibe efectos del documento previo`, async () => {
        const r = await entorno({ aplicacion: true }), viejo = r.hueco();
        if (cambio === 'proyecto') {
            r.window.subitor.abrirProyecto = async () => ({ ok: true, datos: { version: 2, pistas: { original: { subs: [cue(1, 0, 5, 'Proyecto B')] }, traduccion: { subs: [] } } } });
            await r.context.abrirProyecto(); r.visible('Proyecto B');
        } else if (cambio === 'video') {
            r.window.subitor.importarVideo = async () => ({ ok: true, url: 'subitor://b/', ruta: 'B.mp4', nombre: 'B.mp4', duracion: 10 });
            await r.context.importar(); r.app.subs.push(cue(1, 0, 5, 'Video B')); r.ir(0.5); r.visible('Video B');
        } else {
            r.app.pistas.original = { subs: [cue(1, 0, 5, 'A')], base: null }; r.app.subs = r.app.pistas.original.subs;
            r.preview.refresh(); r.visible('A');
        }
        const antes = r.estado(); r.reloj.ejecutarTarde(viejo); assert.deepEqual(r.estado(), antes);
    });
}

test('F15: callback de un contexto sustituido tampoco toca el DOM antes del siguiente refresh', async () => {
    const r = await entorno(), viejo = r.hueco(); r.app.pistas = { original: { subs: [] }, traduccion: { subs: [] } };
    r.app.subs = r.app.pistas.original.subs; const antes = r.estado();
    r.reloj.ejecutarTarde(viejo); assert.deepEqual(r.estado(), antes);
});

for (const edicion of ['eliminar', 'texto', 'tiempo']) {
    test(`F15: ${edicion} el subtítulo activo no deja una ocultación que alcance al siguiente`, async () => {
        const r = await entorno();
        if (edicion === 'eliminar') r.window.AppEditor.remove(1);
        if (edicion === 'texto') r.window.AppEditor.update(1, 'text', '');
        if (edicion === 'tiempo') r.window.AppEditor.update(1, 'start', 0.75);
        const viejo = r.preview._timerOcultar; assert.notEqual(viejo, null);
        r.ir(2.5); r.reloj.ejecutarTarde(viejo); r.visible('B');
    });
}

test('F15: una edición de texto durante el fade se mantiene tras un callback tardío', async () => {
    const r = await entorno(), viejo = r.hueco(); r.ir(2.5); r.window.AppEditor.update(2, 'text', 'B editado');
    r.reloj.ejecutarTarde(viejo); r.visible('B editado');
});

test('F15: destruir cancela fade y debounce, retira listeners y rechaza callbacks encolados', async () => {
    const r = await entorno(), viejo = r.hueco(); await r.el('colTexto').emitir('input');
    const estilo = r.preview._timerResolver;
    r.preview.destruir(); const antes = r.estado();
    r.reloj.ejecutarTarde(viejo); r.reloj.ejecutarTarde(estilo); r.reloj.avanzar(1000);
    assert.deepEqual(r.estado(), antes); assert.equal(r.reloj.activas(), 0);
    assert.equal(r.window.cantidadListeners(), 0); assert.equal(r.el('videoPlayer').cantidadListeners(), 0);
    assert.equal(r.el('colTexto').cantidadListeners(), 0);
    r.preview.refresh(); r.preview.update(2.5); assert.deepEqual(r.estado(), antes);
});

for (const evento of ['pagehide', 'beforeunload']) {
    test(`F15: ${evento} invalida tareas pendientes al cerrar la vista`, async () => {
        const r = await entorno(), viejo = r.hueco(); await r.window.emitir(evento); const antes = r.estado();
        r.reloj.ejecutarTarde(viejo); assert.deepEqual(r.estado(), antes); assert.equal(r.reloj.activas(), 0);
    });
}

test('F15: reinicializar en nuevos nodos retira listeners y no permite que A oculte el nuevo overlay', async () => {
    const r = await entorno(), viejo = r.hueco(), original = r.el('videoOverlay');
    const nodoViejo = r.el('subTexto'), ocultoAntes = original.hidden;
    const nuevo = r.reemplazar('videoOverlay'); r.reemplazar('subTexto'); r.reemplazar('videoPlayer');
    const listeners = r.window.cantidadListeners();
    await r.preview.init(); r.ir(2.5); const antes = r.estado();
    r.reloj.ejecutarTarde(viejo); assert.deepEqual(r.estado(), antes); r.visible('B');
    assert.equal(r.window.cantidadListeners(), listeners, 'init no debe duplicar listeners');
    assert.equal(r.el('colTexto').listeners.get('input').size, 1);
    assert.strictEqual(r.preview.overlay, nuevo); assert.equal(original.hidden, ocultoAntes);
    assert.notStrictEqual(r.preview.texto, nodoViejo);
});

test('F15: resolver de estilo que termina después de destruir no modifica controles ni DOM', async () => {
    const r = await entorno(), d = diferida(); r.window.subitor.resolverEstilo = () => d.promise;
    const pendiente = r.preview.refrescarEstilo(true); r.preview.destruir(); const antes = r.estado();
    const color = r.el('colTexto').value; d.resolve(ass.resolverEstilo({ modo: 'creepy' })); await pendiente;
    assert.deepEqual(r.estado(), antes); assert.equal(r.el('colTexto').value, color); assert.equal(r.reloj.activas(), 0);
});

test('F15: init antiguo pendiente no vuelve a enlazar listeners después de una reinicialización', async () => {
    const r = await entorno(), d = diferida(); r.window.subitor.getEstilos = () => d.promise;
    const antiguo = r.preview.init(); r.window.subitor.getEstilos = async () => ass.estilos();
    await r.preview.init(); r.ir(2.5); const antes = r.estado(), listeners = r.window.cantidadListeners();
    d.resolve(ass.estilos()); await antiguo; assert.deepEqual(r.estado(), antes);
    assert.equal(r.window.cantidadListeners(), listeners); assert.equal(r.el('colTexto').listeners.get('input').size, 1);
});

test('F15: esperar el debounce no permite que su callback cancelado se reactive después', async () => {
    const r = await entorno(); let peticiones = 0;
    r.window.subitor.resolverEstilo = async (opts) => { peticiones++; return ass.resolverEstilo(opts); };
    await r.el('colTexto').emitir('input'); const viejo = r.preview._timerResolver;
    await r.preview.esperar(); const antes = peticiones;
    r.reloj.ejecutarTarde(viejo); await turno(); assert.equal(peticiones, antes);
});

for (const modo of ['normal', 'creepy', 'tutorial', 'gameplay']) {
    test(`F15: ${modo} conserva colores, posición y duraciones legítimas después de cancelar una salida`, async () => {
        const r = await entorno(); r.el('selModo').value = modo; await r.preview.refrescarEstilo(true);
        const estilo = copiar(r.preview.estilo), css = copiar(r.el('videoOverlay').style), color = r.el('subTexto').style.color;
        const viejo = r.hueco(); assert.equal(r.el('subTexto').style.transitionDuration, `${estilo.fadeOut / 1000}s`);
        r.ir(2.5); r.reloj.ejecutarTarde(viejo); r.visible('B');
        assert.deepEqual(copiar(r.preview.estilo), estilo); assert.deepEqual(copiar(r.el('videoOverlay').style), css);
        assert.equal(r.el('subTexto').style.color, color); assert.equal(r.el('subTexto').style.transitionDuration, `${estilo.fadeIn / 1000}s`);
    });
}

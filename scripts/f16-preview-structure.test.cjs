'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ass = require('../src/main/ass');
const proyectos = require('../src/shared/proyectos');
const raiz = path.join(__dirname, '..');
const copiar = (v) => JSON.parse(JSON.stringify(v));
const cue = (id, text, start = 0, end = 10) => ({ id, text, start, end });
const turno = () => new Promise(setImmediate);
function diferida() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

class Elemento {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase(); this.listeners = new Map(); this.style = {}; this.childNodes = []; this.options = [];
        this.value = ''; this.hidden = true; this.textContent = ''; this.dataset = {}; this.src = ''; this.currentSrc = '';
        this.currentTime = 0; this.paused = true; this.scrollTop = 0; this.offsetLeft = this.offsetTop = 0;
    }
    addEventListener(t, fn) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(fn); }
    removeEventListener(t, fn) { this.listeners.get(t)?.delete(fn); }
    async emitir(t) { for (const fn of [...(this.listeners.get(t) || [])]) await fn({ target: this }); }
    get offsetWidth() { return 100; }
    set innerHTML(v) { if (v === '') this.childNodes = []; }
    append(...nodos) { this.childNodes.push(...nodos); }
    appendChild(nodo) { this.append(nodo); if (nodo.tagName === 'OPTION') this.options.push(nodo); }
    replaceChildren(...nodos) { this.childNodes = nodos; this.options = nodos.filter((e) => e.tagName === 'OPTION'); }
    getAttribute(n) { return this[n] || null; }
    removeAttribute(n) { this[n] = ''; }
    load() {} pause() { this.paused = true; } play() { this.paused = false; return Promise.resolve(); }
}

async function entorno() {
    let siguiente = 1; const timers = new Map(), elementos = new Map(), archivos = new Map();
    const el = (id) => { if (!elementos.has(id)) elementos.set(id, new Elemento()); return elementos.get(id); };
    for (const [id, value] of Object.entries({ selModo: 'normal', selPalabras: '0', selFuente: 'Arial', selPosicion: 'abajo', colTexto: '#ffffff', colContorno: '#000000', selPista: 'original' })) el(id).value = value;
    const window = Object.assign(new Elemento(), { AppTimeline: { init() {}, setCallbacks() {}, render() {}, movePlayhead() {}, total: () => 10, finalizarArrastre() {} },
        subitor: { getEstado: async () => ({ premium: true, cuota: {}, modelosPermitidos: [], binariosOk: {} }),
            getEstilos: async () => ass.estilos(), resolverEstilo: async (opts) => ass.resolverEstilo(opts),
            exportarASS: async (opts) => { archivos.set(opts.nombre, ass.generar(opts.subs, opts)); return { ok: true }; },
            guardarProyecto: async (p) => { archivos.set('proyecto.subito', JSON.stringify(proyectos.prepararProyecto(p))); return { ok: true }; },
            abrirProyecto: async () => ({ ok: true, datos: JSON.parse(archivos.get('proyecto.subito')) }),
        } });
    const context = vm.createContext({ window, console,
        setTimeout: (fn, ms) => { const id = siguiente++; timers.set(id, { fn, ms, activa: true }); return id; },
        clearTimeout: (id) => { if (timers.has(id)) timers.get(id).activa = false; },
        document: { getElementById: el, createElement: (tag) => new Elemento(tag) } });
    for (const archivo of ['src/shared/timestamps.js', 'src/shared/proyectos.js', 'src/renderer/js/license.js', 'src/renderer/js/editor.js',
        'src/renderer/js/export.js', 'src/renderer/js/player.js', 'src/renderer/js/preview.js', 'src/renderer/js/app.js']) {
        vm.runInContext(fs.readFileSync(path.join(raiz, archivo), 'utf8'), context, { filename: archivo });
    }
    await turno(); await window.AppPreview.esperar();
    const app = window.App, preview = window.AppPreview;
    app.pistas.original.subs.push(cue(1, 'Original')); app.pistas.original.base = copiar(app.subs);
    app.pistas.traduccion.subs.push(cue(1, 'Traducción')); app.pistas.traduccion.base = copiar(app.pistas.traduccion.subs);
    app.current = 2; app.selectedId = 1; preview.refresh();
    return { window, app, preview, el, context, archivos, timers,
        ir(t) { app.current = t; preview.update(t); },
        async cambiar(pista) { el('selPista').value = pista; await el('selPista').emitir('change'); },
        async configurar(modo, plantilla, posicion) {
            el('selModo').value = modo; el('selPlantilla').value = plantilla;
            await preview.refrescarEstilo(true); el('selPosicion').value = posicion; await preview.refrescarEstilo(false);
        },
        video(vw, vh, cw, ch) {
            app.video = { url: 'subitor://medio/', nombre: 'medio.mp4', ruta: 'medio.mp4', dur: 10 };
            Object.assign(el('videoPlayer'), { src: app.video.url, currentSrc: app.video.url, videoWidth: vw, videoHeight: vh, clientWidth: cw, clientHeight: ch });
            preview._aplicarEstilo();
        },
    };
}

for (const pista of ['original', 'traduccion']) {
    test(`F16: solapamientos en ${pista} muestran todos los eventos exportados sin mutar sus tiempos`, async () => {
        const r = await entorno(); await r.cambiar(pista);
        r.app.subs.splice(0, r.app.subs.length, cue(1, 'Primero', 0, 4), cue(2, 'Segundo\nOtra línea', 1, 3));
        const antes = copiar(r.app.pistas); r.ir(2);
        assert.ok(r.el('subTexto').textContent.includes('Primero')); assert.ok(r.el('subTexto').textContent.includes('Segundo\nOtra línea'));
        await r.window.AppExport.ass(); assert.equal((r.archivos.get('subtitulos.ass').match(/^Dialogue:/gm) || []).length, 2);
        r.ir(3.5); assert.equal(r.el('subTexto').textContent, 'Primero');
        assert.deepEqual(copiar(r.app.pistas), antes);
    });
}

test('F16: un evento vacío no oculta otro evento visible solapado', async () => {
    const r = await entorno(); r.app.subs.splice(0, 1, cue(1, '   '), cue(2, 'Visible')); r.preview.refresh();
    assert.equal(r.el('subTexto').textContent, 'Visible'); assert.equal(r.el('videoOverlay').hidden, false);
});

test('F16: el preview conserva líneas vacías y espacios del texto original sin ejecutar etiquetas F13', async () => {
    const r = await entorno(), texto = '\n  Línea uno  \n\n' + String.raw`{\i1}\N \h` + '\n';
    r.app.subs[0].text = texto; r.preview.refresh();
    assert.equal(r.el('subTexto').textContent, texto);
    await r.window.AppExport.ass(); const salida = r.archivos.get('subtitulos.ass');
    assert.ok(salida.includes('\\N  Línea uno  \\N\\N｛\\i1｝＼N ＼h\\N'));
    assert.equal(r.app.subs[0].text, texto);
});

for (const [nombre, vw, vh, cw, ch, x, y, ancho, alto] of [
    ['16:9 en contenedor cuadrado', 1920, 1080, 600, 600, 0, 131.25, 600, 337.5],
    ['vertical en contenedor horizontal', 1080, 1920, 960, 540, 328.125, 0, 303.75, 540],
    ['4:3 en contenedor horizontal', 1440, 1080, 960, 540, 120, 0, 720, 540],
    ['16:9 pequeño sin bandas', 1920, 1080, 384, 216, 0, 0, 384, 216],
]) {
    test(`F16: ${nombre} proyecta el overlay sobre el frame visible, no sobre las bandas negras`, async () => {
        const r = await entorno(); r.video(vw, vh, cw, ch); const st = r.el('videoOverlay').style;
        for (const [propiedad, esperado] of [['left', x], ['top', y], ['width', ancho], ['height', alto]]) {
            assert.ok(Math.abs(parseFloat(st[propiedad]) - esperado) < 0.01, `${propiedad}: ${st[propiedad]} frente a ${esperado}`);
        }
        assert.ok(Math.abs(parseFloat(r.el('subTexto').style.fontSize) - 48 * alto / 1080) < 0.01, 'escala de fuente sin un mínimo que agrande el ASS');
        assert.equal(parseFloat(st.paddingLeft), Math.round(10 * ancho / 1920));
        assert.equal(parseFloat(st.paddingBottom), Math.round(40 * alto / 1080) + 56, 'se conserva la compensación de controles solo del preview');
    });
}

for (const modo of ['normal', 'creepy', 'tutorial', 'gameplay']) {
    for (const plantilla of ['', 'vertical']) {
        test(`F16: ${modo}/${plantilla || 'horizontal'} mantiene estilos ASS al proyectar arriba, centro y abajo`, async () => {
            const r = await entorno(); r.video(1080, 1920, 960, 540);
            for (const [posicion, alignment, vertical] of [['arriba', 8, 'flex-start'], ['centro', 5, 'center'], ['abajo', 2, 'flex-end']]) {
                await r.configurar(modo, plantilla, posicion); const estilo = r.preview.estilo, st = r.el('videoOverlay').style;
                assert.deepEqual(copiar(estilo), ass.resolverEstilo({ modo, plantilla, overrides: r.preview.overrides() }));
                assert.equal(estilo.alignment, alignment); assert.equal(st.justifyContent, vertical); assert.equal(st.alignItems, 'center');
                assert.equal(st.paddingTop, posicion === 'arriba' ? Math.round(estilo.marginV / 2) + 'px' : '0px');
                assert.equal(st.paddingBottom, posicion === 'abajo' ? Math.round(estilo.marginV / 2) + 56 + 'px' : '0px');
                assert.ok(Math.abs(parseFloat(r.el('subTexto').style.fontSize) - estilo.fontsize / 2) < 0.01);
                await r.window.AppExport.ass();
                const referencia = ass.generar(r.app.subs, { modo, plantilla, overrides: r.preview.overrides() });
                assert.equal(r.archivos.get('medio.ass'), referencia, 'la proyección no modifica las plantillas ni el archivo ASS');
            }
        });
    }
}

test('F16: una respuesta de modo anterior no sustituye el estilo más reciente ni sus controles', async () => {
    const r = await entorno(), d = diferida();
    r.window.subitor.resolverEstilo = async (opts) => { if (opts.modo === 'creepy') await d.promise; return ass.resolverEstilo(opts); };
    r.el('selModo').value = 'creepy'; const anterior = r.preview.refrescarEstilo(true);
    r.el('selModo').value = 'normal'; await r.preview.refrescarEstilo(true); const esperado = copiar(r.preview.estilo), color = r.el('colTexto').value;
    d.resolve(); await anterior;
    assert.deepEqual(copiar(r.preview.estilo), esperado); assert.equal(r.el('colTexto').value, color);
    await r.window.AppExport.ass(); assert.ok(r.archivos.get('subtitulos.ass').includes('{\\fad(200,300)}'));
});

test('F16: cambiar un color invalida un reset antiguo antes de vencer el debounce', async () => {
    const r = await entorno(), d = diferida(); let primera = true;
    r.window.subitor.resolverEstilo = async (opts) => { if (primera) { primera = false; await d.promise; } return ass.resolverEstilo(opts); };
    const anterior = r.preview.refrescarEstilo(true);
    r.el('colTexto').value = '#123456'; await r.el('colTexto').emitir('input'); d.resolve(); await anterior;
    assert.equal(r.el('colTexto').value, '#123456'); await r.preview.esperar(); assert.equal(r.preview.estilo.primary, ass.hexToAss('#123456'));
});

test('F16: esperar sigue la última petición de estilo si cambia mientras hay un await', async () => {
    const r = await entorno(), a = diferida(), b = diferida(); let n = 0, terminado = false;
    r.window.subitor.resolverEstilo = async (opts) => { await (++n === 1 ? a.promise : b.promise); return ass.resolverEstilo(opts); };
    const primera = r.preview.refrescarEstilo(false), espera = r.preview.esperar().then(() => { terminado = true; });
    r.el('colTexto').value = '#123456'; const segunda = r.preview.refrescarEstilo(false);
    a.resolve(); await primera; await turno(); const terminoAntes = terminado;
    b.resolve(); await segunda; await espera;
    assert.equal(terminoAntes, false); assert.equal(r.preview.estilo.primary, ass.hexToAss('#123456'));
});

test('F16: abrir proyecto mientras el catálogo inicial está pendiente no pierde sus overrides', async () => {
    const r = await entorno(), d = diferida(); r.app.video = null;
    r.window.subitor.getEstilos = () => d.promise; const inicializacion = r.preview.init();
    r.archivos.set('proyecto.subito', JSON.stringify({ version: 2, pistas: { original: { subs: [cue(1, 'Proyecto')] }, traduccion: { subs: [] } },
        estilo: { modo: 'normal', overrides: { color: '#123456', colorContorno: '#abcdef', fuente: 'Verdana', posicion: 'arriba' } } }));
    const abrir = r.context.abrirProyecto(); await turno(); d.resolve(ass.estilos()); await inicializacion; await abrir;
    assert.equal(r.el('colTexto').value.toLowerCase(), '#123456'); assert.equal(r.preview.estilo.primary, ass.hexToAss('#123456'));
    assert.equal(r.el('selFuente').value, 'Verdana'); assert.equal(r.el('selPosicion').value, 'arriba');
});

test('F16: cambios rápidos de pista muestran solo el contenido vigente, incluso con textos repetidos', async () => {
    const r = await entorno(); r.app.pistas.original.subs.push(cue(2, 'Extra original')); r.app.pistas.traduccion.subs.push(cue(2, 'Extra traducción'));
    for (const pista of ['traduccion', 'original', 'traduccion', 'original']) {
        await r.cambiar(pista);
        assert.ok(r.el('subTexto').textContent.includes(pista === 'original' ? 'Extra original' : 'Extra traducción'));
        assert.ok(!r.el('subTexto').textContent.includes(pista === 'original' ? 'Extra traducción' : 'Extra original'));
    }
});

test('F16: guardar/reabrir ambas pistas conserva textos multilínea, solapamientos y exportaciones F13/F14', async () => {
    const r = await entorno(); r.app.subs.splice(0, 1, cue(1, 'Uno\nDos', 1.005, 3.015), cue(2, String.raw`{\i1}\N`, 2, 4));
    r.app.pistas.original.base = null; const antes = copiar(r.app.pistas);
    await r.context.guardarProyecto(); await r.context.abrirProyecto(); r.ir(2.5);
    assert.deepEqual(copiar(r.app.pistas), antes); assert.ok(r.el('subTexto').textContent.includes('Uno\nDos'));
    assert.ok(r.el('subTexto').textContent.includes(String.raw`{\i1}\N`));
    await r.window.AppExport.ass(); const salida = r.archivos.get('subtitulos.ass');
    assert.ok(salida.includes('0:00:01.01,0:00:03.02')); assert.ok(salida.includes('｛\\i1｝＼N'));
});

test('F16: el preview usa tiempos internos; la diferencia subcentésima de F14 sigue siendo deliberada', async () => {
    const r = await entorno(); r.app.subs.splice(0, 1, cue(1, 'Preciso', 1.005, 2.015)); r.ir(1.006);
    assert.equal(r.el('subTexto').textContent, 'Preciso'); await r.window.AppExport.ass();
    assert.ok(r.archivos.get('subtitulos.ass').includes('0:00:01.01,0:00:02.02'));
    assert.equal(r.app.subs[0].start, 1.005);
});

test('F16: una fuente válida de un proyecto debe poder representarse en el selector y en el export', async () => {
    const r = await entorno(); r.preview._fuenteInstalada = () => true;
    r.archivos.set('proyecto.subito', JSON.stringify({ version: 2, pistas: copiar(r.app.pistas),
        estilo: { modo: 'normal', overrides: { fuente: 'Times New Roman' } } }));
    await r.context.abrirProyecto();
    assert.ok(r.el('selFuente').options.some((o) => o.value === 'Times New Roman'));
    assert.equal(r.preview.overrides().fuente, r.preview.estilo.fontname);
    await r.window.AppExport.ass(); assert.ok(r.archivos.get('subtitulos.ass').includes('Style: Default,Times New Roman,'));
});

test('F16: si falla aplicar un proyecto, F12 restaura también las opciones de fuente anteriores', async () => {
    const r = await entorno(); r.preview._fuenteInstalada = () => true;
    const opciones = r.el('selFuente').options.map((o) => o.value), valor = r.el('selFuente').value, pistas = r.app.pistas;
    r.archivos.set('proyecto.subito', JSON.stringify({ version: 2, pistas: copiar(pistas), estilo: { overrides: { fuente: 'Segoe UI' } } }));
    r.window.AppEditor.render = () => { throw Error('fallo de aplicación'); };
    await r.context.abrirProyecto();
    assert.strictEqual(r.app.pistas, pistas); assert.equal(r.el('selFuente').value, valor);
    assert.deepEqual(r.el('selFuente').options.map((o) => o.value), opciones);
});

test('F16: mostrar todos los solapados conserva la cancelación de fade de F15', async () => {
    const r = await entorno(); r.app.subs.splice(0, 1, cue(1, 'A', 0, 1), cue(2, 'B', 2, 4), cue(3, 'C', 2.5, 4));
    r.ir(0.5); r.ir(1.5); const viejo = r.preview._timerOcultar; r.ir(3);
    r.timers.get(viejo).fn(); assert.equal(r.el('videoOverlay').hidden, false);
    assert.ok(r.el('subTexto').textContent.includes('B')); assert.ok(r.el('subTexto').textContent.includes('C'));
});

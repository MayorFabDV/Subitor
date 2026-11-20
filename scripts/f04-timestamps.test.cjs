'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { EventEmitter } = require('node:events');
const whisper = require('../src/main/whisper');
const ass = require('../src/main/ass');
const raiz = path.join(__dirname, '..');
const cue = (start = 1, end = 2) => ({ id: 1, start, end, text: 'texto original' });

function elemento() {
    const listeners = new Map();
    return {
        value: '', style: {}, options: [], load() {},
        addEventListener(tipo, fn) {
            if (!listeners.has(tipo)) listeners.set(tipo, []);
            listeners.get(tipo).push(fn);
        },
        async emitir(tipo) {
            for (const fn of listeners.get(tipo) || []) await fn({ target: this });
        },
    };
}

async function renderer() {
    const elementos = new Map();
    const el = (id) => {
        if (!elementos.has(id)) elementos.set(id, elemento());
        return elementos.get(id);
    };
    const escritos = [];
    const api = {
        async getEstado() {
            return { premium: true, cuota: {}, modelosPermitidos: [], binariosOk: {} };
        },
        onTranscribeProgress: () => () => {},
        async guardarProyecto(datos) { escritos.push(datos); return { ok: false }; },
        async guardarTexto(datos) { escritos.push(datos); return { ok: false }; },
        async exportarASS(datos) { escritos.push(datos); return { ok: false }; },
    };
    const timeline = { init() {}, render() {}, total: () => 10, setCallbacks(cb) { this.callbacks = cb; } };
    const window = {
        addEventListener() {}, subitor: api, AppTimeline: timeline, AppPlayer: { init() {} },
    };
    const context = vm.createContext({
        window, document: { getElementById: el, createElement: elemento }, console,
        setTimeout: () => 0, clearTimeout() {},
    });
    const compartido = path.join(raiz, 'src/shared/timestamps.js');
    vm.runInContext(fs.readFileSync(compartido, 'utf8'), context);
    vm.runInContext(fs.readFileSync(path.join(raiz, 'src/shared/proyectos.js'), 'utf8'), context);
    for (const nombre of ['license.js', 'export.js', 'editor.js', 'app.js']) {
        const ruta = path.join(raiz, 'src/renderer/js', nombre);
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        if (nombre === 'editor.js') window.AppEditor.render = () => {};
    }
    await new Promise(setImmediate);
    window.App.subs.push(cue());
    window.App.selectedId = 1;
    window.AppEditor.fijarBase();
    return {
        app: window.App, editor: window.AppEditor, exporter: window.AppExport,
        api, el, timeline, escritos, context,
        ejecutar: (nombre, ...args) => context[nombre](...args),
    };
}

function main() {
    const ruta = path.join(raiz, 'src/main/ipc.js');
    const requerir = createRequire(ruta);
    const handlers = {};
    const escritos = [];
    let contenido = '';
    let dialogosGuardar = 0;
    let registrosVideo = 0;
    const fakeFs = {
        readFileSync: () => contenido,
        writeFileSync: (...args) => escritos.push(args),
        existsSync: () => true,
        unlinkSync() {},
    };
    const electron = {
        ipcMain: { handle: (nombre, fn) => { handlers[nombre] = fn; } },
        BrowserWindow: { fromWebContents: () => null },
        dialog: {
            showOpenDialog: async () => ({ canceled: false, filePaths: ['/virtual/entrada'] }),
            async showSaveDialog() {
                dialogosGuardar++;
                return { canceled: false, filePath: '/virtual/salida' };
            },
        },
    };
    const context = vm.createContext({
        module: { exports: {} }, console,
        require: (nombre) => nombre === 'electron' ? electron : nombre === 'fs' ? fakeFs : requerir(nombre),
    });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    const deps = {
        validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios,
        paths: { modelo: () => '/virtual/model.bin', dirTemp: () => '/virtual' },
        bins: { whisper: '/virtual/whisper.exe', ffmpeg: '/virtual/ffmpeg.exe' },
        ffmpeg: { extraerAudio: async () => {}, duracion: () => 10 },
        whisper: { ...whisper }, license: { isPremium: () => true },
        quota: { consumir: () => ({ ok: true }) }, ass,
        registrarVideo() { registrosVideo++; return 'subitor://test/'; },
    };
    context.module.exports.register(deps);
    return {
        deps, escritos,
        contenido: (valor) => { contenido = valor; },
        dialogos: () => dialogosGuardar,
        registros: () => registrosVideo,
        ejecutar: (nombre, datos) => handlers[`subitor:${nombre}`](ipcPrueba.evento(), datos),
    };
}

for (const [campo, valor] of [
    ['start', -1], ['start', NaN], ['start', Infinity], ['start', '1'], ['start', null],
    ['end', NaN], ['end', Infinity], ['end', -Infinity], ['end', 1], ['end', 0],
]) {
    test(`F04: update rechaza ${campo}=${String(valor)} sin consumir Redo ni invalidar la base`, async () => {
        const { app, editor, el } = await renderer();
        editor.update(1, 'text', 'edicion valida');
        editor.undo();
        const antes = JSON.stringify(app.pistas);
        editor.update(1, campo, valor);
        assert.equal(JSON.stringify(app.pistas), antes);
        assert.ok(el('mensaje').textContent);
        assert.equal(editor.redo(), true);
        assert.equal(app.subs[0].text, 'edicion valida');
    });
}

test('F04: los tiempos válidos conservan precisión, intervalos cortos y solapamientos', async () => {
    const { app, editor } = await renderer();
    app.subs.push({ ...cue(1.1, 1.9), id: 2 });
    editor.update(1, 'start', 1.123456789);
    editor.update(1, 'end', 1.123456790);
    assert.equal(app.subs[0].start, 1.123456789);
    assert.equal(app.subs[0].end, 1.123456790);
    assert.equal(editor.undo(), true);
    assert.equal(app.subs[0].end, 2);
    assert.equal(editor.redo(), true);
    assert.equal(app.subs[0].end, 1.123456790);
    assert.equal(editor.byId(app.selectedId).id, 1);
});

test('F04: input temporal admite un bloque corto sin producir un inicio negativo', async () => {
    const { app, editor } = await renderer();
    app.subs[0].start = 0.1;
    app.subs[0].end = 0.15;
    const input = editor._inputT('start', app.subs[0]);
    input.value = '0.123456789';
    await input.emitir('change');
    assert.equal(app.subs[0].start, 0.123456789);
    input.value = '2abc';
    await input.emitir('change');
    assert.equal(app.subs[0].start, 0.123456789);
    assert.equal(Number(input.value), app.subs[0].start);
});

test('F04: playhead y timeline rechazan cruces y conservan tiempos válidos exactos', async () => {
    const { app, el, timeline } = await renderer();
    app.current = 5;
    await el('btnUsarInicio').emitir('click');
    assert.equal(app.subs[0].start, 1);
    app.current = 1.123456789;
    await el('btnUsarInicio').emitir('click');
    assert.equal(app.subs[0].start, app.current);
    timeline.callbacks.onEdit(1, 'end', 1.123456790);
    assert.equal(app.subs[0].end, 1.123456790);
    timeline.callbacks.onEdit(1, 'start', 3);
    assert.equal(app.subs[0].start, 1.123456789);
    timeline.callbacks.onEdit(1, 'end', Infinity);
    assert.equal(app.subs[0].end, 1.123456790);
    app.current = NaN;
    await el('btnUsarFin').emitir('click');
    assert.equal(app.subs[0].end, 1.123456790);
});

test('F04: dividir valida ambos intervalos y permite duraciones menores a 0,3s', async () => {
    const { app, editor } = await renderer();
    const antes = JSON.stringify(app.pistas);
    editor.split(NaN);
    assert.equal(JSON.stringify(app.pistas), antes);
    app.subs[0].end = 1.1;
    editor.split(1.05);
    assert.equal(app.subs.length, 2);
    assert.equal(app.subs[0].end, 1.05);
    assert.equal(app.subs[1].start, 1.05);
    assert.equal(new Set(app.subs.map((s) => s.id)).size, 2);
});

test('F04: unir o añadir no confirma intervalos inválidos', async () => {
    const { app, editor, timeline } = await renderer();
    app.subs.push({ ...cue(0, 0.5), id: 2 });
    const antes = JSON.stringify(app.pistas);
    editor.mergeNext(1);
    assert.equal(JSON.stringify(app.pistas), antes);
    timeline.total = () => NaN;
    editor.add();
    assert.equal(JSON.stringify(app.pistas), antes);
});

test('F04: segmentar un intervalo corto no redondea sus partes a duración cero', async () => {
    const { app, editor } = await renderer();
    app.subs[0] = { ...cue(0, 0.0004), text: 'uno dos' };
    editor.fijarBase();
    assert.equal(editor.limitarPalabras(1), true);
    assert.equal(app.subs.length, 2);
    assert.ok(app.subs.every((s) => s.end > s.start && s.start >= 0));
    assert.equal(app.subs[0].start, 0);
    assert.equal(app.subs[1].end, 0.0004);
    assert.equal(editor.undo(), true);
    assert.equal(app.subs[0].end, 0.0004);
});

for (const operacion of ['importarSRT', 'transcribir', 'abrirProyecto']) {
    test(`F04: ${operacion} inválido conserva documento, video y Redo`, async () => {
        const { app, editor, api, ejecutar, el } = await renderer();
        app.video = { ruta: 'anterior.mp4', nombre: 'anterior.mp4', dur: 10 };
        editor.update(1, 'text', 'edicion valida');
        editor.undo();
        const pistas = app.pistas.original;
        const video = app.video;
        const antes = JSON.stringify(app.pistas);
        if (operacion === 'importarSRT') api.importarSRT = async () => ({ ok: true, subtitulos: [cue(4, 1)] });
        if (operacion === 'transcribir') api.transcribir = async () => ({ subtitulos: [cue(NaN, 1)] });
        if (operacion === 'abrirProyecto') api.abrirProyecto = async () => ({
            ok: true, videoInfo: { url: 'subitor://nuevo/', duracion: 20 },
            datos: {
                video: { nombre: 'nuevo.mp4', ruta: 'nuevo.mp4' }, pistaActiva: 'original',
                pistas: { original: { subs: [cue(0, 1)] }, traduccion: { subs: [cue(2, 1)] } },
            },
        });
        await ejecutar(operacion, false);
        assert.strictEqual(app.pistas.original, pistas);
        assert.strictEqual(app.video, video);
        assert.equal(JSON.stringify(app.pistas), antes);
        assert.match(el('mensaje').textContent, /error|inválid|tiempo|posterior/i);
        assert.equal(editor.redo(), true);
        assert.equal(app.subs[0].text, 'edicion valida');
    });
}

for (const pila of ['undo', 'redo']) {
    for (const campo of ['subs', 'base']) {
        test(`F04: ${pila} rechaza snapshot con ${campo} inválida sin consumirlo`, async () => {
            const { app, editor, context } = await renderer();
            const historial = vm.runInContext('historialActual()', context);
            const snapshot = { subs: [cue()], base: [cue()], selectedId: 1 };
            snapshot[campo] = [cue(5, 1)];
            historial[pila].push(snapshot);
            const antes = JSON.stringify(app.pistas);
            assert.equal(editor[pila](), false);
            assert.equal(JSON.stringify(app.pistas), antes);
            assert.strictEqual(historial[pila][0], snapshot);
            assert.equal(historial[pila === 'undo' ? 'redo' : 'undo'].length, 0);
        });
    }
}

for (const linea of [
    '00:99:01,000 --> 00:00:02,000', '00:00:60,000 --> 00:01:01,000',
    '00:00:02,000 --> 00:00:01,000', '00:00:01,000 --> 00:00:01,000',
    '-00:00:01,000 --> 00:00:02,000', 'NaN --> 00:00:02,000',
]) {
    test(`F04: SRT rechaza el archivo completo con ${linea}`, () => {
        assert.throws(() => whisper.parsearSrt(`1\n00:00:00,000 --> 00:00:01,000\nválido\n\n2\n${linea}\ninválido`));
    });
}

test('F04: SRT acepta solapamientos y precisión de 1ms sin normalizar intervalos', () => {
    const subs = whisper.parsearSrt('1\n00:00:01,001 --> 00:00:02,001\nA\n\n2\n00:00:01.500 --> 00:00:01.501\nB');
    assert.equal(subs[0].start, 1.001);
    assert.equal(subs[1].start, 1.5);
    assert.equal(subs[1].end, 1.501);
});

test('F04: un SRT inválido generado por Whisper rechaza la promesa sin excepción fuera del callback', async () => {
    const ruta = path.join(raiz, 'src/main/whisper.js');
    const requerir = createRequire(ruta);
    const proc = new EventEmitter();
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();
    const context = vm.createContext({
        module: { exports: {} }, console,
        require: (nombre) => nombre === 'child_process' ? { spawn: () => proc }
            : nombre === 'fs' ? {
                existsSync: () => true, unlinkSync() {},
                readFileSync: () => '1\n00:00:02,000 --> 00:00:01,000\ninválido',
            } : requerir(nombre),
    });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), context);
    const resultado = context.module.exports.transcribir({
        whisperExe: 'whisper.exe', modeloPath: 'modelo.bin', audioPath: 'audio.wav',
    }).then(() => null, (error) => error);
    assert.doesNotThrow(() => proc.emit('close', 0));
    assert.ok(await resultado);
});

test('F04: exportar SRT/ASS o guardar proyecto rechaza tiempos inválidos antes del puente', async () => {
    const { app, exporter, ejecutar, escritos } = await renderer();
    app.subs[0].end = app.subs[0].start;
    await assert.rejects(exporter.srt());
    await assert.rejects(exporter.ass());
    await ejecutar('guardarProyecto');
    assert.equal(escritos.length, 0);
});

test('F04: exportaciones de traducción también validan su pista', async () => {
    const { app, exporter, escritos } = await renderer();
    app.pistas.traduccion.subs.push(cue(-1, 2));
    await assert.rejects(exporter.srtTraduccion());
    await assert.rejects(exporter.assTraduccion());
    assert.equal(escritos.length, 0);
});

test('F04: SRT y ASS no exportan un intervalo que su precisión convierte en duración cero', async () => {
    const { app, exporter } = await renderer();
    app.subs[0] = cue(0, 0.0001);
    await assert.rejects(exporter.srt());
    assert.throws(() => ass.generar([cue(0, 0.001)]));
    assert.equal(app.subs[0].end, 0.0001);
});

test('F04: ASS rechaza tiempos no finitos, negativos e intervalos invertidos', () => {
    for (const s of [cue(NaN, 2), cue(0, Infinity), cue(-1, 2), cue(2, 1), cue(1, 1)]) {
        assert.throws(() => ass.generar([s]));
    }
    assert.doesNotThrow(() => ass.generar([cue(0, 2), cue(1, 3)]));
});

test('F04: main rechaza proyectos inválidos antes del diálogo de guardar y del registro de video', async () => {
    const m = main();
    const datos = { pistas: { original: { subs: [cue()] }, traduccion: { subs: [cue(2, 1)] } } };
    await assert.rejects(m.ejecutar('guardar-proyecto', datos));
    assert.equal(m.escritos.length, 0);
    assert.equal(m.dialogos(), 0);
    m.contenido(JSON.stringify({ ...datos, video: { ruta: 'nuevo.mp4' } }));
    await assert.rejects(m.ejecutar('abrir-proyecto'));
    assert.equal(m.registros(), 0);
});

test('F04: main rechaza SRT y ASS inválidos sin escribir ni abrir diálogo de guardar', async () => {
    const m = main();
    await assert.rejects(m.ejecutar('guardar-texto', {
        nombre: 'subtitulos.srt', contenido: '1\n00:00:02,000 --> 00:00:01,000\ninválido',
    }));
    await assert.rejects(m.ejecutar('export-ass', { subs: [cue(1, 1)] }));
    assert.equal(m.escritos.length, 0);
    assert.equal(m.dialogos(), 0);
});

test('F04: main guarda tiempos válidos exactos y permite solapamientos en proyectos', async () => {
    const m = main();
    const datos = { pistas: { original: { subs: [cue(0.123456789, 0.123456790), cue(0, 3)] } } };
    await m.ejecutar('guardar-proyecto', datos);
    const guardado = JSON.parse(m.escritos[0][1]);
    assert.equal(guardado.pistas.original.subs[0].start, 0.123456789);
    assert.equal(guardado.pistas.original.subs[0].end, 0.123456790);
});

test('F04: la validación compartida no convierte tipos ni modifica listas válidas', () => {
    const tiempos = require('../src/shared/timestamps');
    const subs = [cue(0, 0.000001), cue(0, 3)];
    const antes = JSON.stringify(subs);
    assert.strictEqual(tiempos.validarSubtitulos(subs), subs);
    assert.equal(JSON.stringify(subs), antes);
    for (const valor of [undefined, null, true, '1', NaN, Infinity, -Infinity, -1]) {
        assert.throws(() => tiempos.validarIntervalo(valor, 2));
        assert.throws(() => tiempos.validarIntervalo(0, valor));
    }
    for (const lista of [null, 'texto', [null], [cue(2, 1)]]) {
        assert.throws(() => tiempos.validarSubtitulos(lista));
    }
});

test('F04: cargar un proyecto válido preserva precisión en ambas pistas', async () => {
    const { app, api, ejecutar } = await renderer();
    api.abrirProyecto = async () => ({
        ok: true, nombre: 'preciso.subito', videoInfo: null,
        datos: {
            pistaActiva: 'traduccion',
            pistas: {
                original: { subs: [cue(0.123456789, 0.123456790), { ...cue(0, 2), id: 2 }] },
                traduccion: { subs: [cue(1.234567891, 1.234567892)] },
            },
        },
    });
    await ejecutar('abrirProyecto');
    assert.equal(app.pistas.original.subs[0].start, 0.123456789);
    assert.equal(app.pistas.original.subs[0].end, 0.123456790);
    assert.equal(app.subs[0].start, 1.234567891);
    assert.equal(app.subs[0].end, 1.234567892);
    assert.strictEqual(app.subs, app.pistas.traduccion.subs);
});

test('F04: un resultado de transcripción sin lista no borra los subtítulos existentes', async () => {
    const { app, api, ejecutar } = await renderer();
    app.video = { ruta: 'video.mp4', nombre: 'video.mp4', dur: 10 };
    const antes = JSON.stringify(app.pistas);
    api.transcribir = async () => ({ subtitulos: null });
    await ejecutar('transcribir', false);
    assert.equal(JSON.stringify(app.pistas), antes);
});

test('F04: exportación válida usa la precisión del formato sin cambiar el documento', async () => {
    const { app, exporter, escritos } = await renderer();
    app.subs.splice(0, 1, cue(1.001, 1.002), { ...cue(1, 2), id: 2 });
    const antes = JSON.stringify(app.pistas);
    await exporter.srt();
    const exportados = whisper.parsearSrt(escritos[0].contenido);
    assert.equal(exportados[0].start, 1.001);
    assert.equal(exportados[0].end, 1.002);
    assert.equal(JSON.stringify(app.pistas), antes);
    assert.match(ass.generar([cue(1.14, 1.15)]), /Dialogue: 0,0:00:01\.14,0:00:01\.15,/);
});

test('F04: no hay mínimo global de duración ni siquiera al exportar si el intervalo es representable', async () => {
    const { app, exporter, escritos } = await renderer();
    app.subs[0] = cue(0.00049, 0.00051);
    await exporter.srt();
    assert.equal(whisper.parsearSrt(escritos[0].contenido)[0].end, 0.001);
    assert.doesNotThrow(() => ass.generar([cue(0.0049, 0.0051)]));
    assert.equal(app.subs[0].start, 0.00049);
    assert.equal(app.subs[0].end, 0.00051);
});

test('F04: main rechaza la importación SRT inválida y el resultado de transcripción inválido', async () => {
    const m = main();
    m.contenido('1\n00:00:00,000 --> 00:00:01,000\nA\n\n2\nsin timestamps\nB');
    await assert.rejects(m.ejecutar('importar-srt'));
    m.deps.whisper.transcribir = async () => ({ srtPath: '/virtual/audio.srt', subtitulos: [cue(2, 1)] });
    await assert.rejects(m.ejecutar('transcribe', { ruta: 'video.mp4' }));
    assert.equal(m.escritos.length, 0);
});

test('F04: SRT mantiene compatibilidad con BOM, CRLF, texto multilínea y tiempos sin índice', () => {
    const subs = whisper.parsearSrt('\uFEFF00:00:00,000 --> 00:00:00,001\r\nA\r\nB\r\n');
    assert.deepEqual(subs, [{ start: 0, end: 0.001, text: 'A\nB' }]);
    assert.deepEqual(whisper.parsearSrt(' \r\n'), []);
});

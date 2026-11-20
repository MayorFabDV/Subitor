'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const tiempos = require('../src/shared/timestamps');
const ass = require('../src/main/ass');
const whisper = require('../src/main/whisper');
const raiz = path.join(__dirname, '..');
const copiar = (v) => JSON.parse(JSON.stringify(v));
const cue = (start, end, text = 'Texto\n' + String.raw`{\i1}\N 😀`, id = 1) => ({ id, start, end, text });

function entorno() {
    const handlers = {}, archivos = new Map(); let dialogos = 0;
    const ruta = path.join(raiz, 'src/main/ipc.js'), requerir = createRequire(ruta);
    const electron = { ipcMain: { handle: (id, fn) => { handlers[id] = fn; } }, BrowserWindow: { fromWebContents: () => null },
        dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['proyecto.subito'] }),
            showSaveDialog: async (_win, opts) => { dialogos++; return { canceled: false, filePath: opts.defaultPath }; } } };
    const principal = vm.createContext({ module: { exports: {} }, console, require: (id) => id === 'electron' ? electron : id === 'fs' ? {
        readFileSync: (p) => archivos.get(p), writeFileSync: (p, texto) => archivos.set(p, texto),
    } : requerir(id) });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), principal, { filename: ruta });
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    principal.module.exports.register({ validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios, bins: {}, ffmpeg: {}, ass, whisper, license: { isPremium: () => true } });
    const invocar = (nombre, datos) => handlers[`subitor:${nombre}`](ipcPrueba.evento(), datos);
    const subs = [cue(0.5005, 1.005)], traduccion = [cue(1.015, 1.025)];
    const window = { App: { video: null, subs, pistas: { original: { subs, base: copiar(subs) }, traduccion: { subs: traduccion, base: null } } },
        subitor: { guardarTexto: (datos) => invocar('guardar-texto', datos), exportarASS: (datos) => invocar('export-ass', datos) } };
    const contexto = vm.createContext({ window, $: (id) => ({ value: id === 'selModo' ? 'creepy' : 'vertical' }) });
    for (const archivo of ['src/shared/timestamps.js', 'src/renderer/js/export.js']) {
        vm.runInContext(fs.readFileSync(path.join(raiz, archivo), 'utf8'), contexto, { filename: archivo });
    }
    return { window, contexto, invocar, archivos, dialogos: () => dialogos,
        srt: (lista) => window.construirSRT(lista), formatoSRT: (t) => window.formatoSRT(t) };
}
const formatos = entorno();

for (const [nombre, valor, srt, assEsperado] of [
    ['cero', 0, '00:00:00,000', '0:00:00.00'],
    ['entero', 123, '00:02:03,000', '0:02:03.00'],
    ['fracción inferior a medio ms', 0.00049, '00:00:00,000', '0:00:00.00'],
    ['medio ms', 0.0005, '00:00:00,001', '0:00:00.00'],
    ['fracción superior a medio ms', 0.00051, '00:00:00,001', '0:00:00.00'],
    ['inferior a media centésima', 0.0049, '00:00:00,005', '0:00:00.00'],
    ['media centésima', 0.005, '00:00:00,005', '0:00:00.01'],
    ['superior a media centésima', 0.0051, '00:00:00,005', '0:00:00.01'],
    ['empate SRT afectado por binario', 0.5005, '00:00:00,501', '0:00:00.50'],
    ['empate ASS afectado por binario', 1.005, '00:00:01,005', '0:00:01.01'],
    ['segundo empate ASS', 1.015, '00:00:01,015', '0:00:01.02'],
    ['otro empate ASS', 1.025, '00:00:01,025', '0:00:01.03'],
    ['SRT realmente inferior al empate', 0.5004999999999998, '00:00:00,500', '0:00:00.50'],
    ['ASS realmente inferior al empate', 1.0049999999999997, '00:00:01,005', '0:00:01.00'],
    ['ASS realmente superior al empate', 1.0050000000000001, '00:00:01,005', '0:00:01.01'],
    ['acarreo de segundo', 0.9995, '00:00:01,000', '0:00:01.00'],
    ['acarreo ASS de minuto', 59.995, '00:00:59,995', '0:01:00.00'],
    ['acarreo SRT de minuto', 59.9995, '00:01:00,000', '0:01:00.00'],
    ['acarreo ASS de hora', 3599.995, '00:59:59,995', '1:00:00.00'],
    ['acarreo SRT de hora', 3599.9995, '01:00:00,000', '1:00:00.00'],
    ['horas multidígito', 359999.9995, '100:00:00,000', '100:00:00.00'],
    ['última centésima del perfil ASS', 2145599.99, '595:59:59,990', '595:59:59.99'],
]) {
    test(`F14: ${nombre} usa redondeo decimal al más cercano con empate hacia arriba`, () => {
        assert.equal(formatos.formatoSRT(valor), srt);
        assert.equal(ass.formatearTiempoAss(valor), assEsperado);
    });
}

test('F14: rechaza NaN, Infinity, negativos y tipos implícitos sin redondearlos a válidos', () => {
    for (const valor of [NaN, Infinity, -Infinity, -0.00001, -1, null, undefined, '1', true]) {
        assert.throws(() => formatos.formatoSRT(valor));
        assert.throws(() => ass.formatearTiempoAss(valor));
    }
    assert.equal(formatos.formatoSRT(-0), '00:00:00,000');
    assert.equal(ass.formatearTiempoAss(Number.MIN_VALUE), '0:00:00.00');
});

test('F14: horas SRT multidígito hasta int32, sin desbordamiento ni notación exponencial', () => {
    assert.equal(formatos.formatoSRT(7730941132799.999), '2147483647:59:59,999');
    assert.throws(() => formatos.formatoSRT(7730941132800), /SRT.*(rango|hora)/i);
    assert.throws(() => formatos.formatoSRT(Number.MAX_VALUE), /rango|representable/i);
});

test('F14: ASS admite 10 y 595 horas pero rechaza el acarreo a 596 horas', () => {
    assert.equal(ass.formatearTiempoAss(36000), '10:00:00.00');
    assert.equal(ass.formatearTiempoAss(2145599.994), '595:59:59.99');
    assert.throws(() => ass.formatearTiempoAss(2145599.995), /ASS.*(rango|hora)/i);
    assert.throws(() => ass.formatearTiempoAss(2145600), /ASS.*(rango|hora)/i);
});

for (const [nombre, precision, inferior, superior] of [['SRT', 1000, 0.00049, 0.0005], ['ASS', 100, 0.0049, 0.005]]) {
    test(`F14: ${nombre} conserva F04 para intervalos cortos, colapsados e invertidos`, () => {
        assert.doesNotThrow(() => tiempos.validarIntervalo(0, Number.MIN_VALUE));
        const preparar = (s) => nombre === 'SRT' ? formatos.srt(s) : ass.generar(s);
        assert.doesNotThrow(() => preparar([cue(inferior, superior)]));
        assert.throws(() => preparar([cue(0, inferior)]), /representable|precisión/i);
        assert.throws(() => preparar([cue(superior, superior + inferior / 10)]), /representable|precisión/i);
        assert.throws(() => preparar([cue(2, 1)]));
        assert.throws(() => preparar([cue(1, 1)]));
        const unidades = tiempos.validarIntervaloExportable(inferior, superior, precision);
        assert.deepEqual(unidades, { start: 0, end: 1 }, 'la validación devuelve los enteros que se van a serializar');
    });
}

test('F14: la cuantización no convierte un intervalo decimal colapsado en uno exportable por error binario', () => {
    assert.throws(() => formatos.srt([cue(0.5005, 0.5006)]), /representable|precisión/i);
    assert.throws(() => ass.generar([cue(1.005, 1.006)]), /representable|precisión/i);
    assert.doesNotThrow(() => tiempos.validarIntervalo(1.005, 1.006));
});

test('F14: SRT rechaza duraciones que desbordan el lector FFmpeg sin imponer mínimos al editor', () => {
    assert.doesNotThrow(() => formatos.srt([cue(0, 2147483.647)]));
    assert.throws(() => formatos.srt([cue(0, 2147483.648)]), /SRT.*duración/i);
    assert.doesNotThrow(() => formatos.srt([cue(3600000, 3600001)]), 'un inicio de 1000 horas no es una duración de 1000 horas');
    assert.doesNotThrow(() => tiempos.validarIntervalo(0, 2147483.648));
});

test('F14: preserva orden, solapamientos, texto F13 y estilos sin modificar tiempos internos', () => {
    const subs = [cue(1.005, 3.015, undefined, 1), cue(0.5005, 2.025, undefined, 2)];
    const antes = copiar(subs), srt = whisper.parsearSrt(formatos.srt(subs));
    assert.deepEqual(srt.map(({ start, end }) => [start, end]), [[1.005, 3.015], [0.501, 2.025]]);
    const opciones = { modo: 'creepy', plantilla: 'vertical', overrides: { color: '#123456', fuente: 'Verdana', posicion: 'arriba' } };
    const salida = ass.generar(subs, opciones);
    const eventos = salida.split('\n').filter((l) => l.startsWith('Dialogue:'));
    assert.ok(eventos[0].includes('0:00:01.01,0:00:03.02'));
    assert.ok(eventos[1].includes('0:00:00.50,0:00:02.03'));
    assert.ok(eventos.every((l) => l.includes('{\\fad(700,900)}Texto\\N｛\\i1｝＼N 😀')));
    assert.equal(salida.split('[Events]')[0], ass.generar([cue(0, 1, 'referencia')], opciones).split('[Events]')[0]);
    assert.deepEqual(subs, antes);
});

for (const pista of ['original', 'traduccion']) {
    test(`F14: ${pista} exporta los valores cuantizados y conserva los del proyecto v2 reabierto`, async () => {
        const e = entorno(), antes = copiar(e.window.App.pistas);
        await e.invocar('guardar-proyecto', { version: 2, pistas: antes, nombreBase: 'proyecto', pistaActiva: pista });
        const abierto = await e.invocar('abrir-proyecto');
        e.window.App.pistas = abierto.datos.pistas; e.window.App.subs = abierto.datos.pistas[pista].subs;
        assert.deepEqual(copiar(e.window.App.pistas), antes);
        const exp = e.window.AppExport;
        await exp.srt(); await exp.ass(); await exp.srtTraduccion(); await exp.assTraduccion();
        const esperado = pista === 'original' ? [0.501, 1.005] : [1.015, 1.025];
        const s = whisper.parsearSrt(e.archivos.get('subtitulos.srt'))[0];
        assert.deepEqual([s.start, s.end], esperado);
        assert.ok(e.archivos.get('subtitulos.ass').includes(pista === 'original' ? '0:00:00.50,0:00:01.01' : '0:00:01.02,0:00:01.03'));
        assert.ok(e.archivos.get('subtitulos.en.ass').includes('0:00:01.02,0:00:01.03'));
        assert.deepEqual(copiar(e.window.App.pistas), antes);
        assert.deepEqual(JSON.parse(e.archivos.get('proyecto.subito')).pistas, antes);
    });
}

for (const [nombre, invalido] of [['SRT', cue(0.5005, 0.5006)], ['ASS', cue(1.005, 1.006)]]) {
    test(`F14: ${nombre} rechaza todo el archivo antes de abrir diálogo o sobrescribir el anterior`, async () => {
        const e = entorno(), nombreArchivo = nombre === 'SRT' ? 'subtitulos.srt' : 'subtitulos.ass';
        e.archivos.set(nombreArchivo, 'archivo anterior');
        e.window.App.subs = [cue(0, 0.1), invalido];
        const antes = copiar(e.window.App.subs);
        await assert.rejects(nombre === 'SRT' ? e.window.AppExport.srt() : e.window.AppExport.ass(), /representable|precisión/i);
        assert.equal(e.dialogos(), 0); assert.equal(e.archivos.get(nombreArchivo), 'archivo anterior');
        assert.deepEqual(copiar(e.window.App.subs), antes);
    });
}

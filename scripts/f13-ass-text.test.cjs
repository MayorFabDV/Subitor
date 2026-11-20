'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const ass = require('../src/main/ass');
const whisper = require('../src/main/whisper');
const raiz = path.join(__dirname, '..');
const cue = (text) => ({ id: 1, start: 1.123456789, end: 8.987654321, text });
const copiar = (v) => JSON.parse(JSON.stringify(v));
const eventos = (archivo) => archivo.split('\n').filter((l) => l.startsWith('Dialogue:'));
const textoEvento = (linea) => linea.split(',').slice(9).join(',');
const fadNormal = '{\\fad(200,300)}';

for (const [nombre, entrada, esperado] of [
    ['una línea', 'Una sola línea', 'Una sola línea'],
    ['dos líneas LF', 'Primera\nSegunda', 'Primera\\NSegunda'],
    ['tres líneas LF', 'Una\nDos\nTres', 'Una\\NDos\\NTres'],
    ['CRLF', 'Primera\r\nSegunda\r\nTercera', 'Primera\\NSegunda\\NTercera'],
    ['CR aislado', 'Una\rDos', 'Una\\NDos'],
    ['finales mixtos', 'A\r\nB\nC\rD', 'A\\NB\\NC\\ND'],
    ['línea vacía interior', 'A\n\nB', 'A\\N\\NB'],
    ['saltos y espacios de los extremos', '\n  A  \n', '\\N  A  \\N'],
    ['N literal', String.raw`A\NB`, 'A＼NB'],
    ['n literal', String.raw`A\nB`, 'A＼nB'],
    ['h literal', String.raw`A\hB`, 'A＼hB'],
    ['barras repetidas', String.raw`A\\NB \\\nC`, 'A\\＼NB \\\\＼nC'],
    ['barras ordinarias', String.raw`C:\media\clip.mp4 \\servidor\video \fin`, String.raw`C:\media\clip.mp4 \\servidor\video \fin`],
    ['ruta con secuencia reservada', String.raw`C:\nuevo\hola`, 'C:＼nuevo＼hola'],
    ['llaves normales', '{hola} {1,2} {}', '｛hola｝ ｛1,2｝ ｛｝'],
    ['cursiva literal', String.raw`antes {\i1}después{\i0}`, String.raw`antes ｛\i1｝después｛\i0｝`],
    ['posición literal', String.raw`{\pos(100,200)}texto`, String.raw`｛\pos(100,200)｝texto`],
    ['alpha y dibujos literales', String.raw`{\alpha&HFF&\p1}m 0 0 l 100 100{\p0}`, String.raw`｛\alpha&HFF&\p1｝m 0 0 l 100 100｛\p0｝`],
    ['fade del usuario literal', String.raw`{\fad(0,99999)\r}visible`, String.raw`｛\fad(0,99999)\r｝visible`],
    ['llaves anidadas e incompletas', String.raw`{{\i1}} {sin cerrar \{x\}`, String.raw`｛｛\i1｝｝ ｛sin cerrar \｛x\｝`],
    ['Unicode', 'Árbol, pingüino 👩🏽‍💻 😀 中文 العربية e\u0301 ＼ ｛｝', 'Árbol, pingüino 👩🏽‍💻 😀 中文 العربية e\u0301 ＼ ｛｝'],
    ['signos ordinarios', '<b>literal</b> & , ; [Events] # %', '<b>literal</b> & , ; [Events] # %'],
    ['combinación de todo', 'Á\n' + String.raw`\N {\pos(100,200)} \h` + '\r\n😀', 'Á\\N＼N ｛\\pos(100,200)｝ ＼h\\N😀'],
    ['sin inyección de eventos', 'A\nDialogue: 0,0:00:00.00,0:00:09.00,Default,,0,0,0,,falso', 'A\\NDialogue: 0,0:00:00.00,0:00:09.00,Default,,0,0,0,,falso'],
]) {
    test(`F13: ${nombre} se serializa como texto de un único evento ASS`, () => {
        const subs = [cue(entrada)], antes = copiar(subs), archivo = ass.generar(subs);
        assert.deepEqual(subs, antes);
        assert.equal(eventos(archivo).length, 1);
        const linea = eventos(archivo)[0];
        assert.ok(linea.startsWith('Dialogue: 0,0:00:01.12,0:00:08.99,Default,,0,0,0,,'));
        assert.equal(textoEvento(linea), fadNormal + esperado);
        assert.equal(archivo.split('[Events]\n')[1].split('\n').length, 2, 'el texto nunca introduce otra línea física');
    });
}

test('F13: NUL se rechaza explícitamente para no truncar el evento en lectores C', () => {
    assert.throws(() => ass.generar([cue('antes\0después')]), /NUL|U\+0000/);
});

test('F13: barra al final de una línea no desactiva el salto real siguiente', () => {
    const texto = 'A\\\nB';
    assert.equal(textoEvento(eventos(ass.generar([cue(texto)]))[0]), fadNormal + 'A\\\\NB');
});

for (const modo of ['normal', 'creepy', 'tutorial', 'gameplay']) {
    for (const plantilla of ['', 'vertical']) {
        test(`F13: ${modo}/${plantilla || 'horizontal'} conserva estilo Premium y fade generado`, () => {
            const opciones = { modo, plantilla, overrides: { color: '#123456', colorContorno: '#abcdef', fuente: 'Verdana', posicion: 'arriba' } };
            const referencia = ass.generar([cue('simple')], opciones);
            const salida = ass.generar([cue('A\n' + String.raw`{\r\i1}\N`)], opciones);
            assert.equal(salida.split('[Events]')[0], referencia.split('[Events]')[0]);
            const estilo = ass.resolverEstilo(opciones);
            const texto = textoEvento(eventos(salida)[0]);
            assert.ok(texto.startsWith(`{\\fad(${estilo.fadeIn},${estilo.fadeOut})}`));
            assert.equal((texto.match(/\{/g) || []).length, 1, 'solo la aplicación genera bloques override');
            assert.equal(texto.split('}')[1], 'A\\N｛\\r\\i1｝＼N');
        });
    }
}

test('F13: limpieza opcional de repeticiones respeta las líneas y no reintroduce comandos', () => {
    const salida = ass.generar([cue('hola hola hola hola\r\n' + String.raw`{\i1}texto\N`)], { limpiar: true });
    assert.equal(textoEvento(eventos(salida)[0]), fadNormal + 'hola\\N｛\\i1｝texto＼N');
});

function entornoExportacion() {
    const handlers = {}, archivos = new Map(); let apertura = 'proyecto.subito';
    const ruta = path.join(raiz, 'src/main/ipc.js'), requerir = createRequire(ruta);
    const electron = { ipcMain: { handle: (nombre, fn) => { handlers[nombre] = fn; } }, BrowserWindow: { fromWebContents: () => null },
        dialog: { showSaveDialog: async (_win, opts) => ({ canceled: false, filePath: opts.defaultPath }),
            showOpenDialog: async () => ({ canceled: false, filePaths: [apertura] }) } };
    const principal = vm.createContext({ module: { exports: {} }, console, require: (id) => id === 'electron' ? electron : id === 'fs' ? {
        readFileSync: (p) => archivos.get(p), writeFileSync: (p, texto) => archivos.set(p, texto),
    } : requerir(id) });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), principal, { filename: ruta });
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    principal.module.exports.register({ validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios, bins: {}, ffmpeg: {}, ass, whisper, license: { isPremium: () => true } });
    const invocar = (nombre, datos) => handlers[`subitor:${nombre}`](ipcPrueba.evento(), datos);
    const original = [cue('Original\n' + String.raw`{\i1}literal\N`)], traduccion = [cue('Translation\r\n' + String.raw`{\pos(100,200)}literal\h` + ' 😀')];
    const window = { App: { video: null, pistas: { original: { subs: original, base: copiar(original) }, traduccion: { subs: traduccion, base: null } }, subs: original },
        subitor: { exportarASS: (datos) => invocar('export-ass', datos), guardarTexto: (datos) => invocar('guardar-texto', datos) } };
    const controles = { selModo: { value: 'creepy' }, selPlantilla: { value: 'vertical' } };
    const renderer = vm.createContext({ window, $: (id) => controles[id] });
    for (const archivo of ['src/shared/timestamps.js', 'src/renderer/js/export.js']) {
        vm.runInContext(fs.readFileSync(path.join(raiz, archivo), 'utf8'), renderer, { filename: archivo });
    }
    return { window, archivos, invocar, abrir: (p) => { apertura = p; } };
}

for (const pista of ['original', 'traduccion']) {
    test(`F13 integración IPC: exportación ${pista} trata el contenido como texto y conserva el modelo`, async () => {
        const e = entornoExportacion(), antes = copiar(e.window.App.pistas);
        if (pista === 'original') await e.window.AppExport.ass(); else await e.window.AppExport.assTraduccion();
        const archivo = e.archivos.get(pista === 'original' ? 'subtitulos.ass' : 'subtitulos.en.ass');
        assert.equal(eventos(archivo).length, 1);
        assert.ok(textoEvento(eventos(archivo)[0]).startsWith('{\\fad(700,900)}'));
        assert.ok(archivo.includes(pista === 'original' ? 'Original\\N｛\\i1｝literal＼N' : 'Translation\\N｛\\pos(100,200)｝literal＼h 😀'));
        assert.deepEqual(copiar(e.window.App.pistas), antes);
    });
}

test('F13: proyecto v2 guardado y reabierto conserva el texto crudo y exporta ambas pistas con seguridad', async () => {
    const e = entornoExportacion(), antes = copiar(e.window.App.pistas);
    await e.invocar('guardar-proyecto', { version: 2, pistas: antes, pistaActiva: 'traduccion', estilo: { modo: 'creepy', plantilla: 'vertical' }, nombreBase: 'proyecto' });
    const guardado = JSON.parse(e.archivos.get('proyecto.subito'));
    assert.deepEqual(guardado.pistas, antes);
    const abierto = await e.invocar('abrir-proyecto');
    assert.deepEqual(copiar(abierto.datos.pistas), antes);
    e.window.App.pistas = abierto.datos.pistas; e.window.App.subs = abierto.datos.pistas.original.subs;
    await e.window.AppExport.ass(); await e.window.AppExport.assTraduccion();
    assert.ok(e.archivos.get('subtitulos.ass').includes('Original\\N｛\\i1｝literal＼N'));
    assert.ok(e.archivos.get('subtitulos.en.ass').includes('Translation\\N｛\\pos(100,200)｝literal＼h 😀'));
});

test('F13: exportar ASS no cambia SRT ni convierte secuencias literales en ninguna pista', async () => {
    const e = entornoExportacion(), antes = copiar(e.window.App.pistas);
    await e.window.AppExport.srt(); await e.window.AppExport.srtTraduccion();
    const original = e.archivos.get('subtitulos.srt'), traduccion = e.archivos.get('subtitulos.en.srt');
    await e.window.AppExport.ass(); await e.window.AppExport.assTraduccion();
    await e.window.AppExport.srt(); await e.window.AppExport.srtTraduccion();
    assert.equal(e.archivos.get('subtitulos.srt'), original); assert.equal(e.archivos.get('subtitulos.en.srt'), traduccion);
    assert.equal(whisper.parsearSrt(original)[0].text, antes.original.subs[0].text);
    assert.equal(whisper.parsearSrt(traduccion)[0].text, antes.traduccion.subs[0].text.replace(/\r\n/g, '\n'));
    assert.deepEqual(copiar(e.window.App.pistas), antes);
});

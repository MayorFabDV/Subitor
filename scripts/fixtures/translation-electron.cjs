'use strict';
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const temporal = process.env.SUBITOR_TRANSLATION_TEMP;
const registrar = (fase, datos = {}) => fs.appendFileSync(path.join(temporal, 'traza.jsonl'), JSON.stringify({ t: Date.now(), fase, ...datos }) + '\n');
app.setPath('userData', temporal); app.on('browser-window-created', (_event, win) => win.hide());
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(temporal, 'espanol.wav')] });

// Instrumentación de prueba: delega en la guardia, handlers y procesos reales.
const seguro = require('../../src/main/ipc-seguro'), crearGuardia = seguro.crearValidadorEmisor;
seguro.crearValidadorEmisor = (conocido) => {
    const validar = crearGuardia(conocido);
    return (e) => {
        try { return validar(e); } catch (error) {
            let detalles = {};
            try { detalles = { frameURL: e.senderFrame?.url, url: e.sender?.getURL(), principal: e.senderFrame === e.sender?.mainFrame }; } catch (_) {}
            registrar('guardia-rechazo', { mensaje: error.message, ...detalles }); throw error;
        }
    };
};
let cancelaciones = 0;
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (canal, fn) => handle(canal, (e, ...args) => {
    if (canal === 'subitor:transcribe' || canal === 'subitor:cancel-transcribe') {
        if (canal === 'subitor:cancel-transcribe') cancelaciones++;
        registrar(canal, { opciones: args[0] });
    }
    let res;
    try { res = fn(e, ...args); } catch (error) { registrar('ipc-error', { canal, mensaje: error.message }); throw error; }
    return Promise.resolve(res).then((r) => {
        if (canal === 'subitor:transcribe') registrar('ipc-resultado', { traducido: r.traducido, cantidad: r.subtitulos?.length });
        return r;
    }, (error) => { registrar('ipc-error', { canal, mensaje: error.message }); throw error; });
});
const childProcess = require('node:child_process'), spawn = childProcess.spawn;
childProcess.spawn = (...args) => {
    const hijo = spawn(...args); registrar('proceso', { exe: path.basename(args[0]), pid: hijo.pid, args: args[1] });
    hijo.on('exit', (codigo, senal) => registrar('salida', { pid: hijo.pid, codigo, senal })); return hijo;
};
const whisper = require('../../src/main/whisper'), transcribirWhisper = whisper.transcribir;
whisper.transcribir = (opts) => {
    registrar('whisper-inicio', { traducir: opts.traducir, language: opts.language });
    opts.signal.addEventListener('abort', () => registrar('abort-signal'), { once: true });
    const progreso = opts.onProgress;
    return transcribirWhisper({ ...opts, onProgress: (p) => { registrar('progreso', { p }); progreso(p); } });
};
require('../../main.cjs');

app.whenReady().then(async () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win.webContents.isLoading()) await new Promise((r) => win.webContents.once('did-finish-load', r));
    const js = (codigo) => win.webContents.executeJavaScript(codigo);
    for (let i = 0; i < 300; i++) {
        if (await js('!!window.App.estado && !!window.AppPreview.estilo')) break;
        await new Promise((r) => setTimeout(r, 10));
    }
    await js(`window.__traza=[];
        const invalidarOriginal=invalidarTranscripcion;
        invalidarTranscripcion=function(...args){window.__traza.push({fase:'invalidar',pista:window.App.pistaActiva,stack:new Error().stack});return invalidarOriginal(...args);};
        const transcribirOriginal=transcribir;
        transcribir=function(...args){window.__tarea=transcribirOriginal(...args);return window.__tarea;};
        document.getElementById('selPista').addEventListener('change',()=>window.__traza.push({fase:'change-pista',pista:window.App.pistaActiva}));`);
    await js('importar()');
    await js(`window.AppEditor.add();window.AppEditor.update(window.App.selectedId,'text','Original conservado');
        document.getElementById('selIdioma').value='auto';document.getElementById('selPalabras').value='0';refreshBotones();window.__traza=[];`);
    assert.equal(await js('document.getElementById("btnTraducir").disabled'), false);
    registrar('click-traducir', await js('({pista:window.App.pistaActiva,modelo:document.getElementById("selModelo").value,idioma:document.getElementById("selIdioma").value})'));
    await js('document.getElementById("btnTraducir").click();');
    // No mantener una ejecución JS remota pendiente durante la inferencia: la
    // interacción normal de usuario solo envía el clic y recibe eventos después.
    for (let i = 0; i < 2200; i++) {
        if (await js('operacionTranscripcion===null')) break;
        await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(await js('operacionTranscripcion===null'), true, 'la operación debe finalizar dentro del plazo');
    const resultado = await js(`({pistaActiva:window.App.pistaActiva,original:window.App.pistas.original.subs,traduccion:window.App.pistas.traduccion.subs,
        mensaje:document.getElementById('mensaje').textContent,progresoOculto:document.getElementById('progresoWrap').hidden,traza:window.__traza})`);
    resultado.cancelaciones = cancelaciones;
    fs.writeFileSync(path.join(temporal, 'resultado.json'), JSON.stringify(resultado, null, 2)); registrar('renderer-fin', resultado);
    assert.equal(cancelaciones, 0); assert.equal(resultado.pistaActiva, 'traduccion', resultado.mensaje);
    assert.ok(resultado.traduccion.length, resultado.mensaje); assert.match(resultado.mensaje, /Traducción lista/);
    const eventos = fs.readFileSync(path.join(temporal, 'traza.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(eventos.some((e) => e.fase === 'proceso' && e.exe === 'whisper-cli.exe' && e.args.includes('--translate')));
    assert.ok(eventos.some((e) => e.fase === 'salida' && e.codigo === 0));
    assert.equal(eventos.some((e) => e.fase === 'guardia-rechazo' || e.fase === 'abort-signal'), false);
    process.stdout.write('TRANSLATION_REAL_PASS\n'); app.quit();
}).catch((error) => { registrar('fixture-error', { mensaje: error.message }); console.error('TRANSLATION_REAL_FAIL', error); app.quit(); });

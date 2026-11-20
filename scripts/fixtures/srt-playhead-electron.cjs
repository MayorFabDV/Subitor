'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const temporal = process.env.SUBITOR_SRT_CABEZAL_TEMP;
app.setPath('userData', temporal);
app.on('browser-window-created', (_event, win) => win.hide());
let archivo = 'entrada.srt', cancelar = false;
dialog.showOpenDialog = async () => ({ canceled: cancelar, filePaths: cancelar ? [] : [path.join(temporal, archivo)] });
dialog.showSaveDialog = async (_win, opts) => ({ canceled: false,
    filePath: path.join(temporal, opts.defaultPath.endsWith('.subito') ? 'proyecto.subito' : opts.defaultPath.endsWith('.ass') ? 'salida.ass' : 'salida.srt') });
require('../../main.cjs');

app.whenReady().then(async () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win.webContents.isLoading()) await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    const js = (codigo) => win.webContents.executeJavaScript(codigo);
    for (let i = 0; i < 200; i++) {
        if (await js('!!window.App.estado && !!window.AppPreview.estilo')) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(await js('document.getElementById("selPista").disabled'), false);
    await js('importarSRT();');
    assert.equal(await js('window.App.subs.length'), 2);
    await js('window.App.current=900; document.getElementById("btnImportarSRTEnCabezal").click();');
    for (let i = 0; i < 200; i++) {
        if (await js('window.App.subs.length===4')) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(await js('window.App.subs.map(s=>s.start)'), [1, 5, 901, 905]);
    assert.equal(await js('document.querySelectorAll("#listaSubs .fila").length'), 4);
    assert.equal(await js('document.querySelectorAll(".timeline-block").length'), 4);
    assert.equal(await js('window.AppEditor.undo()'), true);
    assert.equal(await js('window.App.subs.length'), 2);
    assert.equal(await js('window.App.pistas.original.base.length'), 2);
    assert.equal(await js('window.AppEditor.redo()'), true);
    await js(`document.getElementById('selPista').value='traduccion'; document.getElementById('selPista').dispatchEvent(new Event('change')); importarSRTEnCabezal();`);
    assert.equal(await js('window.App.pistas.traduccion.subs.length'), 2);
    assert.equal(await js('window.App.pistas.original.subs.length'), 4);
    const antes = await js('JSON.stringify({pistas:window.App.pistas,seleccion:window.App.selectedId})');
    cancelar = true; await js('importarSRTEnCabezal()'); cancelar = false;
    archivo = 'invalido.srt'; await js('importarSRTEnCabezal()');
    assert.equal(await js('JSON.stringify({pistas:window.App.pistas,seleccion:window.App.selectedId})'), antes);
    assert.equal(await js('window.AppEditor.undo()'), true);
    assert.equal(await js('window.App.subs.length'), 0);
    assert.equal(await js('window.AppEditor.redo()'), true);
    await js(`document.getElementById('selPista').value='original'; document.getElementById('selPista').dispatchEvent(new Event('change')); guardarProyecto();`);
    archivo = 'proyecto.subito'; await js('abrirProyecto()');
    assert.deepEqual(await js('window.App.subs.map(s=>s.start)'), [1, 5, 901, 905]);
    assert.equal(await js('window.AppEditor.undo()'), false);
    await js('exportarSRT()'); await js('exportarASS()');
    process.stdout.write('SRT_CABEZAL_PASS\n');
    app.quit();
}).catch((error) => { console.error('SRT_CABEZAL_FAIL', error); app.quit(); });

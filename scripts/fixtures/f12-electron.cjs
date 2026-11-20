'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');

app.setPath('userData', process.env.SUBITOR_F12_USER_DATA);
app.on('browser-window-created', (_event, win) => win.hide());
const seleccion = JSON.parse(process.env.SUBITOR_F12_ARCHIVOS);
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [seleccion.shift()] });
require('../../main.cjs');

app.whenReady().then(async () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win.webContents.isLoading()) await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    const js = (codigo) => win.webContents.executeJavaScript(codigo);
    for (let i = 0; i < 200; i++) {
        if (await js('!!window.App.estado && !!window.AppPreview.estilo')) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await js('importar()');
    assert.equal(await js('!!window.App.video'), true);
    await js('abrirProyecto()');
    const sinVideo = await js(`({ video: window.App.video, referencia: window.App.videoReferencia.ruta,
        src: document.getElementById('videoPlayer').getAttribute('src'), texto: window.App.subs[0].text })`);
    assert.equal(sinVideo.video, null);
    assert.equal(sinVideo.src, null);
    assert.equal(sinVideo.texto, 'proyecto sin video');
    await js('abrirProyecto()');
    const conVideo = await js(`({ activo: !!window.App.video, src: document.getElementById('videoPlayer').src,
        texto: window.App.subs[0].text, actual: window.App.current })`);
    assert.equal(conVideo.activo, true);
    assert.match(conVideo.src, /^subitor:/);
    assert.equal(conVideo.texto, 'proyecto con video');
    assert.equal(conVideo.actual, 0);
    await js(`new Promise(resolve => { const v = document.getElementById('videoPlayer');
        if (v.readyState >= 2) resolve(); else v.addEventListener('loadeddata', resolve, {once:true}); })`);
    const antes = await js('JSON.stringify({video:window.App.video,pistas:window.App.pistas,selected:window.App.selectedId})');
    await js('abrirProyecto()');
    assert.equal(await js('JSON.stringify({video:window.App.video,pistas:window.App.pistas,selected:window.App.selectedId})'), antes);
    await js("window.AppEditor.update(1,'text','edición pendiente'); window.AppEditor.undo();");
    const antesFallo = await js(`JSON.stringify({video:window.App.video,pistas:window.App.pistas,
        textoDOM:document.querySelector('#listaSubs input.tx').value, css:document.getElementById('subTexto').style.cssText})`);
    await js(`(async () => { const render = window.AppEditor.render;
        window.AppEditor.render = function(...args) { if(window.App.subs[0].text==='fallo de aplicación') throw Error('falló render'); return render.apply(this,args); };
        try { await abrirProyecto(); } finally { window.AppEditor.render=render; } })()`);
    assert.equal(await js(`JSON.stringify({video:window.App.video,pistas:window.App.pistas,
        textoDOM:document.querySelector('#listaSubs input.tx').value, css:document.getElementById('subTexto').style.cssText})`), antesFallo);
    await js(`new Promise(resolve => { const v = document.getElementById('videoPlayer');
        v.pause(); v.addEventListener('seeked', resolve, {once:true}); v.currentTime=0.4; })`);
    await js(`(async () => { const refresh = window.AppPreview.refresh;
        window.AppPreview.refresh = function(...args) { refresh.apply(this,args); throw Error('falló preview'); };
        try { await abrirProyecto(); } finally { window.AppPreview.refresh=refresh; } })()`);
    await js(`new Promise(resolve => { const v = document.getElementById('videoPlayer');
        if (v.readyState >= 2 && Math.abs(v.currentTime-0.4)<0.01) resolve();
        else v.addEventListener('seeked', resolve, {once:true}); })`);
    assert.equal(await js('window.App.subs[0].text'), 'proyecto con video');
    assert.equal(await js('Math.abs(document.getElementById("videoPlayer").currentTime-0.4)<0.01'), true);
    assert.equal(await js('document.getElementById("videoPlayer").paused'), true);
    assert.equal(await js('window.AppEditor.redo()'), true);
    assert.equal(await js('window.App.subs[0].text'), 'edición pendiente');
    process.stdout.write('F12_PROJECT_PASS\n');
    app.quit();
}).catch((error) => { console.error('F12_PROJECT_FAIL', error); app.quit(); });

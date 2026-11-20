'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const temporal = process.env.SUBITOR_F15_TEMP;
app.setPath('userData', temporal);
app.on('browser-window-created', (_event, win) => win.hide());
let apertura = 'medio.mp4';
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(temporal, apertura)] });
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
    await js(`new Promise(resolve => { const v=document.getElementById('videoPlayer');
        if(v.readyState>=2) resolve(); else v.addEventListener('loadeddata',resolve,{once:true}); })`);
    await js(`(async()=>{document.getElementById('selModo').value='creepy'; await window.AppPreview.refrescarEstilo(true);
        window.App.pistas.original.subs=[{id:1,start:0,end:0.5,text:'A'},{id:2,start:1,end:2,text:'B'},{id:3,start:2.5,end:3.5,text:'C'}];
        window.App.pistas.traduccion.subs=[{id:1,start:0,end:3.5,text:'Traducción'}];
        window.App.subs=window.App.pistas.original.subs; window.AppEditor.render(); window.AppTimeline.render(); refreshBotones(); })()`);
    const seek = (t) => js(`new Promise(resolve=>{const v=document.getElementById('videoPlayer');
        v.addEventListener('seeked',resolve,{once:true}); window.AppPlayer.setTime(${t});})`);
    const visible = async (text) => {
        assert.deepEqual(await js(`({text:document.getElementById('subTexto').textContent, hidden:document.getElementById('videoOverlay').hidden,
            opacity:document.getElementById('subTexto').style.opacity})`), { text, hidden: false, opacity: '1' });
    };
    await seek(0.2); await visible('A'); await seek(0.8);
    assert.equal(await js('window.AppPreview._timerOcultar!==null'), true);
    await seek(1.2); await visible('B');
    await new Promise((resolve) => setTimeout(resolve, 1050)); await visible('B');
    await seek(2.2);
    await js(`document.getElementById('selPista').value='traduccion';document.getElementById('selPista').dispatchEvent(new Event('change'));`);
    await visible('Traducción'); await new Promise((resolve) => setTimeout(resolve, 1050)); await visible('Traducción');
    await seek(3.8); apertura = 'proyecto.subito'; await js('abrirProyecto()'); await visible('Proyecto B');
    await new Promise((resolve) => setTimeout(resolve, 1050)); await visible('Proyecto B');
    await js('window.App.current=5;window.AppPreview.refresh();window.AppPreview.destruir();');
    const antes = await js('document.getElementById("videoOverlay").outerHTML');
    await new Promise((resolve) => setTimeout(resolve, 1050));
    assert.equal(await js('document.getElementById("videoOverlay").outerHTML'), antes);
    process.stdout.write('F15_PREVIEW_PASS\n'); app.quit();
}).catch((error) => { console.error('F15_PREVIEW_FAIL', error); app.quit(); });

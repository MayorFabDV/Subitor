'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const temporal = process.env.SUBITOR_F16_TEMP, ffmpeg = path.resolve(__dirname, '../../resources/ffmpeg.exe');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.setPath('userData', temporal); app.on('browser-window-created', (_event, win) => win.hide());
let medio = 'horizontal.mp4';
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(temporal, medio)] });
dialog.showSaveDialog = async (_win, opts) => ({ canceled: false, filePath: path.join(temporal, opts.defaultPath.endsWith('.subito') ? 'proyecto.subito' : 'salida.ass') });
require('../../main.cjs');

// Composición, no igualdad tipográfica: contar bandas de filas con texto, y su
// orden largo/corto. Umbral de contraste 90/255; no se ignora ninguna banda.
function bandas(bitmap, w, h) {
    const resultado = []; let banda = null;
    for (let y = 0; y < h; y++) {
        let min = w, max = -1;
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            if (Math.max(bitmap[i], bitmap[i + 1], bitmap[i + 2]) > 90) { min = Math.min(min, x); max = Math.max(max, x); }
        }
        if (max >= 0) {
            if (!banda) { banda = { inicio: y, fin: y, ancho: 0 }; resultado.push(banda); }
            banda.fin = y; banda.ancho = Math.max(banda.ancho, max - min + 1);
        } else banda = null;
    }
    return resultado;
}

app.whenReady().then(async () => {
    const win = BrowserWindow.getAllWindows()[0]; win.webContents.setBackgroundThrottling(false);
    if (win.webContents.isLoading()) await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    // La captura debe proceder de un compositor visible, no de un buffer negro
    // de una ventana oculta. showInactive no roba el foco del escritorio.
    win.showInactive();
    const js = (codigo) => win.webContents.executeJavaScript(codigo);
    for (let i = 0; i < 200; i++) {
        if (await js('!!window.App.estado && !!window.AppPreview.estilo')) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await js(`Object.assign(document.querySelector('.video-wrap').style,{position:'fixed',left:'0px',top:'0px',width:'640px',height:'480px',zIndex:'100',borderRadius:'0px'});`);
    const esperarFrame = () => js(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))`);
    let casos = 0;
    for (const nombre of ['horizontal', 'vertical', 'cuatro-tres']) {
        medio = nombre + '.mp4'; await js('importar()');
        await js(`new Promise(resolve=>{const v=document.getElementById('videoPlayer');if(v.readyState>=2)resolve();else v.addEventListener('loadeddata',()=>resolve(),{once:true});})`);
        await js(`document.getElementById('videoPlayer').controls=false; window.App.current=1.5;`);
        for (const posicion of ['abajo', 'centro', 'arriba']) {
            const modo = ['normal', 'creepy', 'tutorial', 'gameplay'][casos % 4], plantilla = casos % 2 ? 'vertical' : '';
            await js(`(async()=>{document.getElementById('selModo').value=${JSON.stringify(modo)};document.getElementById('selPlantilla').value=${JSON.stringify(plantilla)};
                await window.AppPreview.refrescarEstilo(true);document.getElementById('selPosicion').value=${JSON.stringify(posicion)};
                document.getElementById('colTexto').value='#ffffff';document.getElementById('colContorno').value='#ffffff';await window.AppPreview.refrescarEstilo(false);})()`);
            for (const textos of [['MMMMMM'], ['MMMMMM\nIII'], ['MMMMMM', 'III']]) {
                const pista = casos % 2 ? 'traduccion' : 'original';
                await js(`window.App.pistas[${JSON.stringify(pista)}].subs=${JSON.stringify(textos.map((text, i) => ({ id: i + 1, start: 0, end: 4, text })))};
                    window.App.pistas[${JSON.stringify(pista)}].base=null;
                    document.getElementById('selPista').value=${JSON.stringify(pista)};document.getElementById('selPista').dispatchEvent(new Event('change'));`);
                await esperarFrame();
                await js(`document.getElementById('subTexto').getAnimations().forEach(a=>a.finish());`); await esperarFrame();
                assert.equal(await js(`getComputedStyle(document.getElementById('subTexto')).opacity`), '1', 'medir únicamente el estado estable, no el fade');
                const geometria = await js(`(()=>{const v=document.getElementById('videoPlayer'),r=v.getBoundingClientRect(),o=document.getElementById('videoOverlay').getBoundingClientRect();
                    const k=Math.min(r.width/v.videoWidth,r.height/v.videoHeight),w=v.videoWidth*k,h=v.videoHeight*k;
                    return {frame:{x:r.x+(r.width-w)/2,y:r.y+(r.height-h)/2,width:w,height:h},overlay:{x:o.x,y:o.y,width:o.width,height:o.height}};})()`);
                for (const campo of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(geometria.frame[campo] - geometria.overlay[campo]) <= 1, `${nombre}/${posicion}: ${campo} del overlay no coincide con el frame`);
                const rect = Object.fromEntries(Object.entries(geometria.frame).map(([k, v]) => [k, Math.round(v)]));
                const imagen = (await win.webContents.capturePage(rect)).resize({ width: rect.width, height: rect.height });
                const html = bandas(imagen.toBitmap(), rect.width, rect.height);
                await js('window.AppExport.ass()');
                const { stdout } = await promisify(execFile)(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${rect.width}x${rect.height}:r=2`,
                    '-vf', 'setpts=PTS+1.5/TB,ass=filename=salida.ass', '-frames:v', '1', '-pix_fmt', 'bgra', '-f', 'rawvideo', 'pipe:1'],
                { cwd: temporal, windowsHide: true, timeout: 10000, encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 });
                const real = bandas(stdout, rect.width, rect.height), cantidad = textos.length === 1 && !textos[0].includes('\n') ? 1 : 2;
                assert.equal(html.length, cantidad, `${nombre}/${posicion}: bandas HTML ${JSON.stringify(html)}`);
                assert.equal(real.length, cantidad, `${nombre}/${posicion}: bandas libass ${JSON.stringify(real)}`);
                if (cantidad === 2) assert.equal(Math.sign(html[0].ancho - html[1].ancho), Math.sign(real[0].ancho - real[1].ancho), `${nombre}/${posicion}: orden vertical distinto entre eventos/líneas`);
                casos++;
            }
        }
    }
    // Cambio del tamaño del componente sin evento resize de window.
    await js(`document.querySelector('.video-wrap').style.height='400px';`); await esperarFrame();
    assert.equal(await js(`(()=>{const v=document.getElementById('videoPlayer').getBoundingClientRect(),o=document.getElementById('videoOverlay').getBoundingClientRect();return Math.abs(v.height-o.height)<=1;})()`), true);
    const antes = await js('JSON.stringify(window.App.pistas)'); await js('guardarProyecto()');
    // Fuente que main acepta desde proyectos, pero que no está en el catálogo
    // inicial del desplegable. Debe conservarse al exportar el documento reabierto.
    const rutaProyecto = path.join(temporal, 'proyecto.subito'), proyecto = JSON.parse(fs.readFileSync(rutaProyecto, 'utf8'));
    proyecto.estilo.overrides.fuente = 'Times New Roman'; fs.writeFileSync(rutaProyecto, JSON.stringify(proyecto));
    medio = 'proyecto.subito'; await js('abrirProyecto()');
    assert.equal(await js('JSON.stringify(window.App.pistas)'), antes);
    assert.equal(await js('window.AppPreview.overrides().fuente'), 'Times New Roman');
    await js('window.AppExport.ass()');
    assert.match(fs.readFileSync(path.join(temporal, 'salida.ass'), 'utf8'), /Style: Default,Times New Roman,/);
    await js(`window.App.subs=[{id:1,start:0,end:4,text:'MMMM    III'}];window.App.pistas[window.App.pistaActiva].subs=window.App.subs;window.AppPreview.refresh();`);
    await esperarFrame();
    const espacios = await js(`(()=>{const el=document.getElementById('subTexto'),s=getComputedStyle(el),c=document.createElement('canvas').getContext('2d');
        c.font=[s.fontStyle,s.fontWeight,s.fontSize,s.fontFamily].join(' ');return {actual:el.getBoundingClientRect().width,esperado:c.measureText('MMMM    III').width};})()`);
    assert.ok(Math.abs(espacios.actual-espacios.esperado)<=1, 'los espacios interiores no deben colapsarse en CSS');
    process.stdout.write(`F16_STRUCTURE_PASS ${casos}\n`); app.quit();
}).catch((error) => { console.error('F16_STRUCTURE_FAIL', error); app.quit(); });

'use strict';
const { app, BrowserWindow, protocol, dialog, session, webContents } = require('electron');
const path = require('path');
const { servirArchivo } = require('./src/main/servir');
const procesos = require('./src/main/procesos');
const { crearValidadorEmisor } = require('./src/main/ipc-seguro');
const { crearRegistroMedios } = require('./src/main/medios');
const cierre = require('./src/main/cierre').registrarCierre({ app, procesos, dialog });

// Protocolo local para previsualizar el video importado (soporta Range/seek).
protocol.registerSchemesAsPrivileged([
    { scheme: 'subitor', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const videoMap = new Map();
let videoId = 0;
const emisoresAutorizados = new WeakSet();
const validarEmisor = crearValidadorEmisor((emisor) => emisoresAutorizados.has(emisor));
const mediosAutorizados = crearRegistroMedios();

function registrarVideo(rutaReal, emisor) {
    const id = 'v' + (++videoId);
    videoMap.set(id, { ruta: rutaReal, emisor });
    return `subitor://${id}/`;
}

// Sirve el archivo local con soporte real de Range (bytes=...) -> 206 + Content-Range.
// La lógica vive en ./src/main/servir.
function crearVentana() {
    const win = new BrowserWindow({
        width: 1380,
        height: 880,
        minWidth: 980,
        minHeight: 640,
        title: 'Subitor',
        backgroundColor: '#14161a',
        icon: path.join(__dirname, 'build', 'icon.ico'),  // ← ICONO DE LA VENTANA
        webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });
    emisoresAutorizados.add(win.webContents);
    win.on('close', (event) => {
        if (process.platform !== 'darwin' && !cierre.puedeSalir() && BrowserWindow.getAllWindows().length === 1) {
            event.preventDefault();
            app.quit();
        }
    });
    win.webContents.on('render-process-gone', () => app.quit());
    win.removeMenu();
    win.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
    return win;
}

app.whenReady().then(() => {
    if (procesos.estaCerrando()) return;
    // El protocolo también abre archivos con privilegios de main: cerrar esta
    // vía equivalente para otras ventanas, subframes o documentos navegados.
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['subitor://*/*'] }, (detalles, responder) => {
        try {
            const emisor = webContents.fromId(detalles.webContentsId);
            validarEmisor({ sender: emisor, senderFrame: detalles.frame });
            const entrada = videoMap.get(new URL(detalles.url).hostname);
            if (!entrada || entrada.emisor !== emisor) throw new Error('Medio no autorizado.');
            responder({ cancel: false });
        } catch (e) { responder({ cancel: true }); }
    });
    protocol.handle('subitor', (req) => {
        const u = new URL(req.url);
        const entrada = videoMap.get(u.hostname);
        if (!entrada) return new Response('Not found', { status: 404 });
        try {
            return servirArchivo(mediosAutorizados.resolver(entrada.emisor, entrada.ruta), req);
        } catch (e) { return new Response('Not found', { status: 404 }); }
    });

    const pathsMod = require('./src/main/paths');
    const bins = {
        whisper: pathsMod.binario('whisper-cli.exe'),
        ffmpeg: pathsMod.binario('ffmpeg.exe'),
        ffprobe: pathsMod.binario('ffprobe.exe'),
    };

    require('./src/main/ipc').register({
        validarEmisor,
        medios: mediosAutorizados,
        paths: pathsMod,
        bins,
        ffmpeg: require('./src/main/ffmpeg'),
        whisper: require('./src/main/whisper'),
        license: require('./src/main/license'),
        quota: require('./src/main/quota'),
        ass: require('./src/main/ass'),
        registrarVideo,
    });

    crearVentana();

    app.on('activate', () => {
        if (!procesos.estaCerrando() && BrowserWindow.getAllWindows().length === 0) crearVentana();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

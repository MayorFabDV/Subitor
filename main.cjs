'use strict';
const { app, BrowserWindow, protocol } = require('electron');
const path = require('path');
const { servirArchivo } = require('./src/main/servir');

// Protocolo local para previsualizar el video importado (soporta Range/seek).
protocol.registerSchemesAsPrivileged([
    { scheme: 'subitor', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const videoMap = new Map();
let videoId = 0;

function registrarVideo(rutaReal) {
    const id = 'v' + (++videoId);
    videoMap.set(id, rutaReal);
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
    win.removeMenu();
    win.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
    return win;
}

app.whenReady().then(() => {
    protocol.handle('subitor', (req) => {
        const u = new URL(req.url);
        const real = videoMap.get(u.hostname);
        if (!real) return new Response('Not found', { status: 404 });
        return servirArchivo(real, req);
    });

    const pathsMod = require('./src/main/paths');
    const bins = {
        whisper: pathsMod.binario('whisper-cli.exe'),
        ffmpeg: pathsMod.binario('ffmpeg.exe'),
        ffprobe: pathsMod.binario('ffprobe.exe'),
    };

    require('./src/main/ipc').register({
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
        if (BrowserWindow.getAllWindows().length === 0) crearVentana();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
'use strict';
const { ipcMain, dialog, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const tiempos = require('../shared/timestamps');
const { crearTrabajo } = require('./procesos');

function register(deps) {
    const { paths, bins, ffmpeg, whisper, license, quota, registrarVideo, ass } = deps;
    let trabajoActivo = null;
    const operacionesUsadas = new WeakMap();

    ipcMain.handle('subitor:import', async (event) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showOpenDialog(win, {
            title: 'Importar video o audio',
            properties: ['openFile'],
            filters: [{
                name: 'Video/Audio',
                extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'wmv', 'm4v', 'wav', 'mp3', 'm4a', 'aac', 'flac', 'ogg', 'opus'],
            }],
        });
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        const ruta = res.filePaths[0];
        const url = registrarVideo(ruta);
        const dur = ffmpeg.duracion(bins.ffprobe, ruta);
        return { ok: true, url, nombre: path.basename(ruta), ruta, duracion: dur || 0 };
    });

    ipcMain.handle('subitor:importar-srt', async (event) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showOpenDialog(win, {
            title: 'Importar subtítulos SRT',
            properties: ['openFile'],
            filters: [{
                name: 'Subtítulos SRT',
                extensions: ['srt'],
            }],
        });
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        const ruta = res.filePaths[0];
        try {
            const contenido = fs.readFileSync(ruta, 'utf8');
            const subtitulos = whisper.parsearSrt(contenido);
            return { ok: true, nombre: path.basename(ruta), ruta, subtitulos };
        } catch (e) {
            throw new Error('No se pudo leer el archivo SRT: ' + e.message);
        }
    });

    ipcMain.handle('subitor:guardar-proyecto', async (event, datos) => {
        tiempos.validarPistas(datos && datos.pistas);
        const win = BrowserWindow.fromWebContents(event.sender);
        const sugerido = (datos && datos.nombreBase) ? datos.nombreBase + '.subito' : 'proyecto.subito';
        const res = await dialog.showSaveDialog(win, {
            title: 'Guardar proyecto Subitor',
            defaultPath: sugerido,
            filters: [{ name: 'Proyecto Subitor (*.subito)', extensions: ['subito'] }],
        });
        if (res.canceled || !res.filePath) return { ok: false };
        try {
            const contenido = JSON.stringify(datos, null, 2);
            fs.writeFileSync(res.filePath, contenido, 'utf8');
            return { ok: true, ruta: res.filePath, nombre: path.basename(res.filePath) };
        } catch (e) {
            throw new Error('No se pudo guardar el proyecto: ' + e.message);
        }
    });

    ipcMain.handle('subitor:abrir-proyecto', async (event) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showOpenDialog(win, {
            title: 'Abrir proyecto Subitor',
            properties: ['openFile'],
            filters: [{ name: 'Proyecto Subitor (*.subito)', extensions: ['subito'] }],
        });
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        const ruta = res.filePaths[0];
        try {
            const raw = fs.readFileSync(ruta, 'utf8');
            const data = JSON.parse(raw);
            tiempos.validarPistas(data && data.pistas);
            let urlVideo = null;
            let durVideo = 0;
            if (data.video && data.video.ruta && fs.existsSync(data.video.ruta)) {
                urlVideo = registrarVideo(data.video.ruta);
                durVideo = ffmpeg.duracion(bins.ffprobe, data.video.ruta);
            }
            return {
                ok: true,
                ruta,
                nombre: path.basename(ruta),
                datos: data,
                videoInfo: urlVideo ? { url: urlVideo, duracion: durVideo } : null,
            };
        } catch (e) {
            throw new Error('No se pudo abrir el proyecto: ' + e.message);
        }
    });

    ipcMain.handle('subitor:get-estado', () => estadoCompleto(deps));

    ipcMain.handle('subitor:transcribe', async (event, opts = {}) => {
        if (trabajoActivo) throw new Error('Ya hay una transcripción en curso. Espera a que termine o cancélala.');
        const operacionId = typeof opts.operacionId === 'string' && opts.operacionId ? opts.operacionId : undefined;
        const videoPath = opts.ruta || opts.videoPath;
        if (!videoPath) throw Object.assign(new Error('Sin video cargado'), { codigo: 'SIN_VIDEO' });
        if (!bins.whisper) throw Object.assign(new Error('whisper-cli.exe no encontrado. Ejecuta scripts/sync-binaries.ps1'), { codigo: 'SIN_BINARIOS' });

        const modelo = paths.modelo(opts.modelo) || paths.modelo('ggml-small.bin');
        if (!modelo) throw Object.assign(new Error('No hay modelo de Whisper (.bin) en resources/models'), { codigo: 'SIN_MODELO' });

        // Guardia de traducción: con un modelo English-only (ggml-*.en.bin) whisper-cli
        // IGNORA --translate (avisa por stderr y termina con código 0). No pasamos el flag
        // y devolvemos `aviso` para no simular una traducción que no ha ocurrido.
        const traducirPedido = !!opts.traducir;
        const modeloIngles = whisper.esModeloSoloIngles(path.basename(modelo));
        const traducir = traducirPedido && !modeloIngles;
        const aviso = (traducirPedido && modeloIngles)
            ? 'El modelo elegido es solo inglés: Whisper no puede traducir. Usa uno multilingüe (ggml-small.bin).'
            : null;

        if (operacionId !== undefined) {
            const usadas = operacionesUsadas.get(event.sender) || new Set();
            if (usadas.has(operacionId)) throw new Error('El identificador de operación ya fue utilizado.');
            usadas.add(operacionId);
            operacionesUsadas.set(event.sender, usadas);
        }
        const trabajo = Object.assign(crearTrabajo(), { operacionId, emisor: event.sender });
        // Reservar antes del primer await: incluso IPC directo queda serializado.
        trabajoActivo = trabajo;
        let wav = null;
        let srtPrevisto = null;
        let srtTmp = null;
        try {
            wav = path.join(paths.dirTemp(), `audio-${trabajo.id}.wav`);
            srtPrevisto = wav.slice(0, -4) + '-sub.srt';
            trabajo.comprobar();
            await ffmpeg.extraerAudio(bins.ffmpeg, videoPath, wav, { signal: trabajo.signal });
            trabajo.comprobar();

            const premium = license.isPremium();
            // Se mantiene el consumo previo a Whisper, sin reembolso si luego falla.
            const q = quota.consumir(premium);
            if (!q.ok) {
                throw Object.assign(new Error(`Cuota diaria superada (${q.usadas}/${q.limiteDiario}). Premium desbloquea transcripciones ilimitadas.`), { codigo: 'CUOTA_DIARIA' });
            }
            trabajo.comprobar();
            const resultado = await whisper.transcribir({
                whisperExe: bins.whisper,
                modeloPath: modelo,
                audioPath: wav,
                language: opts.language || 'auto',
                maxChars: opts.maxChars || 42,
                traducir,
                signal: trabajo.signal,
                onProgress: (p) => {
                    if (trabajoActivo !== trabajo || trabajo.signal.aborted) return;
                    if (typeof event.sender.isDestroyed === 'function' && event.sender.isDestroyed()) return;
                    event.sender.send('subitor:transcribe-progress', operacionId === undefined ? p : { operacionId, progreso: p });
                },
            });
            srtTmp = resultado.srtPath;
            trabajo.comprobar();
            tiempos.validarSubtitulos(resultado.subtitulos);
            return { ok: true, subtitulos: resultado.subtitulos, srt: resultado.srtPath, cuota: q, traducido: traducir, aviso,
                ...(operacionId === undefined ? {} : { operacionId }) };
        } finally {
            for (const ruta of new Set([wav, srtPrevisto, srtTmp])) {
                if (ruta) try { fs.unlinkSync(ruta); } catch (e) {}
            }
            if (trabajoActivo === trabajo) trabajoActivo = null;
        }
    });

    // Exportar texto plano (SRT/VTT) — FREE, sin límite.
    ipcMain.handle('subitor:guardar-texto', async (event, { contenido, nombre }) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        const ext = path.extname(nombre || '').replace('.', '') || 'txt';
        if (ext.toLowerCase() === 'srt') whisper.parsearSrt(contenido);
        const res = await dialog.showSaveDialog(win, {
            title: 'Guardar subtítulos',
            defaultPath: nombre || `subtitulos.${ext}`,
            filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
        });
        if (res.canceled || !res.filePath) return { ok: false };
        fs.writeFileSync(res.filePath, contenido, 'utf8');
        return { ok: true, ruta: res.filePath };
    });

    // Exportar ASS — PREMIUM (el producto). Se valida en el proceso principal.
    ipcMain.handle('subitor:export-ass', async (event, { subs, modo, plantilla, overrides, titulo, nombre }) => {
        if (!license.isPremium()) {
            throw Object.assign(new Error('Exportar ASS requiere Premium (pago único).'), { codigo: 'ASS_REQUIERE_PREMIUM' });
        }
        // Fuente única de verdad: `ass.generar` resuelve el estilo con la MISMA función
        // que usa el preview (ass.resolverEstilo), así que export y previsualización
        // no pueden divergir. overrides = { color, colorContorno, fuente, posicion }.
        const contenido = ass.generar(subs || [], {
            modo: modo || 'normal',
            plantilla,
            overrides,
            titulo: titulo || 'Subitor',
        });

        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showSaveDialog(win, {
            title: 'Exportar ASS',
            defaultPath: nombre || 'subtitulos.ass',
            filters: [{ name: 'ASS', extensions: ['ass'] }],
        });
        if (res.canceled || !res.filePath) return { ok: false };
        fs.writeFileSync(res.filePath, contenido, 'utf8');
        return { ok: true, ruta: res.filePath };
    });

    ipcMain.handle('subitor:activar-licencia', (event, { codigo }) => {
        return license.activar(codigo);
    });

    ipcMain.handle('subitor:get-estilos', () => ass.estilos());

    // Resolver el estilo final (modo + plantilla + personalización) para el preview.
    // Misma función que usa el export: garantiza "lo que ves es lo que se exporta".
    ipcMain.handle('subitor:resolver-estilo', (_event, opts) => ass.resolverEstilo(opts || {}));

    ipcMain.handle('subitor:cancel-transcribe', (event, opts = {}) => {
        const trabajo = trabajoActivo;
        if (!trabajo) return { ok: true, enProceso: false };
        if (!opts || typeof opts.operacionId !== 'string' || !opts.operacionId ||
            trabajo.operacionId !== opts.operacionId || trabajo.emisor !== event.sender) {
            return { ok: false, enProceso: false, error: 'La cancelación no corresponde al trabajo activo.' };
        }
        trabajo.cancelar();
        return { ok: true, enProceso: true };
    });
}

function estadoCompleto(deps) {
    const { paths, bins, license, quota, whisper } = deps;
    const premium = license.isPremium();
    // `soloIngles` lo calcula el main (misma guardia esModeloSoloIngles que usa el export
    // de transcripción) para que la UI no tenga que reimplementar la regla del nombre.
    const disponibles = paths.listarModelos().map(
        (m) => Object.assign({}, m, { soloIngles: whisper.esModeloSoloIngles(m.nombre) })
    );
    const permitidos = premium ? disponibles : disponibles.filter((m) => m.nombre === 'ggml-small.bin');
    return {
        premium,
        licencia: license.leer(),
        cuota: quota.estado(),
        modelosDisponibles: disponibles,
        modelosPermitidos: permitidos,
        binariosOk: {
            whisper: !!bins.whisper,
            ffmpeg: !!bins.ffmpeg,
            ffprobe: !!bins.ffprobe,
        },
    };
}

module.exports = { register, estadoCompleto };

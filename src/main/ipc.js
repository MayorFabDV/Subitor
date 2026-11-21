'use strict';
const { ipcMain, dialog, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const tiempos = require('../shared/timestamps');
const proyectos = require('../shared/proyectos');
const { crearTrabajo, comprobarAbierto, estaCerrando } = require('./procesos');
const { validarOpcionesTranscripcion } = require('./ipc-seguro');
const { esNombreModelo } = require('./modelos');
const { crearRegistroMedios } = require('./medios');

async function prepararVideoProyecto(documento, rutaProyecto, deps) {
    if (!documento.video) return { videoInfo: null, avisoVideo: null };
    const ruta = path.resolve(path.dirname(rutaProyecto), documento.video.ruta);
    documento.video.ruta = ruta;
    const sinVideo = (motivo) => ({ videoInfo: null, avisoVideo: motivo });
    const extensiones = ['.mp4', '.mkv', '.mov', '.webm', '.avi', '.wmv', '.m4v', '.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus'];
    if (!extensiones.includes(path.extname(ruta).toLowerCase())) return sinVideo('El archivo multimedia no tiene un formato compatible.');
    try {
        if (!fs.existsSync(ruta)) return sinVideo('El archivo multimedia no se encontró.');
        if (!fs.statSync(ruta).isFile()) return sinVideo('La referencia multimedia no es un archivo.');
        fs.accessSync(ruta, fs.constants.R_OK);
    } catch (e) {
        return sinVideo('El archivo multimedia no es accesible.');
    }
    const duracion = await deps.ffmpeg.duracion(deps.bins.ffprobe, ruta);
    comprobarAbierto();
    if (!Number.isFinite(duracion) || duracion <= 0) return sinVideo('No se pudo reconocer el archivo multimedia.');
    return { videoInfo: { url: deps.registrarVideo(ruta), duracion }, avisoVideo: null };
}

function register(deps) {
    const { paths, bins, ffmpeg, whisper, license, quota, registrarVideo, ass } = deps;
    const { validarEmisor } = deps;
    if (typeof validarEmisor !== 'function') throw new Error('Falta la validación del emisor IPC.');
    const medios = deps.medios || crearRegistroMedios();
    const manejar = (canal, fn) => ipcMain.handle(canal, (event, ...args) => {
        validarEmisor(event);
        return fn(event, ...args);
    });
    const registrarMedio = (event, ruta) => {
        validarEmisor(event);
        return registrarVideo(medios.registrar(event.sender, ruta), event.sender);
    };
    let trabajoActivo = null;
    const operacionesUsadas = new WeakMap();

    manejar('subitor:import', async (event) => {
        comprobarAbierto();
        if (ffmpeg.esperarConsultas) await ffmpeg.esperarConsultas();
        validarEmisor(event);
        comprobarAbierto();
        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showOpenDialog(win, {
            title: 'Importar video o audio',
            properties: ['openFile'],
            filters: [{
                name: 'Video/Audio',
                extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'wmv', 'm4v', 'wav', 'mp3', 'm4a', 'aac', 'flac', 'ogg', 'opus'],
            }],
        });
        validarEmisor(event);
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        comprobarAbierto();
        const ruta = res.filePaths[0];
        const dur = await ffmpeg.duracion(bins.ffprobe, ruta);
        comprobarAbierto();
        const url = registrarMedio(event, ruta);
        return { ok: true, url, nombre: path.basename(ruta), ruta, duracion: dur || 0 };
    });

    manejar('subitor:importar-srt', async (event) => {
        comprobarAbierto();
        if (ffmpeg.esperarConsultas) await ffmpeg.esperarConsultas();
        validarEmisor(event);
        comprobarAbierto();
        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showOpenDialog(win, {
            title: 'Importar subtítulos SRT',
            properties: ['openFile'],
            filters: [{
                name: 'Subtítulos SRT',
                extensions: ['srt'],
            }],
        });
        validarEmisor(event);
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        comprobarAbierto();
        const ruta = res.filePaths[0];
        try {
            const contenido = fs.readFileSync(ruta, 'utf8');
            const subtitulos = whisper.parsearSrt(contenido);
            return { ok: true, nombre: path.basename(ruta), ruta, subtitulos };
        } catch (e) {
            throw new Error('No se pudo leer el archivo SRT: ' + e.message);
        }
    });

    manejar('subitor:guardar-proyecto', async (event, datos) => {
        const documento = proyectos.prepararProyecto(datos);
        const win = BrowserWindow.fromWebContents(event.sender);
        const sugerido = documento.nombreBase + '.subito';
        const res = await dialog.showSaveDialog(win, {
            title: 'Guardar proyecto Subitor',
            defaultPath: sugerido,
            filters: [{ name: 'Proyecto Subitor (*.subito)', extensions: ['subito'] }],
        });
        validarEmisor(event);
        if (res.canceled || !res.filePath) return { ok: false };
        try {
            const contenido = JSON.stringify(documento, null, 2);
            fs.writeFileSync(res.filePath, contenido, 'utf8');
            return { ok: true, ruta: res.filePath, nombre: path.basename(res.filePath) };
        } catch (e) {
            throw new Error('No se pudo guardar el proyecto: ' + e.message);
        }
    });

    manejar('subitor:abrir-proyecto', async (event) => {
        comprobarAbierto();
        if (ffmpeg.esperarConsultas) await ffmpeg.esperarConsultas();
        validarEmisor(event);
        comprobarAbierto();
        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showOpenDialog(win, {
            title: 'Abrir proyecto Subitor',
            properties: ['openFile'],
            filters: [{ name: 'Proyecto Subitor (*.subito)', extensions: ['subito'] }],
        });
        validarEmisor(event);
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        const ruta = res.filePaths[0];
        try {
            comprobarAbierto();
            const raw = fs.readFileSync(ruta, 'utf8');
            const documento = proyectos.prepararProyecto(JSON.parse(raw));
            const medio = await prepararVideoProyecto(documento, ruta, { ...deps, registrarVideo: (p) => registrarMedio(event, p) });
            validarEmisor(event);
            comprobarAbierto();
            return {
                ok: true,
                ruta,
                nombre: path.basename(ruta),
                datos: documento,
                ...medio,
            };
        } catch (e) {
            throw new Error('No se pudo abrir el proyecto: ' + e.message);
        }
    });

    manejar('subitor:get-estado', () => estadoCompleto(deps));

    manejar('subitor:transcribe', async (event, opciones) => {
        // Retener la identidad de origen, no el getter del mensaje IPC. La guardia
        // sigue comprobando el frame principal y sus URLs vigentes tras cada espera.
        event = { sender: event.sender, senderFrame: event.senderFrame };
        validarEmisor(event);
        comprobarAbierto();
        const opts = validarOpcionesTranscripcion(opciones);
        if (trabajoActivo) throw new Error('Ya hay una transcripción en curso. Espera a que termine o cancélala.');
        const { operacionId } = opts;
        if (!license.isPremium() && opts.modelo !== 'ggml-small.bin') throw new Error('El modelo solicitado requiere Premium.');
        const videoPath = medios.resolver(event.sender, opts.ruta);
        if (!bins.whisper) throw Object.assign(new Error('whisper-cli.exe no encontrado. Ejecuta scripts/sync-binaries.ps1'), { codigo: 'SIN_BINARIOS' });

        const modelo = paths.modelo(opts.modelo);
        if (!modelo) throw new Error('El modelo solicitado no está disponible.');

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
        let errorEmisor = null;
        try {
            wav = path.join(paths.dirTemp(), `audio-${trabajo.id}.wav`);
            srtPrevisto = wav.slice(0, -4) + '-sub.srt';
            trabajo.comprobar();
            await ffmpeg.extraerAudio(bins.ffmpeg, videoPath, wav, { signal: trabajo.signal });
            trabajo.comprobar();
            validarEmisor(event);
            if (paths.modelo(opts.modelo) !== modelo) throw new Error('El modelo solicitado dejó de estar disponible.');

            const premium = license.isPremium();
            if (!premium && opts.modelo !== 'ggml-small.bin') throw new Error('El modelo solicitado requiere Premium.');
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
                language: opts.language,
                maxChars: opts.maxChars,
                traducir,
                signal: trabajo.signal,
                onProgress: (p) => {
                    if (estaCerrando() || trabajoActivo !== trabajo || trabajo.signal.aborted) return;
                    try { validarEmisor(event); } catch (e) { errorEmisor = e; trabajo.cancelar(); return; }
                    if (typeof event.sender.isDestroyed === 'function' && event.sender.isDestroyed()) return;
                    event.sender.send('subitor:transcribe-progress', operacionId === undefined ? p : { operacionId, progreso: p });
                },
            });
            srtTmp = resultado.srtPath;
            trabajo.comprobar();
            validarEmisor(event);
            tiempos.validarSubtitulos(resultado.subtitulos);
            return { ok: true, subtitulos: resultado.subtitulos, srt: resultado.srtPath, cuota: q, traducido: traducir, aviso,
                ...(operacionId === undefined ? {} : { operacionId }) };
        } catch (e) {
            // El aborto nativo no debe ocultar el motivo que lo provocó.
            throw errorEmisor || e;
        } finally {
            for (const ruta of new Set([wav, srtPrevisto, srtTmp])) {
                if (ruta) try { fs.unlinkSync(ruta); } catch (e) {}
            }
            if (trabajoActivo === trabajo) trabajoActivo = null;
            trabajo.finalizar();
        }
    });

    // Exportar texto plano (SRT/VTT) — FREE, sin límite.
    manejar('subitor:guardar-texto', async (event, { contenido, nombre }) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        const ext = path.extname(nombre || '').replace('.', '') || 'txt';
        if (ext.toLowerCase() === 'srt') whisper.parsearSrt(contenido);
        const res = await dialog.showSaveDialog(win, {
            title: 'Guardar subtítulos',
            defaultPath: nombre || `subtitulos.${ext}`,
            filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
        });
        validarEmisor(event);
        if (res.canceled || !res.filePath) return { ok: false };
        fs.writeFileSync(res.filePath, contenido, 'utf8');
        return { ok: true, ruta: res.filePath };
    });

    // Exportar ASS — PREMIUM (el producto). Se valida en el proceso principal.
    manejar('subitor:export-ass', async (event, { subs, modo, plantilla, overrides, titulo, nombre }) => {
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
        validarEmisor(event);
        if (res.canceled || !res.filePath) return { ok: false };
        fs.writeFileSync(res.filePath, contenido, 'utf8');
        return { ok: true, ruta: res.filePath };
    });

    manejar('subitor:activar-licencia', (event, { codigo }) => {
        return license.activar(codigo);
    });

    manejar('subitor:get-estilos', () => ass.estilos());

    // Resolver el estilo final (modo + plantilla + personalización) para el preview.
    // Misma función que usa el export: garantiza "lo que ves es lo que se exporta".
    manejar('subitor:resolver-estilo', (_event, opts) => ass.resolverEstilo(opts || {}));

    manejar('subitor:cancel-transcribe', (event, opts = {}) => {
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
    const disponibles = paths.listarModelos().filter((m) => esNombreModelo(m.nombre)).map(
        (m) => ({ nombre: m.nombre, tamano: m.tamano, soloIngles: whisper.esModeloSoloIngles(m.nombre) })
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

'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { validarNombreModelo } = require('./modelos');

const URL_RENDERER = pathToFileURL(path.resolve(__dirname, '../renderer/index.html')).href;
const idiomas = new Set(('auto en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue').split(' '));
const campos = new Set(['ruta', 'videoPath', 'modelo', 'operacionId', 'language', 'maxChars', 'traducir']);

function crearValidadorEmisor(estaRegistrado) {
    if (typeof estaRegistrado !== 'function') throw new Error('Falta el registro de emisores IPC.');
    return (event) => {
        try {
            const emisor = event && event.sender, frame = event && event.senderFrame;
            if (emisor && frame && estaRegistrado(emisor) && !emisor.isDestroyed() &&
                frame === emisor.mainFrame && frame.url === URL_RENDERER && emisor.getURL() === URL_RENDERER) return;
        } catch (e) { /* Un frame destruido o desprendido tampoco está autorizado. */ }
        throw new Error('Solicitud IPC no autorizada.');
    };
}

function validarRutaArgumento(ruta) {
    if (typeof ruta !== 'string' || !ruta.trim() || ruta.length > 32767 || /[\0-\x1f\x7f]/.test(ruta)) {
        throw new Error('Ruta de medio inválida.');
    }
    // No aceptar protocolos FFmpeg, URLs o rutas relativas a unidades Windows.
    if (/^[a-z][a-z\d+.-]*:/i.test(ruta) && !/^[a-z]:[\\/]/i.test(ruta)) throw new Error('Ruta de medio no autorizada.');
    return ruta;
}

function validarOpcionesTranscripcion(opts) {
    if (!opts || Object.prototype.toString.call(opts) !== '[object Object]') throw new Error('Opciones de transcripción inválidas.');
    if (Object.keys(opts).some((k) => !campos.has(k))) throw new Error('Opciones de transcripción no admitidas.');
    const propio = (k) => Object.prototype.hasOwnProperty.call(opts, k);
    const modelo = propio('modelo') ? validarNombreModelo(opts.modelo) : 'ggml-small.bin';
    const ruta = validarRutaArgumento(propio('ruta') ? opts.ruta : opts.videoPath);
    if (propio('ruta') && propio('videoPath') && opts.ruta !== opts.videoPath) throw new Error('Rutas de medio contradictorias.');
    const language = propio('language') ? opts.language : 'auto';
    if (typeof language !== 'string' || !idiomas.has(language)) throw new Error('Idioma de transcripción no admitido.');
    const maxChars = propio('maxChars') ? opts.maxChars : 42;
    if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > 1000) throw new Error('Límite de caracteres de transcripción inválido.');
    const traducir = propio('traducir') ? opts.traducir : false;
    if (typeof traducir !== 'boolean') throw new Error('Opción de traducción inválida.');
    const operacionId = opts.operacionId;
    if (propio('operacionId') && (typeof operacionId !== 'string' || !operacionId.trim() || operacionId.length > 128 || /[\0-\x1f\x7f]/.test(operacionId))) {
        throw new Error('Identificador de operación inválido.');
    }
    return { modelo, ruta, language, maxChars, traducir, operacionId };
}

module.exports = { crearValidadorEmisor, validarOpcionesTranscripcion, validarRutaArgumento, URL_RENDERER };

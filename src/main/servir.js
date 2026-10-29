'use strict';
// Sirve archivos locales con soporte real de Range (bytes=...) para que el <video>
// pueda hacer seek hacia delante.
//
// Por qué es necesario: Chromium gestiona el seek de un <video> con peticiones
// Range. Si el handler responde 200 sin Content-Range (como hace net.fetch(file://)),
// Chromium no sabe a qué offset pertenecen los bytes y el adelanto se cuelga; solo
// puedes retroceder dentro de lo ya buffereado.
//
// Contrato: Range presente -> 206 + Content-Range + solo la parte pedida.
//           sin Range       -> 200 + archivo completo.

const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const MIME_POR_EXT = {
    '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo',
    '.wmv': 'video/x-ms-wmv', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
    '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
    '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
};

function mimeDe(ruta) {
    return MIME_POR_EXT[path.extname(ruta).toLowerCase()] || 'application/octet-stream';
}

// headers es un objeto con get(name) (Headers del Request). Devuelve null si no
// hay range aplicable, o { start, end } en bytes.
function rangoDesde(headers, size) {
    const rangeHdr = headers.get('range');
    if (!rangeHdr) return null;
    const m = /bytes=(\d*)-(\d*)/i.exec(rangeHdr);
    if (!m) return null;
    let start, end;
    if (m[1] === '') {
        // bytes=-500  -> los últimos 500 bytes
        start = Math.max(size - parseInt(m[2], 10), 0);
        end = size - 1;
    } else {
        start = parseInt(m[1], 10);
        end = m[2] !== '' ? parseInt(m[2], 10) : size - 1;
    }
    if (isNaN(start) || start >= size) return null;
    if (end >= size) end = size - 1;
    if (start > end) return null;
    return { start, end };
}

function servirArchivo(ruta, req) {
    let stat;
    try { stat = fs.statSync(ruta); } catch { return new Response('Not found', { status: 404 }); }
    const size = stat.size;
    const headers = {
        'Accept-Ranges': 'bytes',
        'Content-Type': mimeDe(ruta),
        'Cache-Control': 'no-store',
    };
    const rango = rangoDesde(req.headers, size);
    let status = 200;
    let stream = null;

    if (rango) {
        status = 206;
        headers['Content-Range'] = `bytes ${rango.start}-${rango.end}/${size}`;
        headers['Content-Length'] = String(rango.end - rango.start + 1);
        stream = fs.createReadStream(ruta, { start: rango.start, end: rango.end });
    } else {
        headers['Content-Length'] = String(size);
        stream = fs.createReadStream(ruta);
    }

    if (req.method === 'HEAD') return new Response(null, { status, headers });
    // toWeb() garantiza un ReadableStream WHATWG que Electron acepta siempre.
    return new Response(Readable.toWeb(stream), { status, headers });
}

module.exports = { servirArchivo, rangoDesde, mimeDe, MIME_POR_EXT };
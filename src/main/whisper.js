'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const tiempos = require('../shared/timestamps');
const { ejecutarProceso, comprobarCancelacion } = require('./procesos');

// Involucra whisper-cli (whisper.cpp) como subproceso para generar SRT.
// Args inspirados en audioService.generarSRTWhisperCpp de Loquendo.
async function transcribir({ whisperExe, modeloPath, audioPath, language = 'auto', maxChars = 42, traducir = false, onProgress, signal }) {
    const base = path.join(path.dirname(audioPath), path.basename(audioPath, path.extname(audioPath)) + '-sub');
    const srtPath = base + '.srt';
    try {
        const args = [
            '-m', modeloPath,
            '-f', audioPath,
            '-osrt',
            '-of', base,
            '-l', language,
            '-ml', String(maxChars),
            // -sow: con -ml, whisper.cpp corta por caracteres y puede partir palabras a
            // mitad (ast/illero, vier/nes). -sow fuerza el corte solo en límites de palabra,
            // así el límite de longitud no rompe palabras.
            '-sow',
            '-pp'
        ];
        // --translate: Whisper traduce al inglés el habla detectada (único destino soportado).
        if (traducir) args.push('--translate');

        const res = await ejecutarProceso(() => spawn(whisperExe, args, {
            windowsHide: true, shell: false, cwd: path.dirname(whisperExe),
        }), {
            signal,
            onStderr: (msg) => {
                const m = msg.match(/progress\s*=\s*(\d+)/i);
                if (m && onProgress) onProgress(parseInt(m[1], 10));
            },
        });
        comprobarCancelacion(signal);
        if (res.codigo !== 0 || res.senal || !fs.existsSync(srtPath)) {
            throw new Error('whisper-cli falló (código ' + res.codigo + '): ' + res.stderr.slice(-400));
        }
        const subtitulos = parsearSrt(fs.readFileSync(srtPath, 'utf8'));
        if (onProgress) onProgress(100);
        comprobarCancelacion(signal);
        return { srtPath, subtitulos };
    } catch (e) {
        try { fs.unlinkSync(srtPath); } catch (error) {}
        throw e;
    }
}

// whisper.cpp nombra los modelos English-only con el sufijo '.en' (ggml-small.en.bin);
// los multilingües no lo llevan (ggml-small.bin). Con un modelo .en, whisper-cli IGNORA
// --translate (avisa por stderr y termina con código 0), así que no hay que prometer
// traducción: es una guardia compartida por el IPC y por la UI.
function esModeloSoloIngles(nombre) {
    return /\.en\.bin$/i.test(String(nombre || '').trim());
}

// SRT -> [{ start, end, text }] con segundos en float.
function parsearSrt(texto) {
    const limpio = String(texto || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const bloques = limpio.split(/\n\s*\n/);
    const subs = [];
    for (const [indice, bloque] of bloques.entries()) {
        if (!bloque.trim()) continue;
        const lineas = bloque.trim().split('\n');
        let timeIdx = -1;
        for (let i = 0; i < Math.min(lineas.length, 3); i++) {
            if (lineas[i].includes('-->')) {
                timeIdx = i;
                break;
            }
        }
        try {
            const match = timeIdx === -1 ? null : lineas[timeIdx].match(/^\s*(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/);
            if (!match) throw new Error('Falta una línea de tiempos válida.');
            const start = tiempos.parsearTiempoSrt(match[1]);
            const end = tiempos.parsearTiempoSrt(match[2]);
            tiempos.validarIntervalo(start, end);
            subs.push({ start, end, text: lineas.slice(timeIdx + 1).join('\n').trim() });
        } catch (e) {
            throw new Error(`SRT, bloque ${indice + 1}: ${e.message}`);
        }
    }
    return subs;
}

module.exports = { transcribir, parsearSrt, esModeloSoloIngles };

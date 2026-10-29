'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// Referencia al proceso actual para poder cancelarlo desde el IPC.
// Solo hay una transcripción a la vez: el botón se bloquea durante el proceso.
let procActual = null;
let cancelado = false;

// Involucra whisper-cli (whisper.cpp) como subproceso para generar SRT.
// Args inspirados en audioService.generarSRTWhisperCpp de Loquendo.
function transcribir({ whisperExe, modeloPath, audioPath, language = 'auto', maxChars = 42, traducir = false, onProgress }) {
    return new Promise((resolve, reject) => {
        const base = path.join(path.dirname(audioPath), path.basename(audioPath, path.extname(audioPath)) + '-sub');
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

        cancelado = false;
        const srtPath = base + '.srt';
        const proc = spawn(whisperExe, args, {
            windowsHide: true,
            shell: false,
            cwd: path.dirname(whisperExe),
        });
        procActual = proc;

        let stderr = '';
        proc.stderr.on('data', (d) => {
            const msg = d.toString();
            stderr += msg;
            // Progreso en stderr, p.ej. "whisper_print_progress_callback: progress = 45%"
            const m = msg.match(/progress\s*=\s*(\d+)/i);
            if (m && onProgress) onProgress(parseInt(m[1], 10));
        });
        proc.stdout.on('data', () => {});
        proc.on('error', (e) => {
            procActual = null;
            reject(e);
        });

        proc.on('close', (code) => {
            procActual = null;
            // Cancelado: kill inmediato, limpia el SRT a medio escribir.
            if (cancelado) {
                try { fs.unlinkSync(srtPath); } catch (e) {}
                reject(new Error('Transcripción cancelada.'));
                return;
            }
            if (code === 0 && fs.existsSync(srtPath)) {
                if (onProgress) onProgress(100);
                const srt = fs.readFileSync(srtPath, 'utf8');
                const subtitulos = parsearSrt(srt);
                resolve({ srtPath, subtitulos });
            } else {
                reject(new Error('whisper-cli falló (código ' + code + '): ' + stderr.slice(-400)));
            }
        });
    });
}

// Mata el proceso de Whisper de inmediato (Windows: kill es terminación forzosa = SIGKILL).
function cancelar() {
    if (procActual) {
        cancelado = true;
        procActual.kill('SIGKILL');
        return { ok: true, enProceso: true };
    }
    return { ok: true, enProceso: false };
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
    for (const bloque of bloques) {
        const lineas = bloque.trim().split('\n');
        if (!lineas.length) continue;
        let timeIdx = -1;
        for (let i = 0; i < Math.min(lineas.length, 3); i++) {
            if (/(\d{1,2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{3})/.test(lineas[i])) {
                timeIdx = i;
                break;
            }
        }
        if (timeIdx === -1) continue;
        const match = lineas[timeIdx].match(/(\d{1,2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{3})/);
        if (!match) continue;
        const a = (t) => {
            const [h, m, s] = t.replace(',', '.').split(':').map(Number);
            return h * 3600 + m * 60 + s;
        };
        const text = lineas.slice(timeIdx + 1).join('\n').trim();
        subs.push({
            start: Math.round(a(match[1]) * 1000) / 1000,
            end: Math.round(a(match[2]) * 1000) / 1000,
            text,
        });
    }
    return subs;
}

module.exports = { transcribir, parsearSrt, cancelar, esModeloSoloIngles };
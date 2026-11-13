'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const tiempos = require('../shared/timestamps');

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
                try {
                    const srt = fs.readFileSync(srtPath, 'utf8');
                    const subtitulos = parsearSrt(srt);
                    if (onProgress) onProgress(100);
                    resolve({ srtPath, subtitulos });
                } catch (e) {
                    try { fs.unlinkSync(srtPath); } catch (error) {}
                    reject(e);
                }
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

module.exports = { transcribir, parsearSrt, cancelar, esModeloSoloIngles };

'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');

// Referencia al proceso actual de extracción para poder cancelarlo desde el IPC.
let procActual = null;
let cancelado = false;

// Extrae audio de cualquier video/audio usando ffmpeg como subproceso (no se linkea: se invoca).
function extraerAudio(ffmpegPath, entrada, salidaWav) {
    return new Promise((resolve, reject) => {
        const args = ['-y', '-i', entrada, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', salidaWav];
        cancelado = false;
        const proc = spawn(ffmpegPath, args, { windowsHide: true, shell: false });
        procActual = proc;
        let err = '';
        proc.stderr.on('data', (d) => { err += d.toString(); });
        proc.on('error', (e) => {
            procActual = null;
            reject(e);
        });
        proc.on('close', (code) => {
            procActual = null;
            if (cancelado) {
                try { fs.unlinkSync(salidaWav); } catch (e) {}
                reject(new Error('Transcripción cancelada.'));
                return;
            }
            if (code === 0 && fs.existsSync(salidaWav)) resolve(salidaWav);
            else reject(new Error('ffmpeg falló (código ' + code + '): ' + err.slice(-400)));
        });
    });
}

// Mata ffmpeg de inmediato si está extrayendo (fase previa a Whisper).
function cancelar() {
    if (procActual) {
        cancelado = true;
        procActual.kill('SIGKILL');
        return { ok: true, enProceso: true };
    }
    return { ok: true, enProceso: false };
}

// Duración en segundos vía ffprobe.
function duracion(ffprobePath, videoPath) {
    const res = spawnSync(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 8000,
    });
    if (res.error || res.status !== 0) return 0;
    const parsed = parseFloat((res.stdout || '').trim());
    return isFinite(parsed) && parsed > 0 ? parsed : 0;
}

module.exports = { extraerAudio, duracion, cancelar };
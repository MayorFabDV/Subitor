'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const { ejecutarProceso, comprobarCancelacion } = require('./procesos');
let consultaPendiente = Promise.resolve();

// Extrae audio de cualquier video/audio usando ffmpeg como subproceso (no se linkea: se invoca).
async function extraerAudio(ffmpegPath, entrada, salidaWav, { signal } = {}) {
    try {
        const args = ['-y', '-i', entrada, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', salidaWav];
        const res = await ejecutarProceso(
            () => spawn(ffmpegPath, args, { windowsHide: true, shell: false }), { signal }
        );
        comprobarCancelacion(signal);
        if (res.codigo !== 0 || res.senal || !fs.existsSync(salidaWav)) {
            throw new Error('ffmpeg falló (código ' + res.codigo + '): ' + res.stderr.slice(-400));
        }
        return salidaWav;
    } catch (e) {
        try { fs.unlinkSync(salidaWav); } catch (error) {}
        throw e;
    }
}

// Duración en segundos vía ffprobe.
function duracion(ffprobePath, videoPath) {
    // Conserva el orden que imponía spawnSync, sin bloquear los eventos de cierre.
    const consulta = consultaPendiente.then(() => consultarDuracion(ffprobePath, videoPath));
    consultaPendiente = consulta.catch(() => 0);
    return consulta;
}

async function consultarDuracion(ffprobePath, videoPath) {
    let stdout = '';
    try {
        const res = await ejecutarProceso(() => spawn(ffprobePath,
            ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath],
            { windowsHide: true, shell: false }), {
            timeoutMs: 8000,
            esperarClose: true,
            onStdout: (texto) => { stdout = (stdout + texto).slice(-256); },
        });
        if (res.codigo !== 0 || res.senal) return 0;
        const parsed = parseFloat(stdout.trim());
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch (e) {
        return 0;
    }
}

module.exports = { extraerAudio, duracion, esperarConsultas: () => consultaPendiente };

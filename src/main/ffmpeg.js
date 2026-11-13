'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const { ejecutarProceso, comprobarCancelacion } = require('./procesos');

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
    const res = spawnSync(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 8000,
    });
    if (res.error || res.status !== 0) return 0;
    const parsed = parseFloat((res.stdout || '').trim());
    return isFinite(parsed) && parsed > 0 ? parsed : 0;
}

module.exports = { extraerAudio, duracion };

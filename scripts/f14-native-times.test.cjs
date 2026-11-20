'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const ass = require('../src/main/ass');
const raiz = path.join(__dirname, '..');
const ffprobe = path.join(raiz, 'resources/ffprobe.exe'), ffmpeg = path.join(raiz, 'resources/ffmpeg.exe');
const ejecutar = promisify(execFile);
const win = process.platform === 'win32';
const contexto = vm.createContext({ window: {} });
for (const archivo of ['src/shared/timestamps.js', 'src/renderer/js/export.js']) {
    vm.runInContext(fs.readFileSync(path.join(raiz, archivo), 'utf8'), contexto);
}
const cue = (start, end) => ({ start, end, text: 'Visible' });

for (const [formato, start, end, inicio, duracion] of [
    ['srt', 0.5005, 0.5015, 501, 1],
    ['ass', 1.005, 1.015, 101, 1],
    ['srt', 3599.9995, 3600.5005, 3600000, 501],
    ['ass', 3599.995, 3600.015, 360000, 2],
    ['srt', 3600000, 3600001, 3600000000, 1000],
    ['ass', 2145598.99, 2145599.99, 214559899, 100],
    ['srt', 7730941132798.999, 7730941132799.999, 7730941132798999, 1000],
]) {
    test(`F14 FFprobe real: ${formato} ${start} → ${end} interpreta exactamente pts y duración`,
        { skip: !win || !fs.existsSync(ffprobe), timeout: 15000 }, async () => {
            const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f14-'));
            try {
                const archivo = path.join(temporal, 'tiempos.' + formato);
                fs.writeFileSync(archivo, formato === 'srt' ? contexto.window.construirSRT([cue(start, end)]) : ass.generar([cue(start, end)]));
                const { stdout } = await ejecutar(ffprobe, ['-v', 'error', '-show_packets', '-show_entries', 'packet=pts,duration:stream=time_base', '-of', 'json', archivo],
                    { windowsHide: true, timeout: 10000 });
                const datos = JSON.parse(stdout);
                assert.equal(datos.streams[0].time_base, formato === 'srt' ? '1/1000' : '1/100');
                assert.equal(datos.packets.length, 1);
                assert.equal(datos.packets[0].pts, inicio); assert.equal(datos.packets[0].duration, duracion);
            } finally { fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
        });
}

test('F14 FFprobe real: el límite de duración SRT evita el desbordamiento int32 del lector',
    { skip: !win || !fs.existsSync(ffprobe), timeout: 15000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f14-duracion-'));
        try {
            const leer = async (nombre, contenido) => {
                const archivo = path.join(temporal, nombre);
                fs.writeFileSync(archivo, contenido);
                const { stdout } = await ejecutar(ffprobe, ['-v', 'error', '-show_packets', '-show_entries', 'packet=pts,duration', '-of', 'json', archivo],
                    { windowsHide: true, timeout: 10000 });
                return JSON.parse(stdout).packets[0];
            };
            const valido = await leer('valido.srt', contexto.window.construirSRT([cue(0, 2147483.647)]));
            assert.equal(valido.duration, 2147483647);
            // Archivo de contraste escrito a mano: no sortear la protección del
            // exportador para producirlo; demuestra la limitación del lector.
            const excedido = await leer('excedido.srt', '1\n00:00:00,000 --> 596:31:23,648\nVisible\n');
            assert.ok(!Number.isFinite(excedido.duration) || excedido.duration <= 0, 'FFmpeg pierde la duración positiva al superar int32');
        } finally { fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    });

test('F14 libass real: el inicio 1.005 se reproduce como 1.01, sin adelanto binario',
    { skip: !win || !fs.existsSync(ffmpeg), timeout: 30000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f14-render-'));
        try {
            fs.writeFileSync(path.join(temporal, 'real.ass'), ass.generar([cue(1.005, 3)]));
            const referencia = ass.generar([cue(1, 3)]).replace('0:00:01.00,0:00:03.00', '0:00:01.01,0:00:03.00');
            fs.writeFileSync(path.join(temporal, 'referencia.ass'), referencia);
            const render = async (archivo, instante) => (await ejecutar(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
                '-i', 'color=c=black:s=640x360:r=1000', '-vf', `setpts=PTS+${instante}/TB,ass=filename=${archivo}`,
                '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
            { cwd: temporal, encoding: 'buffer', maxBuffer: 4 * 1024 * 1024, timeout: 10000, windowsHide: true })).stdout;
            for (const instante of [1.007, 1.22]) {
                const real = await render('real.ass', instante), esperado = await render('referencia.ass', instante);
                assert.equal(real.length, 640 * 360 * 3); assert.equal(Buffer.compare(real, esperado), 0);
                assert.equal(real.some((v) => v !== 0), instante === 1.22);
            }
        } finally { fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    });

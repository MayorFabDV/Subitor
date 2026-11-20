'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');
const raiz = path.join(__dirname, '..');
const electron = path.join(raiz, 'node_modules/electron/dist/electron.exe'), ffmpeg = path.join(raiz, 'resources/ffmpeg.exe');
const ffprobe = path.join(raiz, 'resources/ffprobe.exe');

test('F16 Electron/libass reales: frame, líneas, solapamientos, posiciones y resize sin cambiar plantillas',
    { skip: process.platform !== 'win32' || !fs.existsSync(electron) || !fs.existsSync(ffmpeg) || !fs.existsSync(ffprobe), timeout: 60000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f16-'));
        let hijo, salida = '', errores = '';
        try {
            for (const [nombre, size] of [['horizontal', '320x180'], ['vertical', '180x320'], ['cuatro-tres', '240x180']]) {
                await promisify(execFile)(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:size=${size}:rate=5`,
                    '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(temporal, nombre + '.mp4')], { windowsHide: true, timeout: 10000 });
            }
            const env = { ...process.env, SUBITOR_F16_TEMP: temporal }; delete env.ELECTRON_RUN_AS_NODE;
            hijo = spawn(electron, [path.join(__dirname, 'fixtures/f16-electron.cjs')], { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
            hijo.stdout.on('data', (d) => { salida += d; }); hijo.stderr.on('data', (d) => { errores = (errores + d).slice(-16000); });
            const timer = setTimeout(() => hijo.kill('SIGKILL'), 50000);
            let codigo; try { [codigo] = await once(hijo, 'close'); } finally { clearTimeout(timer); }
            assert.equal(codigo, 0, errores); assert.match(salida, /F16_STRUCTURE_PASS 27/, errores);
            const proyecto = JSON.parse(fs.readFileSync(path.join(temporal, 'proyecto.subito'), 'utf8'));
            assert.equal(proyecto.version, 2); assert.ok(proyecto.pistas.original.subs.length); assert.ok(proyecto.pistas.traduccion.subs.length);
        } finally {
            if (hijo && hijo.exitCode == null && hijo.signalCode == null) {
                await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(hijo.pid), '/T', '/F'],
                    { windowsHide: true, timeout: 3000 }).catch(() => {});
            }
            fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');
const raiz = path.join(__dirname, '..');
const electron = path.join(raiz, 'node_modules/electron/dist/electron.exe'), ffmpeg = path.join(raiz, 'resources/ffmpeg.exe');

test('F15 Electron real: seek durante fade, cambio de pista/proyecto y destrucción no ocultan texto vigente',
    { skip: process.platform !== 'win32' || !fs.existsSync(electron) || !fs.existsSync(ffmpeg), timeout: 30000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f15-'));
        let hijo, salida = '', errores = '';
        try {
            await promisify(execFile)(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=size=160x90:rate=10',
                '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(temporal, 'medio.mp4')], { windowsHide: true, timeout: 10000 });
            const proyecto = JSON.stringify({ version: 2, video: null, pistas: {
                original: { subs: [{ id: 1, start: 0, end: 4, text: 'Proyecto B' }], base: null }, traduccion: { subs: [], base: null },
            }, estilo: { modo: 'creepy' } });
            fs.writeFileSync(path.join(temporal, 'proyecto.subito'), proyecto);
            const env = { ...process.env, SUBITOR_F15_TEMP: temporal }; delete env.ELECTRON_RUN_AS_NODE;
            hijo = spawn(electron, [path.join(__dirname, 'fixtures/f15-electron.cjs')], { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
            hijo.stdout.on('data', (d) => { salida += d; }); hijo.stderr.on('data', (d) => { errores = (errores + d).slice(-8192); });
            const timer = setTimeout(() => hijo.kill('SIGKILL'), 22000);
            let codigo; try { [codigo] = await once(hijo, 'close'); } finally { clearTimeout(timer); }
            assert.equal(codigo, 0, errores); assert.match(salida, /F15_PREVIEW_PASS/, errores);
            assert.equal(fs.readFileSync(path.join(temporal, 'proyecto.subito'), 'utf8'), proyecto);
        } finally {
            if (hijo && hijo.exitCode == null && hijo.signalCode == null) {
                await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(hijo.pid), '/T', '/F'],
                    { windowsHide: true, timeout: 3000 }).catch(() => {});
            }
            fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

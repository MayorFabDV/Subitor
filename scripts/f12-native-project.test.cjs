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
const electron = path.join(raiz, 'node_modules/electron/dist/electron.exe');
const ffmpeg = path.join(raiz, 'resources/ffmpeg.exe');

test('F12 integración Electron real: carga sin medio, MP4 preparado y rechazo sin cambios',
    { skip: process.platform !== 'win32' || !fs.existsSync(electron) || !fs.existsSync(ffmpeg), timeout: 30000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f12-'));
        let hijo, salida = '', errores = '';
        try {
            const video = path.join(temporal, 'medio.mp4');
            await promisify(execFile)(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
                'color=size=160x90:rate=5', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video],
            { windowsHide: true, timeout: 5000 });
            const pistas = (text) => ({ original: { subs: [{ id: 1, start: 0, end: 2, text }], base: [{ id: 1, start: 0, end: 2, text }] }, traduccion: { subs: [], base: null } });
            const archivos = [video];
            for (const [nombre, text, referencia, version] of [
                ['sin-video', 'proyecto sin video', path.join(temporal, 'ausente.mp4'), 2],
                ['con-video', 'proyecto con video', video, 2], ['incompatible', 'no cargar', video, 999],
                ['fallo', 'fallo de aplicación', null, 2],
            ]) {
                const archivo = path.join(temporal, nombre + '.subito');
                fs.writeFileSync(archivo, JSON.stringify({ version, video: referencia ? { ruta: referencia, nombre: 'medio.mp4', dur: 1 } : null,
                    pistas: pistas(text), pistaActiva: 'original', limitePalabras: 0,
                    ...(nombre === 'fallo' ? { estilo: { modo: 'creepy', plantilla: 'vertical', overrides: { color: '#ff0000' } } } : {}) }));
                archivos.push(archivo);
            }
            const originales = archivos.slice(1).map((p) => fs.readFileSync(p, 'utf8'));
            const env = { ...process.env, SUBITOR_F12_USER_DATA: temporal, SUBITOR_F12_ARCHIVOS: JSON.stringify([...archivos, archivos.at(-1)]) };
            delete env.ELECTRON_RUN_AS_NODE;
            hijo = spawn(electron, [path.join(__dirname, 'fixtures/f12-electron.cjs')],
                { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
            hijo.stdout.on('data', (d) => { salida += d; });
            hijo.stderr.on('data', (d) => { errores = (errores + d).slice(-8192); });
            const timer = setTimeout(() => hijo.kill('SIGKILL'), 20000);
            let codigo;
            try { [codigo] = await once(hijo, 'close'); } finally { clearTimeout(timer); }
            assert.equal(codigo, 0, errores);
            assert.match(salida, /F12_PROJECT_PASS/, errores);
            archivos.slice(1).forEach((p, i) => assert.equal(fs.readFileSync(p, 'utf8'), originales[i]));
        } finally {
            if (hijo && hijo.exitCode == null && hijo.signalCode == null) {
                await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/taskkill.exe'),
                    ['/PID', String(hijo.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }).catch(() => {});
            }
            fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

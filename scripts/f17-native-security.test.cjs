'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { once } = require('node:events');
const raiz = path.join(__dirname, '..');
const electron = path.join(raiz, 'node_modules/electron/dist/electron.exe');
const requisitos = ['ffmpeg.exe', 'ffprobe.exe', 'whisper-cli.exe', 'models/ggml-small.bin'].map((p) => path.join(raiz, 'resources', p));

test('F17 Electron real: origen, ruta autorizada y nombre de modelo se validan antes de procesos',
    { skip: process.platform !== 'win32' || !fs.existsSync(electron) || requisitos.some((p) => !fs.existsSync(p)), timeout: 30000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f17-electron-'));
        let hijo, salida = '', errores = '';
        try {
            // WAV PCM mono propio. No se leen ni modifican archivos del usuario.
            const wav = Buffer.alloc(44 + 32000); wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
            wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24);
            wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(32000, 40);
            fs.writeFileSync(path.join(temporal, 'seleccionado.wav'), wav); fs.writeFileSync(path.join(temporal, 'no-seleccionado.wav'), wav);
            const env = { ...process.env, SUBITOR_F17_TEMP: temporal }; delete env.ELECTRON_RUN_AS_NODE;
            hijo = spawn(electron, [path.join(__dirname, 'fixtures/f17-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
            hijo.stdout.on('data', (p) => { salida += p; }); hijo.stderr.on('data', (p) => { errores = (errores + p).slice(-12000); });
            const timer = setTimeout(() => hijo.kill('SIGKILL'), 22000);
            let codigo; try { [codigo] = await once(hijo, 'close'); } finally { clearTimeout(timer); }
            assert.equal(codigo, 0, errores + '\n' + salida); assert.match(salida, /F17_SECURITY_PASS/, errores + '\n' + salida);
            assert.deepEqual(fs.readFileSync(path.join(temporal, 'seleccionado.wav')), wav);
            assert.deepEqual(fs.readFileSync(path.join(temporal, 'no-seleccionado.wav')), wav);
        } finally {
            if (hijo && hijo.exitCode == null && hijo.signalCode == null) {
                await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(hijo.pid), '/T', '/F'],
                    { windowsHide: true, timeout: 3000 }).catch(() => {});
            }
            fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

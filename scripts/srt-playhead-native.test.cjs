'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');
const electron = path.join(__dirname, '../node_modules/electron/dist/electron.exe');

test('SRT cabezal integración Electron: botón, pistas, Undo/Redo, guardar/reabrir y exportaciones reales',
    { skip: process.platform !== 'win32' || !fs.existsSync(electron), timeout: 30000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-srt-cabezal-'));
        let hijo, salida = '', errores = '';
        try {
            const entrada = '1\n00:00:01,000 --> 00:00:03,000\nprimero\n\n2\n00:00:05,000 --> 00:00:07,000\nsegundo\n';
            fs.writeFileSync(path.join(temporal, 'entrada.srt'), entrada);
            fs.writeFileSync(path.join(temporal, 'invalido.srt'), '1\n00:00:03,000 --> 00:00:01,000\ninválido\n');
            const env = { ...process.env, SUBITOR_SRT_CABEZAL_TEMP: temporal };
            delete env.ELECTRON_RUN_AS_NODE;
            hijo = spawn(electron, [path.join(__dirname, 'fixtures/srt-playhead-electron.cjs')],
                { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
            hijo.stdout.on('data', (d) => { salida += d; });
            hijo.stderr.on('data', (d) => { errores = (errores + d).slice(-8192); });
            const timer = setTimeout(() => hijo.kill('SIGKILL'), 20000);
            let codigo;
            try { [codigo] = await once(hijo, 'close'); } finally { clearTimeout(timer); }
            assert.equal(codigo, 0, errores); assert.match(salida, /SRT_CABEZAL_PASS/, errores);
            const proyecto = JSON.parse(fs.readFileSync(path.join(temporal, 'proyecto.subito'), 'utf8'));
            assert.equal(proyecto.version, 2); assert.equal(proyecto.pistas.original.subs.length, 4);
            assert.equal(proyecto.pistas.traduccion.subs.length, 2); assert.equal(proyecto.pistas.original.base, null);
            const exportado = require('../src/main/whisper').parsearSrt(fs.readFileSync(path.join(temporal, 'salida.srt'), 'utf8'));
            assert.deepEqual(exportado.map((s) => s.start), [1, 5, 901, 905]);
            assert.match(fs.readFileSync(path.join(temporal, 'salida.ass'), 'utf8'), /0:15:01\.00,0:15:03\.00/);
            assert.equal(fs.readFileSync(path.join(temporal, 'entrada.srt'), 'utf8'), entrada);
        } finally {
            if (hijo && hijo.exitCode == null && hijo.signalCode == null) {
                await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/taskkill.exe'),
                    ['/PID', String(hijo.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }).catch(() => {});
            }
            fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

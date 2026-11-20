'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const os = require('node:os');
const { once } = require('node:events');

function registroAislado() {
    const ruta = path.join(__dirname, '..', 'src/main/procesos.js');
    const context = vm.createContext({
        module: { exports: {} }, require: createRequire(ruta), AbortController, setTimeout, clearTimeout, console,
    });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
    return context.module.exports;
}

function existe(pid) {
    try { process.kill(pid, 0); return true; }
    catch (e) { if (e.code === 'ESRCH') return false; throw e; }
}

async function rescatar(hijo, descendiente) {
    for (const pid of [hijo && hijo.pid, descendiente]) {
        if (!pid || !existe(pid)) continue;
        await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/taskkill.exe'),
            ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }).catch(() => {});
    }
}

test('F10 integración Windows: cierre real de un padre Node y su descendiente confirmado',
    { skip: process.platform !== 'win32', timeout: 15000 }, async () => {
        const procesos = registroAislado();
        const trabajo = procesos.crearTrabajo();
        let hijo, descendiente;
        let listo, fallo;
        const inicio = new Promise((resolve, reject) => { listo = resolve; fallo = reject; });
        const timer = setTimeout(() => fallo(Error('El descendiente no confirmó arranque')), 4000);
        const codigo = `const {spawn}=require('child_process');const c=spawn(process.execPath,['-e',"console.log('READY '+process.pid);setInterval(()=>{},1000)"],{windowsHide:true,stdio:['ignore','pipe','ignore']});c.stdout.on('data',d=>process.stdout.write(d));setInterval(()=>{},1000);`;
        let salida = '';
        const tarea = procesos.ejecutarProceso(() => {
            hijo = spawn(process.execPath, ['-e', codigo], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
            return hijo;
        }, {
            signal: trabajo.signal,
            onStdout(texto) {
                salida += texto;
                const m = salida.match(/READY (\d+)/);
                if (m) { descendiente = Number(m[1]); listo(); }
            },
        }).then(() => ({ ok: true }), (error) => { fallo(error); return { ok: false, error }; })
            .finally(() => trabajo.finalizar());
        try {
            await inicio;
            assert.equal(existe(descendiente), true);
            const cierre = await procesos.cerrarTodo();
            assert.equal(cierre.ok, true);
            assert.equal((await tarea).ok, false);
            assert.equal(existe(hijo.pid), false);
            assert.equal(existe(descendiente), false);
        } finally {
            clearTimeout(timer);
            await rescatar(hijo, descendiente);
        }
    });

const ffmpeg = path.join(__dirname, '..', 'resources/ffmpeg.exe');
test('F10 integración Windows: FFmpeg real termina al cerrar el registro de procesos',
    { skip: process.platform !== 'win32' || !fs.existsSync(ffmpeg), timeout: 15000 }, async () => {
        const procesos = registroAislado();
        const trabajo = procesos.crearTrabajo();
        let hijo, listo, fallo;
        const inicio = new Promise((resolve, reject) => { listo = resolve; fallo = reject; });
        const timer = setTimeout(() => fallo(Error('FFmpeg no confirmó entrada')), 4000);
        const tarea = procesos.ejecutarProceso(() => {
            hijo = spawn(ffmpeg, ['-hide_banner', '-re', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '30', '-f', 'null', '-'],
                { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
            return hijo;
        }, { signal: trabajo.signal, onStderr: (texto) => { if (texto.includes('Input #0')) listo(); } })
            .then(() => ({ ok: true }), (error) => { fallo(error); return { ok: false, error }; })
            .finally(() => trabajo.finalizar());
        try {
            await inicio;
            assert.equal((await procesos.cerrarTodo()).ok, true);
            assert.equal((await tarea).ok, false);
            assert.equal(existe(hijo.pid), false);
        } finally {
            clearTimeout(timer);
            await rescatar(hijo);
        }
    });

const electron = path.join(__dirname, '..', 'node_modules/electron/dist/electron.exe');
test('F10 integración Electron real: cerrar su última ventana espera la limpieza de main.cjs',
    { skip: process.platform !== 'win32' || !fs.existsSync(electron), timeout: 20000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f10-'));
        const env = { ...process.env, SUBITOR_F10_USER_DATA: temporal, SUBITOR_F10_NODE: process.execPath };
        delete env.ELECTRON_RUN_AS_NODE;
        let appElectron, hijo;
        let salida = '', errores = '';
        try {
            appElectron = spawn(electron, [path.join(__dirname, 'fixtures/f10-electron.cjs')],
                { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
            appElectron.stdout.on('data', (datos) => {
                salida += datos;
                const m = salida.match(/F10_CHILD (\d+)/);
                if (m) hijo = Number(m[1]);
            });
            appElectron.stderr.on('data', (datos) => { errores = (errores + datos).slice(-4096); });
            const timer = setTimeout(() => { if (appElectron.exitCode == null) appElectron.kill('SIGKILL'); }, 15000);
            let codigo;
            try { [codigo] = await once(appElectron, 'close'); } finally { clearTimeout(timer); }
            assert.equal(codigo, 0, errores);
            assert.ok(hijo, `El hijo no confirmó arranque: ${salida}\n${errores}`);
            assert.match(salida, /F10_CLEAN true/);
            assert.equal(existe(hijo), false);
        } finally {
            await rescatar(appElectron, hijo);
            fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

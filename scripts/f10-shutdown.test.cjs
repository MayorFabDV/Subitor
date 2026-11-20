'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');
const raiz = path.join(__dirname, '..');
const turno = () => new Promise(setImmediate);
const evento = () => ({ impedido: false, preventDefault() { this.impedido = true; } });

async function entorno({ arbolFalla = false, arbolNoSale = false, arbolSpawnError = false } = {}) {
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    const archivos = new Map();
    const hijos = [], auxiliares = [], ventanas = [], errores = [], mensajes = [], cierres = [];
    const handlers = {}, cache = new Map();
    let pid = 100;
    let dialogos = 0;
    const terminar = (hijo, codigo = 0, senal = null) => {
        if (codigo === 0 && !senal && !hijo.auxiliar) {
            const i = hijo.args.indexOf('-of');
            if (i !== -1) archivos.set(hijo.args[i + 1] + '.srt', '1\n00:00:00,000 --> 00:00:01,000\ntexto');
            else if (!/ffprobe/.test(hijo.exe)) archivos.set(hijo.args[hijo.args.length - 1], 'wav');
        }
        hijo.exitCode = codigo;
        hijo.signalCode = senal;
        hijo.emit('exit', codigo, senal);
        hijo.emit('close', codigo, senal);
    };
    const spawn = (exe, args, opciones) => {
        if (/taskkill/i.test(exe) && arbolSpawnError) throw Error('No se pudo iniciar taskkill');
        const h = Object.assign(new EventEmitter(), {
            pid: ++pid, exe, args, opciones, exitCode: null, signalCode: null, kills: 0,
            stdout: new EventEmitter(), stderr: new EventEmitter(), auxiliar: /taskkill/i.test(exe),
        });
        h.stdout.destroy = h.stderr.destroy = () => {};
        h.kill = () => { h.kills++; return true; };
        (h.auxiliar ? auxiliares : hijos).push(h);
        if (h.auxiliar && !arbolNoSale) setImmediate(() => terminar(h, arbolFalla ? 1 : 0));
        return h;
    };
    const app = Object.assign(new EventEmitter(), { salio: false, saliendo: false, whenReady: () => Promise.resolve() });
    const cerrarVentana = (win) => {
        const e = evento();
        win.emit('close', e);
        if (!e.impedido && !win.destruida) {
            win.destruida = true;
            win.webContents.emit('destroyed');
            if (!ventanas.some((v) => !v.destruida)) app.emit('window-all-closed');
        }
        return e;
    };
    app.quit = () => {
        if (app.saliendo || app.salio) return;
        app.saliendo = true;
        const e = evento();
        app.emit('before-quit', e);
        if (!e.impedido) {
            ventanas.filter((v) => !v.destruida).forEach(cerrarVentana);
            const w = evento();
            app.emit('will-quit', w);
            if (!w.impedido && !ventanas.some((v) => !v.destruida)) app.salio = true;
        }
        app.saliendo = false;
    };
    class BrowserWindow extends EventEmitter {
        constructor() {
            super();
            this.destruida = false;
            this.webContents = Object.assign(new EventEmitter(), {
                isDestroyed: () => this.destruida,
                send: (...args) => { if (this.destruida) throw Error('ventana destruida'); mensajes.push(args); },
            });
            ventanas.push(this);
        }
        removeMenu() {}
        loadFile(ruta) {
            this.webContents.mainFrame = { url: require('node:url').pathToFileURL(ruta).href };
            this.webContents.getURL = () => this.webContents.mainFrame.url;
        }
        static getAllWindows() { return ventanas.filter((v) => !v.destruida); }
        static fromWebContents(sender) { return ventanas.find((v) => v.webContents === sender); }
    }
    const electron = {
        app, BrowserWindow,
        protocol: { registerSchemesAsPrivileged() {}, handle() {} },
        session: { defaultSession: { webRequest: { onBeforeRequest() {} } } },
        webContents: { fromId: () => undefined },
        ipcMain: { handle: (id, fn) => { handlers[id] = fn; } },
        dialog: {
            showErrorBox: (...args) => errores.push(args),
            showOpenDialog: async () => { dialogos++; return { canceled: false, filePaths: ['video.mp4'] }; },
        },
    };
    const processMock = { platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, resourcesPath: 'C:\\app' };
    function cargar(ruta) {
        if (!path.extname(ruta)) ruta += '.js';
        if (cache.has(ruta)) return cache.get(ruta).exports;
        if (ruta.endsWith(path.join('main', 'paths.js'))) return {
            binario: (nombre) => nombre, modelo: () => 'model.bin', dirTemp: () => 'C:\\virtual',
        };
        if (ruta.endsWith(path.join('main', 'license.js'))) return { isPremium: () => true };
        if (ruta.endsWith(path.join('main', 'quota.js'))) return { consumir: () => ({ ok: true }) };
        if (ruta.endsWith(path.join('main', 'servir.js'))) return { servirArchivo() {} };
        const modulo = { exports: {} };
        cache.set(ruta, modulo);
        const requerir = createRequire(ruta);
        const context = vm.createContext({
            module: modulo, __dirname: path.dirname(ruta), process: processMock, AbortController,
            setTimeout, clearTimeout, console,
            require: (id) => {
                if (id === 'electron') return electron;
                if (id === 'process') return processMock;
                if (id === 'child_process') return { spawn, spawnSync: () => ({ status: 0, stdout: '20' }) };
                if (id === 'fs') return {
                    existsSync: (p) => archivos.has(p), readFileSync: (p) => archivos.get(p),
                    unlinkSync: (p) => archivos.delete(p),
                };
                if (id.startsWith('.')) {
                    const valor = cargar(path.resolve(path.dirname(ruta), id));
                    if (id === './src/main/procesos') return { ...valor, cerrarTodo: () => {
                        const p = valor.cerrarTodo({ graciaMs: 5, plazoMs: 40 }); cierres.push(p); return p;
                    } };
                    if (id === './src/main/ipc') return { ...valor, register: (deps) => valor.register({ ...deps, medios: ipcPrueba.medios }) };
                    return valor;
                }
                return requerir(id);
            },
        });
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        return modulo.exports;
    }
    cargar(path.join(raiz, 'main.cjs'));
    await turno();
    const procesos = cargar(path.join(raiz, 'src/main/procesos.js'));
    const win = ventanas[0];
    return {
        app, win, ventanas, hijos, auxiliares, errores, mensajes, archivos, cierres, procesos, terminar,
        cerrarVentana: () => cerrarVentana(win),
        iniciar(id = 'A') {
            return handlers['subitor:transcribe'](ipcPrueba.evento(win.webContents), { ruta: 'video.mp4', operacionId: id })
                .then((valor) => ({ ok: true, valor }), (error) => ({ ok: false, error }));
        },
        cancelar: () => handlers['subitor:cancel-transcribe'](ipcPrueba.evento(win.webContents), { operacionId: 'A' }),
        importar: () => handlers['subitor:import'](ipcPrueba.evento(win.webContents)),
        importarSRT: () => handlers['subitor:importar-srt'](ipcPrueba.evento(win.webContents)),
        dialogos: () => dialogos,
    };
}

for (const fase of ['ffmpeg', 'whisper']) {
    test(`F10: cerrar la última ventana durante ${fase} espera al hijo y al finally de F09`, async () => {
        const r = await entorno();
        const tarea = r.iniciar();
        if (fase === 'whisper') { r.terminar(r.hijos[0]); await turno(); }
        const hijo = r.hijos[r.hijos.length - 1];
        r.cerrarVentana();
        assert.equal(r.app.salio, false);
        assert.equal(r.win.destruida, false);
        await turno();
        assert.equal(r.auxiliares.length, 1);
        assert.deepEqual(Array.from(r.auxiliares[0].args), ['/PID', String(hijo.pid), '/T', '/F']);
        r.terminar(hijo, null, 'SIGKILL');
        assert.equal((await tarea).ok, false);
        await turno();
        assert.equal(r.app.salio, true);
        assert.equal(r.archivos.size, 0);
    });
}

test('F10: cierre en transición no inicia Whisper', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.terminar(r.hijos[0]);
    r.app.quit();
    await turno();
    assert.equal(r.hijos.length, 1);
    await tarea;
    await turno();
    assert.equal(r.hijos.length, 1);
    assert.equal(r.app.salio, true);
});

test('F10: cerrar inmediatamente después de cancelar no duplica la cancelación individual', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    await r.cancelar();
    assert.equal(r.hijos[0].kills, 1);
    r.app.quit();
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea;
    await turno();
    assert.equal(r.hijos[0].kills, 1);
    assert.equal(r.app.salio, true);
});

test('F10: múltiples before-quit, will-quit y close comparten una limpieza', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.app.quit(); r.app.quit(); r.cerrarVentana();
    const e = evento(); r.app.emit('will-quit', e);
    assert.equal(e.impedido, true);
    await turno();
    assert.equal(r.cierres.length, 1);
    assert.equal(r.auxiliares.length, 1);
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea;
    await turno();
    assert.equal(r.app.salio, true);
});

test('F10: un hijo que no sale aborta el cierre dentro del plazo y conserva la exclusión', async () => {
    const r = await entorno({ arbolFalla: true });
    const tarea = r.iniciar();
    r.hijos[0].kill = () => { r.hijos[0].kills++; throw Error('acceso denegado'); };
    r.cerrarVentana();
    assert.equal(r.cierres.length, 1);
    const resultado = await r.cierres[0];
    await turno();
    assert.equal(resultado.ok, false);
    assert.equal(r.app.salio, false);
    assert.equal(r.win.destruida, false);
    assert.equal(r.hijos[0].exitCode, null);
    assert.equal(r.errores.length, 1);
    assert.equal((await r.iniciar('B')).ok, false);
    assert.equal(r.hijos.length, 1);
    r.terminar(r.hijos[0], 1);
    await tarea;
    r.app.quit();
    await turno();
    assert.equal(r.app.salio, true);
});

test('F10: salida natural durante la limpieza no provoca doble finalización', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.app.quit();
    r.terminar(r.hijos[0]);
    r.hijos[0].emit('close', 0);
    await turno();
    assert.equal(r.hijos.length, 1);
    await tarea;
    await turno();
    assert.equal(r.app.salio, true);
    assert.equal(r.errores.length, 0);
    assert.equal(r.hijos.length, 1);
});

test('F10: progreso tardío durante el cierre no envía datos al renderer', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.terminar(r.hijos[0]); await turno();
    r.app.quit();
    const antes = r.mensajes.length;
    r.win.destruida = true;
    assert.doesNotThrow(() => r.hijos[1].stderr.emit('data', Buffer.from('progress = 50%')));
    r.terminar(r.hijos[1], null, 'SIGKILL');
    await tarea; await turno();
    assert.equal(r.mensajes.length, antes);
    assert.equal(r.app.salio, true);
});

test('F10: main rechaza trabajos nuevos desde que comienza el cierre', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.app.quit();
    const peticionB = r.iniciar('B');
    assert.equal(r.hijos.length, 1);
    const b = await peticionB;
    assert.equal(b.ok, false);
    assert.match(b.error.message, /cerrando/i);
    assert.equal(r.hijos.length, 1);
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea; await turno();
});

test('F10: cancelar normalmente permite otro trabajo y no inicia el cierre global', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    await r.cancelar();
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea;
    assert.equal(r.app.salio, false);
    assert.equal(r.auxiliares.length, 0);
    const b = r.iniciar('B');
    r.terminar(r.hijos[1]); await turno(); r.terminar(r.hijos[2]);
    assert.equal((await b).ok, true);
});

test('F10: cerrar sin hijos sale sin herramientas de terminación', async () => {
    const r = await entorno();
    r.app.quit(); await turno();
    assert.equal(r.app.salio, true);
    assert.equal(r.auxiliares.length, 0);
});

test('F10: el registro rechaza procesos directos tras iniciar el cierre', async () => {
    const r = await entorno();
    r.app.quit(); await turno();
    let iniciado = false;
    await assert.rejects(r.procesos.ejecutarProceso(() => { iniciado = true; }));
    assert.equal(iniciado, false);
});

test('F10: FFprobe también pertenece al cierre y no bloquea el event loop', async () => {
    const r = await entorno();
    const consulta = r.importar().then((valor) => ({ ok: true, valor }), (error) => ({ ok: false, error }));
    await turno();
    assert.equal(r.hijos.length, 1);
    assert.match(r.hijos[0].exe, /ffprobe/);
    r.app.quit();
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await consulta; await turno();
    assert.equal(r.app.salio, true);
});

test('F10: caída del renderer solicita una salida coordinada', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    assert.equal(r.cierres.length, 1);
    assert.equal(r.app.salio, false);
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea; await turno();
    assert.equal(r.app.salio, true);
});

test('F10: will-quit también impide salir sin esperar la limpieza', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    const e = evento();
    r.app.emit('will-quit', e);
    assert.equal(e.impedido, true);
    assert.equal(r.app.salio, false);
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea; await turno();
    assert.equal(r.app.salio, true);
});

test('F10: taskkill que no sale se conserva como proceso pendiente, no se abandona', async () => {
    const r = await entorno({ arbolNoSale: true });
    const tarea = r.iniciar();
    r.app.quit();
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea;
    const cierre = await r.cierres[0];
    await turno();
    assert.equal(cierre.ok, false);
    assert.equal(cierre.auxiliaresPendientes, 1);
    assert.equal(r.app.salio, false);
    assert.ok(r.auxiliares[0].kills > 0);
    r.terminar(r.auxiliares[0]);
    r.app.quit(); await turno();
    assert.equal(r.app.salio, true);
});

test('F10: fallo al arrancar taskkill utiliza el hijo propio como respaldo', async () => {
    const r = await entorno({ arbolSpawnError: true });
    const tarea = r.iniciar();
    r.hijos[0].kill = () => { r.hijos[0].kills++; r.terminar(r.hijos[0], null, 'SIGKILL'); return true; };
    r.app.quit();
    await tarea; await turno();
    assert.equal(r.hijos[0].kills, 1);
    assert.equal(r.app.salio, true);
});

test('F10: kill=false no libera un hijo vivo al vencer el plazo', async () => {
    const r = await entorno({ arbolFalla: true });
    const tarea = r.iniciar();
    r.hijos[0].kill = () => { r.hijos[0].kills++; return false; };
    r.app.quit();
    assert.equal((await r.cierres[0]).ok, false);
    await turno();
    assert.equal(r.app.salio, false);
    assert.equal(r.win.destruida, false);
    assert.equal(r.hijos[0].exitCode, null);
    r.terminar(r.hijos[0], 1);
    await tarea;
    r.app.quit(); await turno();
    assert.equal(r.app.salio, true);
});

test('F10: una consulta FFprobe normal conserva su duración exacta', async () => {
    const r = await entorno();
    const consulta = r.importar();
    await turno();
    r.hijos[0].stdout.emit('data', Buffer.from('20.123456\n'));
    r.terminar(r.hijos[0]);
    assert.equal((await consulta).duracion, 20.123456);
    assert.equal(r.auxiliares.length, 0);
});

test('F10: activate no crea una nueva ventana mientras se está cerrando', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.app.quit();
    r.win.destruida = true;
    r.app.emit('activate');
    assert.equal(r.ventanas.length, 1);
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await tarea; await turno();
    assert.equal(r.app.salio, true);
});

test('F10: una terminación forzada sin eventos no ejecuta la limpieza cooperativa', async () => {
    const r = await entorno();
    const tarea = r.iniciar();
    r.app.salio = true; // Simula un fin externo que no emite before-quit ni will-quit.
    assert.equal(r.cierres.length, 0);
    assert.equal(r.hijos[0].kills, 0);
    r.terminar(r.hijos[0], 1); // Solo limpieza del proceso simulado de la prueba.
    await tarea;
});

test('F10: las consultas FFprobe conservan su orden sin ejecutarse concurrentemente', async () => {
    const r = await entorno();
    const primera = r.importar();
    const segunda = r.importar();
    await turno();
    assert.equal(r.hijos.length, 1);
    r.hijos[0].stdout.emit('data', Buffer.from('10\n'));
    r.terminar(r.hijos[0]);
    assert.equal((await primera).duracion, 10);
    await turno();
    assert.equal(r.hijos.length, 2);
    r.hijos[1].stdout.emit('data', Buffer.from('20\n'));
    r.terminar(r.hijos[1]);
    assert.equal((await segunda).duracion, 20);
});

test('F10: cerrar descarta las consultas FFprobe pendientes antes de crear más hijos', async () => {
    const r = await entorno();
    const primera = r.importar().catch((e) => e);
    const segunda = r.importar().catch((e) => e);
    await turno();
    r.app.quit();
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await Promise.all([primera, segunda]); await turno();
    assert.equal(r.hijos.length, 1);
    assert.equal(r.app.salio, true);
});

test('F10: importar SRT espera a la consulta previa sin adelantar el diálogo', async () => {
    const r = await entorno();
    r.archivos.set('video.mp4', '1\n00:00:00,000 --> 00:00:01,000\ntexto');
    const media = r.importar();
    await turno();
    const srt = r.importarSRT();
    await turno();
    assert.equal(r.dialogos(), 1);
    r.hijos[0].stdout.emit('data', Buffer.from('20\n'));
    r.terminar(r.hijos[0]);
    assert.equal((await media).ok, true);
    assert.equal((await srt).subtitulos.length, 1);
    assert.equal(r.dialogos(), 2);
});

test('F10: una importación esperando FFprobe no abre un diálogo después de iniciar el cierre', async () => {
    const r = await entorno();
    const media = r.importar().catch((e) => e);
    await turno();
    const srt = r.importarSRT().catch((e) => e);
    r.app.quit();
    r.terminar(r.hijos[0], null, 'SIGKILL');
    await Promise.all([media, srt]); await turno();
    assert.equal(r.dialogos(), 1);
    assert.equal(r.app.salio, true);
});

test('F10: FFprobe recoge stdout aunque los datos lleguen después de exit', async () => {
    const r = await entorno();
    const consulta = r.importar();
    await turno();
    const hijo = r.hijos[0];
    hijo.exitCode = 0;
    hijo.emit('exit', 0, null);
    await turno();
    hijo.stdout.emit('data', Buffer.from('21.987654\n'));
    hijo.emit('close', 0, null);
    assert.equal((await consulta).duracion, 21.987654);
});

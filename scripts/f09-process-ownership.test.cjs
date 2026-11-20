'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { EventEmitter } = require('node:events');

const raiz = path.join(__dirname, '..', 'src/main');
const esperar = () => new Promise(setImmediate);
const srtValido = '1\n00:00:00,000 --> 00:00:01,000\ntexto';

function entorno() {
    const archivos = new Map();
    const hijos = [];
    const mensajes = [];
    const handlers = {};
    const modosSpawn = [];
    const cache = new Map();
    let pid = 100;
    const emisor = { send: (...args) => mensajes.push(args), isDestroyed: () => false };
    const otroEmisor = { send() {}, isDestroyed: () => false };
    const fakeFs = {
        existsSync: (ruta) => archivos.has(ruta),
        readFileSync: (ruta) => {
            if (!archivos.has(ruta)) throw new Error('Archivo no encontrado');
            return archivos.get(ruta);
        },
        unlinkSync: (ruta) => archivos.delete(ruta),
    };
    const spawn = (exe, args, opciones) => {
        const modo = modosSpawn.shift();
        if (modo === 'throw') {
            archivos.set(args[args.length - 1], 'parcial');
            throw new Error('spawn falló');
        }
        const hijo = new EventEmitter();
        hijo.pid = modo === 'sin-pid' ? undefined : ++pid;
        hijo.exe = exe;
        hijo.args = args;
        hijo.opciones = opciones;
        hijo.exitCode = null;
        hijo.signalCode = null;
        hijo.kills = 0;
        hijo.stdout = new EventEmitter();
        hijo.stderr = new EventEmitter();
        hijo.stdout.destroy = () => {};
        hijo.stderr.destroy = () => {};
        hijo.kill = () => { hijo.kills++; return true; };
        hijos.push(hijo);
        return hijo;
    };
    function cargar(nombre) {
        const ruta = path.join(raiz, nombre);
        if (cache.has(ruta)) return cache.get(ruta).exports;
        const modulo = { exports: {} };
        cache.set(ruta, modulo);
        const requerir = createRequire(ruta);
        const context = vm.createContext({
            module: modulo, console, AbortController, __dirname: path.dirname(ruta),
            Date: { now: () => 123 },
            require: (id) => {
                if (id === 'fs') return fakeFs;
                if (id === 'child_process') return { spawn, spawnSync: () => ({ status: 0, stdout: '10' }) };
                if (id === 'electron') return { ipcMain: { handle: (canal, fn) => { handlers[canal] = fn; } } };
                if (id.startsWith('./')) return cargar(id.slice(2) + (path.extname(id) ? '' : '.js'));
                return requerir(id);
            },
        });
        vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta });
        return modulo.exports;
    }
    const ffmpeg = cargar('ffmpeg.js');
    const whisper = cargar('whisper.js');
    const ipcPrueba = require('./fixtures/ipc-autorizado.cjs').crearIpcPrueba();
    const deps = {
        validarEmisor: ipcPrueba.validarEmisor, medios: ipcPrueba.medios,
        ffmpeg, whisper,
        paths: { modelo: () => 'C:\\modelos\\small.bin', dirTemp: () => 'C:\\virtual\\subitor' },
        bins: { whisper: 'C:\\bin\\whisper-cli.exe', ffmpeg: 'C:\\bin\\ffmpeg.exe' },
        quota: { consumir: () => ({ ok: true }) }, license: { isPremium: () => true },
    };
    cargar('ipc.js').register(deps);

    function observar(promise) {
        return promise.then((valor) => ({ ok: true, valor }), (error) => ({ ok: false, error }));
    }
    function salida(hijo) {
        const indice = hijo.args.indexOf('-of');
        return indice === -1 ? hijo.args[hijo.args.length - 1] : hijo.args[indice + 1] + '.srt';
    }
    function terminar(hijo, codigo = 0, { senal = null, close = true, contenido = srtValido } = {}) {
        if (codigo === 0 && !senal) archivos.set(salida(hijo), contenido);
        hijo.exitCode = codigo;
        hijo.signalCode = senal;
        hijo.emit('exit', codigo, senal);
        if (close) hijo.emit('close', codigo, senal);
    }
    return {
        archivos, hijos, mensajes, modosSpawn, emisor, otroEmisor, deps, ffmpeg, whisper, observar, salida, terminar,
        iniciar(id = 'A', sender = emisor) {
            return observar(handlers['subitor:transcribe'](ipcPrueba.evento(sender), { ruta: 'video.mp4', operacionId: id }));
        },
        cancelar: (id, sender = emisor) => handlers['subitor:cancel-transcribe'](ipcPrueba.evento(sender), { operacionId: id }),
        async completar(peticion) {
            terminar(hijos[hijos.length - 1]);
            await esperar();
            assert.match(hijos[hijos.length - 1].exe, /whisper/);
            terminar(hijos[hijos.length - 1]);
            return peticion;
        },
    };
}

async function rechazado(peticion, patron) {
    const res = await peticion;
    assert.equal(res.ok, false);
    assert.match(res.error.message, patron);
}

test('F09: main rechaza una segunda solicitud antes de iniciar otro FFmpeg', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    const b = r.iniciar('B');
    assert.equal(r.hijos.length, 1);
    await rechazado(b, /curso|ocupad/i);
    assert.equal((await r.completar(a)).ok, true);
    assert.equal(r.archivos.size, 0);
});

test('F09: solicitudes duplicadas directas tampoco saltan la exclusión', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    const duplicada = r.iniciar('A');
    assert.equal(r.hijos.length, 1);
    await rechazado(duplicada, /curso|ocupad/i);
    await r.completar(a);
});

for (const fase of ['ffmpeg', 'whisper']) {
    test(`F09: cancelar durante ${fase} solo termina su proceso y no libera antes de la salida`, async () => {
        const r = entorno();
        const a = r.iniciar('A');
        if (fase === 'whisper') {
            r.terminar(r.hijos[0]);
            await esperar();
        }
        const actual = r.hijos[r.hijos.length - 1];
        const cantidad = r.hijos.length;
        await r.cancelar('A');
        await r.cancelar('A');
        assert.equal(actual.kills, 1);
        const b = r.iniciar('B');
        assert.equal(r.hijos.length, cantidad);
        await rechazado(b, /curso|ocupad/i);
        r.archivos.set(r.salida(actual), 'parcial');
        r.terminar(actual, null, { senal: 'SIGKILL' });
        await rechazado(a, /cancelad/i);
        assert.equal(r.archivos.size, 0);
        const nueva = r.iniciar('B');
        assert.equal(r.hijos.length, cantidad + 1);
        assert.equal((await r.completar(nueva)).ok, true);
    });
}

test('F09: cancelar entre la extracción y Whisper impide iniciar la siguiente fase', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    r.terminar(r.hijos[0]);
    await r.cancelar('A');
    await esperar();
    assert.equal(r.hijos.length, 1);
    await rechazado(a, /cancelad/i);
    assert.equal(r.archivos.size, 0);
});

test('F09: cancelar después de terminar Whisper pero antes de responder no devuelve éxito', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    r.terminar(r.hijos[0]);
    await esperar();
    r.terminar(r.hijos[1]);
    await r.cancelar('A');
    await rechazado(a, /cancelad/i);
    assert.equal(r.archivos.size, 0);
});

test('F09: una cancelación antigua no termina FFmpeg del siguiente trabajo', async () => {
    const r = entorno();
    await r.completar(r.iniciar('A'));
    const b = r.iniciar('B');
    const actual = r.hijos[2];
    await r.cancelar('A');
    assert.equal(actual.kills, 0);
    assert.equal((await r.completar(b)).ok, true);
});

test('F09: una cancelación antigua no termina Whisper del siguiente trabajo', async () => {
    const r = entorno();
    await r.completar(r.iniciar('A'));
    const b = r.iniciar('B');
    r.terminar(r.hijos[2]);
    await esperar();
    const actual = r.hijos[3];
    await r.cancelar('A');
    assert.equal(actual.kills, 0);
    r.terminar(actual);
    assert.equal((await b).ok, true);
});

for (const caso of ['otro-emisor', 'sin-id', 'id-incorrecto']) {
    test(`F09: cancelación ${caso} no afecta al propietario activo`, async () => {
        const r = entorno();
        const a = r.iniciar('A');
        await r.cancelar(caso === 'sin-id' ? undefined : caso === 'id-incorrecto' ? 'B' : 'A',
            caso === 'otro-emisor' ? r.otroEmisor : r.emisor);
        assert.equal(r.hijos[0].kills, 0);
        assert.equal((await r.completar(a)).ok, true);
    });
}

test('F09: un ID ya aceptado no se reutiliza al terminar el trabajo', async () => {
    const r = entorno();
    await r.completar(r.iniciar('A'));
    const repetida = r.iniciar('A');
    assert.equal(r.hijos.length, 2);
    await rechazado(repetida, /utilizad|repetid/i);
});

test('F09: callbacks tardíos de un hijo finalizado no borran ni cancelan al siguiente', async () => {
    const r = entorno();
    await r.completar(r.iniciar('A'));
    const viejo = r.hijos[0];
    const b = r.iniciar('B');
    viejo.emit('close', 0);
    viejo.emit('error', new Error('error tardío A'));
    await r.cancelar('B');
    assert.equal(r.hijos[2].kills, 1);
    r.terminar(r.hijos[2], null, { senal: 'SIGKILL' });
    await rechazado(b, /cancelad/i);
});

test('F09: los temporales son únicos incluso con el mismo Date.now', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    const wavA = r.salida(r.hijos[0]);
    await r.completar(a);
    const b = r.iniciar('B');
    const wavB = r.salida(r.hijos[2]);
    assert.notEqual(wavA, wavB);
    r.archivos.set(wavB, 'en uso B');
    r.hijos[0].emit('close', 1);
    assert.equal(r.archivos.get(wavB), 'en uso B');
    await r.completar(b);
    assert.equal(r.archivos.size, 0);
});

for (const fallo of ['spawn-throw', 'spawn-error', 'ffmpeg-error', 'whisper-error', 'srt-invalido', 'cuota-error']) {
    test(`F09: ${fallo} libera el trabajo y limpia solo sus temporales`, async () => {
        const r = entorno();
        r.archivos.set('C:\\virtual\\ajeno.wav', 'no borrar');
        if (fallo === 'spawn-throw') r.modosSpawn.push('throw');
        if (fallo === 'spawn-error') r.modosSpawn.push('sin-pid');
        if (fallo === 'cuota-error') r.deps.quota.consumir = () => { throw new Error('cuota falló'); };
        const a = r.iniciar('A');
        if (fallo === 'spawn-error') r.hijos[0].emit('error', new Error('no arrancó'));
        if (fallo === 'ffmpeg-error') {
            r.archivos.set(r.salida(r.hijos[0]), 'parcial');
            r.terminar(r.hijos[0], 1);
        }
        if (['whisper-error', 'srt-invalido', 'cuota-error'].includes(fallo)) {
            r.terminar(r.hijos[0]);
            await esperar();
            if (fallo !== 'cuota-error') {
                r.archivos.set(r.salida(r.hijos[1]), 'parcial');
                r.terminar(r.hijos[1], fallo === 'whisper-error' ? 1 : 0, {
                    contenido: '1\n00:00:02,000 --> 00:00:01,000\ninválido',
                });
            }
        }
        await rechazado(a, /fall|arranc|posterior|SRT/i);
        assert.deepEqual([...r.archivos.keys()], ['C:\\virtual\\ajeno.wav']);
        r.deps.quota.consumir = () => ({ ok: true });
        assert.equal((await r.completar(r.iniciar('B'))).ok, true);
        assert.deepEqual([...r.archivos.keys()], ['C:\\virtual\\ajeno.wav']);
    });
}

test('F09: un error con proceso vivo solicita terminarlo y conserva la exclusión hasta exit', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    r.hijos[0].emit('error', new Error('fallo con PID'));
    assert.equal(r.hijos[0].kills, 1);
    const b = r.iniciar('B');
    assert.equal(r.hijos.length, 1);
    await rechazado(b, /curso|ocupad/i);
    r.terminar(r.hijos[0], 1);
    await rechazado(a, /fallo con PID/);
    assert.equal((await r.completar(r.iniciar('B'))).ok, true);
});

test('F09: exit sin close libera las fases sin esperar pipes obsoletos', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    r.terminar(r.hijos[0], 0, { close: false });
    await esperar();
    assert.equal(r.hijos.length, 2);
    r.terminar(r.hijos[1], 0, { close: false });
    assert.equal((await a).ok, true);
    const b = r.iniciar('B');
    assert.equal(r.hijos.length, 3);
    await r.completar(b);
});

test('F09: progreso tardío de A no se publica durante B y se conserva la correlación F08', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    r.terminar(r.hijos[0]);
    await esperar();
    const viejo = r.hijos[1];
    viejo.stderr.emit('data', Buffer.from('progress = 25%'));
    assert.equal(r.mensajes[0][1].operacionId, 'A');
    r.terminar(viejo);
    await a;
    const cantidad = r.mensajes.length;
    const b = r.iniciar('B');
    viejo.stderr.emit('data', Buffer.from('progress = 99%'));
    assert.equal(r.mensajes.length, cantidad);
    await r.completar(b);
});

for (const modulo of ['ffmpeg', 'whisper']) {
    test(`F09: ${modulo} mantiene procesos locales incluso fuera del orquestador`, async () => {
        const r = entorno();
        const controlA = new AbortController();
        const controlB = new AbortController();
        const iniciar = (nombre, signal) => r.observar(modulo === 'ffmpeg'
            ? r.ffmpeg.extraerAudio('ffmpeg.exe', 'entrada.mp4', `${nombre}.wav`, { signal })
            : r.whisper.transcribir({ whisperExe: 'whisper.exe', modeloPath: 'm.bin', audioPath: `${nombre}.wav`, signal }));
        const a = iniciar('A', controlA.signal);
        const b = iniciar('B', controlB.signal);
        controlA.abort();
        assert.equal(r.hijos[0].kills, 1);
        assert.equal(r.hijos[1].kills, 0);
        r.terminar(r.hijos[0], null, { senal: 'SIGKILL' });
        await rechazado(a, /cancelad/i);
        r.hijos[0].emit('close', 1);
        r.hijos[0].emit('error', new Error('tardío'));
        controlB.abort();
        assert.equal(r.hijos[1].kills, 1);
        r.terminar(r.hijos[1], null, { senal: 'SIGKILL' });
        await rechazado(b, /cancelad/i);
    });

    test(`F09: ${modulo} no crea un proceso con una señal ya cancelada`, async () => {
        const r = entorno();
        const control = new AbortController();
        control.abort();
        const a = r.observar(modulo === 'ffmpeg'
            ? r.ffmpeg.extraerAudio('ffmpeg.exe', 'entrada', 'A.wav', { signal: control.signal })
            : r.whisper.transcribir({ whisperExe: 'whisper.exe', modeloPath: 'm.bin', audioPath: 'A.wav', signal: control.signal }));
        assert.equal(r.hijos.length, 0);
        await rechazado(a, /cancelad/i);
    });
}

test('F09: preload envía el ID a cancelar, sin exponer una cancelación global en la UI', () => {
    const llamadas = [];
    let api;
    const context = vm.createContext({ require: () => ({
        contextBridge: { exposeInMainWorld: (_nombre, valor) => { api = valor; } },
        ipcRenderer: { invoke: (...args) => llamadas.push(args) },
    }) });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'preload.cjs'), 'utf8'), context);
    api.cancelarTranscripcion('A');
    assert.equal(llamadas[0][0], 'subitor:cancel-transcribe');
    assert.equal(llamadas[0][1].operacionId, 'A');
});

for (const fallo of ['false', 'throw']) {
    test(`F09: kill=${fallo} no permite otro proceso mientras el hijo siga vivo`, async () => {
        const r = entorno();
        const a = r.iniciar('A');
        r.hijos[0].kill = () => {
            r.hijos[0].kills++;
            if (fallo === 'throw') throw new Error('No se pudo señalizar el proceso');
            return false;
        };
        await assert.doesNotReject(Promise.resolve(r.cancelar('A')));
        const b = r.iniciar('B');
        assert.equal(r.hijos.length, 1);
        await rechazado(b, /curso|ocupad/i);
        r.terminar(r.hijos[0], 1);
        await rechazado(a, /cancelad/i);
        assert.equal((await r.completar(r.iniciar('B'))).ok, true);
    });
}

for (const modulo of ['ffmpeg', 'whisper']) {
    test(`F09: ${modulo} no señala un PID cuya salida ya está confirmada`, async () => {
        const r = entorno();
        const control = new AbortController();
        const a = r.observar(modulo === 'ffmpeg'
            ? r.ffmpeg.extraerAudio('ffmpeg.exe', 'entrada', 'A.wav', { signal: control.signal })
            : r.whisper.transcribir({ whisperExe: 'whisper.exe', modeloPath: 'm.bin', audioPath: 'A.wav', signal: control.signal }));
        r.hijos[0].exitCode = 0;
        control.abort();
        assert.equal(r.hijos[0].kills, 0);
        await rechazado(a, /cancelad/i);
    });
}

test('F09: un callback de progreso que falla termina su propio hijo sin liberar antes de exit', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    r.terminar(r.hijos[0]);
    await esperar();
    const whisper = r.hijos[1];
    r.emisor.send = () => { throw new Error('falló enviar progreso'); };
    assert.doesNotThrow(() => whisper.stderr.emit('data', Buffer.from('progress = 25%')));
    assert.equal(whisper.kills, 1);
    const b = r.iniciar('B');
    assert.equal(r.hijos.length, 2);
    await rechazado(b, /curso|ocupad/i);
    r.terminar(whisper, 1);
    await rechazado(a, /falló enviar progreso/);
    r.emisor.send = (...args) => r.mensajes.push(args);
    assert.equal((await r.completar(r.iniciar('B'))).ok, true);
});

test('F09: un error cerrando un stream no deja pendiente una operación ya terminada', async () => {
    const r = entorno();
    const a = r.iniciar('A');
    r.hijos[0].stdout.destroy = () => { throw new Error('falló cerrar stream'); };
    assert.doesNotThrow(() => r.terminar(r.hijos[0]));
    await rechazado(a, /falló cerrar stream/);
    assert.equal((await r.completar(r.iniciar('B'))).ok, true);
});

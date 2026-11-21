'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const raiz = path.join(__dirname, '..');
const urlUI = pathToFileURL(path.join(raiz, 'src/renderer/index.html')).href;
const turno = () => new Promise(setImmediate);
function diferida() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

function rutas(t, { overrideFs = {} } = {}) {
    const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f17-rutas-'));
    t.after(() => fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
    const recursos = path.join(temporal, 'aplicación 日本', 'resources'), modelos = path.join(recursos, 'models');
    fs.mkdirSync(modelos, { recursive: true });
    fs.writeFileSync(path.join(modelos, 'ggml-small.bin'), 'Modelo ficticio: nunca se ejecuta con Whisper.');
    fs.writeFileSync(path.join(recursos, 'fuera.bin'), 'centinela fuera de modelos');
    const accesos = [], fakeFs = { ...fs, ...overrideFs };
    for (const nombre of ['existsSync', 'lstatSync', 'statSync', 'realpathSync', 'accessSync', 'readdirSync']) {
        const fn = fakeFs[nombre]; fakeFs[nombre] = (...args) => { accesos.push([nombre, ...args]); return fn(...args); };
    }
    const archivo = path.join(raiz, 'src/main/paths.js'), requerir = createRequire(archivo);
    const contexto = vm.createContext({ module: { exports: {} }, __dirname: path.dirname(archivo),
        process: { resourcesPath: path.dirname(recursos) }, require: (id) => id === 'fs' ? fakeFs : id === 'electron' ? { app: { isPackaged: true } } : requerir(id) });
    vm.runInContext(fs.readFileSync(archivo, 'utf8'), contexto, { filename: archivo });
    return { paths: contexto.module.exports, recursos, modelos, temporal, accesos };
}

for (const nombre of ['ggml-small.bin', 'ggml-small.en.bin', 'ggml-base.bin', 'ggml-small-q5_0.bin', 'ggml-large-v3-turbo.bin']) {
    test(`F17 rutas: modelo reconocido ${nombre}, dentro de una ruta Unicode, sigue funcionando`, (t) => {
        const r = rutas(t); fs.writeFileSync(path.join(r.modelos, nombre), 'modelo ficticio');
        assert.equal(r.paths.modelo(nombre), fs.realpathSync(path.join(r.modelos, nombre)));
        assert.ok(r.paths.listarModelos().some((m) => m.nombre === nombre));
    });
}

for (const nombre of ['../fuera.bin', '..\\fuera.bin', 'sub/../ggml-small.bin', 'sub\\..\\ggml-small.bin',
    '/etc/passwd', 'C:\\Windows\\win.ini', 'C:/Windows/win.ini', '\\\\servidor\\modelos\\ggml-small.bin',
    '\\\\?\\C:\\privado\\ggml-small.bin', 'ggml-small.bin:stream', '%2e%2e%2ffuera.bin', 'ggml-small.bin\0extra',
    'ggml-pequeño.bin', '．．/ggml-small.bin', 'desconocido.bin', '', null, undefined, 42, {}, [], 'x'.repeat(4096)]) {
    test(`F17 rutas: rechaza identificador ${JSON.stringify(nombre)?.slice(0, 75)} antes de consultar fs`, (t) => {
        const r = rutas(t); r.accesos.length = 0;
        assert.throws(() => r.paths.modelo(nombre), /modelo|identificador/i);
        assert.equal(r.accesos.length, 0, 'un identificador inválido no debe convertirse en ruta');
        assert.equal(fs.readFileSync(path.join(r.recursos, 'fuera.bin'), 'utf8'), 'centinela fuera de modelos');
    });
}

test('F17 rutas: un archivo desconocido o un directorio .bin no entran en el catálogo', (t) => {
    const r = rutas(t); fs.writeFileSync(path.join(r.modelos, 'desconocido.bin'), 'no autorizado');
    fs.mkdirSync(path.join(r.modelos, 'ggml-base.bin'));
    assert.deepEqual(Array.from(r.paths.listarModelos(), (m) => m.nombre), ['ggml-small.bin']);
});

test('F17 rutas: una ruta canónica fuera del directorio se rechaza aunque lstat parezca un archivo', (t) => {
    let exterior;
    const r = rutas(t, { overrideFs: { realpathSync: (p) => String(p).endsWith('ggml-small.bin') ? exterior : fs.realpathSync(p) } });
    exterior = path.join(r.recursos, 'fuera.bin');
    assert.throws(() => r.paths.modelo('ggml-small.bin'), /modelo|autorizad/i);
    assert.deepEqual(Array.from(r.paths.listarModelos()), []);
});

test('F17 rutas: no filtra una ruta privada en errores de acceso', (t) => {
    const r = rutas(t, { overrideFs: { accessSync() { throw Error('EACCES C:\\Usuarios\\Privado\\secreto.bin'); } } });
    assert.throws(() => r.paths.modelo('ggml-small.bin'), (e) => /modelo/i.test(e.message) && !/Privado|EACCES|secreto/.test(e.message));
    assert.deepEqual(Array.from(r.paths.listarModelos()), []);
});

test('F17 rutas: un modelo que lstat identifica como enlace no se admite aunque el destino esté dentro', (t) => {
    const r = rutas(t, { overrideFs: { lstatSync(p) {
        if (String(p).endsWith('ggml-small.bin')) return { isFile: () => true, isSymbolicLink: () => true };
        return fs.lstatSync(p);
    } } });
    assert.throws(() => r.paths.modelo('ggml-small.bin'), /modelo.*autorizad/i);
    assert.deepEqual(Array.from(r.paths.listarModelos()), []);
});

test('F17 rutas Windows: una junction que sustituye models no autoriza archivos externos', { skip: process.platform !== 'win32' }, (t) => {
    const r = rutas(t), externo = path.join(r.temporal, 'externo'), respaldo = path.join(r.recursos, 'respaldo-modelos');
    fs.mkdirSync(externo); fs.writeFileSync(path.join(externo, 'ggml-small.bin'), 'centinela externo');
    fs.renameSync(r.modelos, respaldo); fs.symlinkSync(externo, r.modelos, 'junction');
    try {
        assert.throws(() => r.paths.modelo('ggml-small.bin'), /modelo|autorizad/i);
        assert.deepEqual(Array.from(r.paths.listarModelos()), []);
        assert.equal(fs.readFileSync(path.join(externo, 'ggml-small.bin'), 'utf8'), 'centinela externo');
    } finally { fs.unlinkSync(r.modelos); fs.renameSync(respaldo, r.modelos); }
});

function ipc() {
    const handlers = {}, archivos = new Map(), llamadas = [], mensajes = [], mediosPermitidos = new WeakMap();
    const frame = { url: urlUI }, emisor = { mainFrame: frame, getURL: () => frame.url, isDestroyed: () => false, send: (...p) => mensajes.push(p) };
    const evento = { sender: emisor, senderFrame: frame };
    let premium = true, modeloDisponible = true, extraer = async () => {}, transcribir = async (opts) => ({
        srtPath: opts.audioPath.slice(0, -4) + '-sub.srt', subtitulos: [{ start: 0, end: 1, text: 'resultado' }],
    });
    const permiso = require('../src/main/ipc-seguro').crearValidadorEmisor((sender) => sender === emisor);
    const medios = {
        registrar(sender, ruta) { let mapa = mediosPermitidos.get(sender); if (!mapa) { mapa = new Map(); mediosPermitidos.set(sender, mapa); } mapa.set(ruta, ruta); return ruta; },
        resolver(sender, ruta) { const real = mediosPermitidos.get(sender)?.get(ruta); if (!real) throw Error('Medio no autorizado.'); return real; },
    };
    medios.registrar(emisor, 'C:\\seleccionado\\video.wav');
    const ruta = path.join(raiz, 'src/main/ipc.js'), requerir = createRequire(ruta);
    const deps = { validarEmisor: permiso, medios,
        bins: { whisper: 'whisper-cli.exe', ffmpeg: 'ffmpeg.exe', ffprobe: 'ffprobe.exe' },
        paths: { modelo: (nombre) => { llamadas.push(['modelo', nombre]); return modeloDisponible ? path.resolve('C:\\modelos', nombre || 'ggml-small.bin') : null; },
            dirTemp: () => { llamadas.push(['temp']); return 'C:\\temporal'; }, listarModelos: () => [{ nombre: 'ggml-small.bin', ruta: 'C:\\privado\\ggml-small.bin', tamano: 10 }] },
        license: { isPremium: () => premium, leer: () => ({}), activar: () => { llamadas.push(['licencia']); return { ok: true }; } },
        quota: { estado: () => ({}), consumir: () => { llamadas.push(['cuota']); return { ok: true }; } },
        ffmpeg: { duracion: async () => 1, extraerAudio: async (...args) => { llamadas.push(['ffmpeg', ...args]); await extraer(...args); } },
        whisper: { parsearSrt: require('../src/main/whisper').parsearSrt, esModeloSoloIngles: require('../src/main/whisper').esModeloSoloIngles,
            transcribir: async (opts) => { llamadas.push(['whisper', opts]); return transcribir(opts); } },
        ass: require('../src/main/ass'), registrarVideo: () => 'subitor://test/',
    };
    const electron = { ipcMain: { handle: (id, fn) => { handlers[id] = fn; } }, BrowserWindow: { fromWebContents: () => null },
        dialog: { showOpenDialog: async () => { llamadas.push(['dialogo']); return { canceled: true }; },
            showSaveDialog: async () => { llamadas.push(['dialogo']); return { canceled: true }; } } };
    const context = vm.createContext({ module: { exports: {} }, console, require: (id) => id === 'electron' ? electron : id === 'fs' ? {
        unlinkSync: (p) => { llamadas.push(['limpiar', p]); archivos.delete(p); }, writeFileSync: (p, texto) => archivos.set(p, texto),
    } : requerir(id) });
    vm.runInContext(fs.readFileSync(ruta, 'utf8'), context, { filename: ruta }); context.module.exports.register(deps);
    const ejecutar = (id, datos, e = evento) => Promise.resolve().then(() => handlers[`subitor:${id}`](e, datos));
    return { deps, evento, frame, emisor, handlers, llamadas, mensajes, medios, archivos, ejecutar,
        opciones: (extra = {}) => ({ ruta: 'C:\\seleccionado\\video.wav', modelo: 'ggml-small.bin', operacionId: 'A', ...extra }),
        premium: (v) => { premium = v; }, modeloDisponible: (v) => { modeloDisponible = v; },
        extraer: (fn) => { extraer = fn; }, whisper: (fn) => { transcribir = fn; } };
}

for (const modelo of ['../ffmpeg.exe', '..\\fuera.bin', 'C:\\Windows\\win.ini', 'desconocido.bin', 'ggml-日本.bin', '', null, undefined, 42, {}, 'x'.repeat(4096)]) {
    test(`F17 IPC: modelo ${JSON.stringify(modelo)?.slice(0, 70)} se rechaza sin trabajo, cuota ni proceso`, async () => {
        const r = ipc(); await assert.rejects(r.ejecutar('transcribe', r.opciones({ modelo })), /modelo|identificador/i);
        assert.equal(r.llamadas.length, 0); assert.equal(r.mensajes.length, 0);
    });
}

for (const extra of [null, [], 'opciones', { language: '-of' }, { language: {} }, { maxChars: '-of' }, { maxChars: -1 }, { maxChars: Infinity },
    { maxChars: 1.5 }, { traducir: 'false' }, { operacionId: '' }, { operacionId: 'x'.repeat(1000) }, { whisperExe: 'otro.exe' }, { ruta: {} }]) {
    test(`F17 IPC: valida tipos y opciones nativas ${JSON.stringify(extra)?.slice(0, 75)}`, async () => {
        const r = ipc(), opts = extra && !Array.isArray(extra) && typeof extra === 'object' ? r.opciones(extra) : extra;
        await assert.rejects(r.ejecutar('transcribe', opts)); assert.equal(r.llamadas.length, 0);
    });
}

test('F17 IPC: un modelo reconocido ausente no se sustituye silenciosamente por small', async () => {
    const r = ipc(); r.deps.paths.modelo = (n) => { r.llamadas.push(['modelo', n]); return n === 'ggml-small.bin' ? 'small.bin' : null; };
    await assert.rejects(r.ejecutar('transcribe', r.opciones({ modelo: 'ggml-medium.bin' })), /modelo/i);
    assert.equal(r.llamadas.some(([n]) => ['ffmpeg', 'whisper', 'cuota', 'temp'].includes(n)), false);
});

test('F17 IPC: los modelos restringidos se validan en main con la política ya existente', async () => {
    const r = ipc(); r.premium(false);
    await assert.rejects(r.ejecutar('transcribe', r.opciones({ modelo: 'ggml-medium.bin' })), /modelo|premium/i);
    assert.equal(r.llamadas.length, 0);
    assert.equal((await r.ejecutar('transcribe', r.opciones())).ok, true);
});

for (const ruta of ['C:\\no-seleccionado\\audio.wav', 'https://ejemplo.invalid/audio.wav', 'concat:secreto.wav', '../audio.wav']) {
    test(`F17 IPC: una ruta de medio no autorizada (${ruta}) no llega a FFmpeg`, async () => {
        const r = ipc(); await assert.rejects(r.ejecutar('transcribe', r.opciones({ ruta })), /medio|ruta|autorizad/i);
        assert.equal(r.llamadas.length, 0);
    });
}

for (const [canal, datos] of [['get-estado'], ['import'], ['importar-srt'], ['abrir-proyecto'], ['guardar-proyecto', { pistas: { original: { subs: [] } } }],
    ['guardar-texto', { nombre: 'archivo.srt', contenido: '' }], ['export-ass', { subs: [] }], ['get-estilos'], ['resolver-estilo', {}], ['activar-licencia', { codigo: 'X' }],
    ['transcribe'], ['cancel-transcribe', { operacionId: 'A' }]]) {
    test(`F17 IPC: ${canal} rechaza un emisor ajeno antes de leer o ejecutar su operación`, async () => {
        const r = ipc(), ajeno = { sender: { send() {} }, senderFrame: { url: 'https://ejemplo.invalid/' } };
        await assert.rejects(r.ejecutar(canal, datos || r.opciones(), ajeno), /IPC.*autorizad/i);
        assert.equal(r.llamadas.length, 0); assert.equal(r.archivos.size, 0);
    });
}

test('F17 IPC: una entrada rechazada no consume el ID de operación ni impide una posterior válida', async () => {
    const r = ipc(); await assert.rejects(r.ejecutar('transcribe', r.opciones({ modelo: '../fuera.bin' })));
    assert.equal((await r.ejecutar('transcribe', r.opciones())).ok, true);
});

test('F17 IPC: uso legítimo de modelos locales conserva argv, traducción y correlación F08', async () => {
    const r = ipc(); r.whisper(async (opts) => { opts.onProgress(20); return { srtPath: opts.audioPath.slice(0, -4) + '-sub.srt', subtitulos: [{ start: 0, end: 1, text: 'ok' }] }; });
    const resultado = await r.ejecutar('transcribe', r.opciones({ modelo: 'ggml-small.en.bin', language: 'en', maxChars: 80, traducir: true }));
    assert.equal(resultado.operacionId, 'A'); assert.equal(resultado.traducido, false); assert.ok(resultado.aviso);
    const opts = r.llamadas.find(([n]) => n === 'whisper')[1]; assert.ok(opts.modeloPath.endsWith('ggml-small.en.bin'));
    assert.equal(opts.language, 'en'); assert.equal(opts.maxChars, 80); assert.equal(r.mensajes[0][1].operacionId, 'A');
});

test('F17 IPC: el catálogo enviado al renderer no necesita rutas de instalación', async () => {
    const r = ipc(), estado = await r.ejecutar('get-estado');
    assert.equal(estado.modelosDisponibles[0].ruta, undefined); assert.equal(estado.modelosDisponibles[0].nombre, 'ggml-small.bin');
});

test('F17 IPC: revalida modelo y emisor después de extraer audio, antes de cuota y Whisper', async () => {
    for (const cambio of ['modelo', 'origen']) {
        const r = ipc(), d = diferida(); r.extraer(() => d.promise);
        const tarea = r.ejecutar('transcribe', r.opciones()); await turno();
        if (cambio === 'modelo') r.modeloDisponible(false); else r.frame.url = 'https://ejemplo.invalid/';
        d.resolve(); await assert.rejects(tarea);
        assert.equal(r.llamadas.some(([n]) => n === 'cuota' || n === 'whisper'), false);
    }
});

test('F17 IPC: perder el origen durante Whisper cancela solo ese trabajo sin liberar anticipadamente la exclusión F09', async () => {
    const r = ipc(), d = diferida(); let argumentos;
    r.whisper((opts) => { argumentos = opts; return d.promise; });
    const primera = r.ejecutar('transcribe', r.opciones()); await turno();
    assert.ok(argumentos); r.frame.url = 'https://ejemplo.invalid/'; argumentos.onProgress(50);
    assert.equal(argumentos.signal.aborted, true); assert.equal(r.mensajes.length, 0);
    r.frame.url = urlUI;
    await assert.rejects(r.ejecutar('transcribe', r.opciones({ operacionId: 'B' })), /curso/);
    d.resolve({ srtPath: argumentos.audioPath.slice(0, -4) + '-sub.srt', subtitulos: [] });
    await assert.rejects(primera, /IPC.*autorizad/i);
    r.whisper(async (opts) => ({ srtPath: opts.audioPath.slice(0, -4) + '-sub.srt', subtitulos: [] }));
    assert.equal((await r.ejecutar('transcribe', r.opciones({ operacionId: 'C' }))).ok, true);
});

test('Traducción: el contexto autorizado no depende del getter transitorio del evento IPC durante el progreso', async () => {
    const r = ipc(); let eventoDisponible = true;
    Object.defineProperty(r.evento, 'senderFrame', { get: () => eventoDisponible ? r.frame : null });
    r.whisper(async (opts) => {
        // El mensaje dejó de exponer su metadata; el frame que originó la llamada
        // sigue siendo el principal vivo, con el mismo URL y WebContents.
        eventoDisponible = false; opts.onProgress(50);
        assert.equal(opts.signal.aborted, false, 'un progreso legítimo no debe autocancelarse');
        return { srtPath: opts.audioPath.slice(0, -4) + '-sub.srt', subtitulos: [{ start: 0, end: 1, text: 'English translation' }] };
    });
    const resultado = await r.ejecutar('transcribe', r.opciones({ traducir: true }));
    assert.equal(resultado.traducido, true); assert.equal(r.mensajes[0][1].progreso, 50);
});

test('Traducción: un rechazo real del emisor durante progreso conserva la causa IPC tras abortar el proceso', async () => {
    const r = ipc();
    r.whisper(async (opts) => {
        r.frame.url = 'https://ejemplo.invalid/'; opts.onProgress(50);
        assert.equal(opts.signal.aborted, true);
        return { srtPath: opts.audioPath.slice(0, -4) + '-sub.srt', subtitulos: [] };
    });
    await assert.rejects(r.ejecutar('transcribe', r.opciones({ traducir: true })), /IPC.*autorizad/i);
    assert.equal(r.mensajes.length, 0);
});

test('Traducción: conservar el frame de origen no autoriza un frame principal sustituido', async () => {
    const r = ipc();
    r.whisper(async (opts) => {
        r.emisor.mainFrame = { url: urlUI };
        opts.onProgress(50);
        assert.equal(opts.signal.aborted, true);
        // Simular el rechazo del subproceso al recibir AbortSignal, no un éxito.
        throw new Error('Transcripción cancelada.');
    });
    await assert.rejects(r.ejecutar('transcribe', r.opciones({ traducir: true })), /IPC.*autorizad/i);
    assert.equal(r.mensajes.length, 0);
});

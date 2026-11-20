'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crearValidadorEmisor, URL_RENDERER } = require('../src/main/ipc-seguro');
const { crearRegistroMedios } = require('../src/main/medios');

function origen() {
    const frame = { url: URL_RENDERER }, sender = { mainFrame: frame, getURL: () => frame.url, isDestroyed: () => false };
    const validar = crearValidadorEmisor((s) => s === sender);
    return { frame, sender, validar, evento: { sender, senderFrame: frame } };
}
test('F17 guardia real: acepta exclusivamente el frame principal registrado y el documento exacto', () => {
    const r = origen(); assert.doesNotThrow(() => r.validar(r.evento));
    for (const url of ['https://ejemplo.invalid/', 'about:blank', URL_RENDERER + '?otro', URL_RENDERER + '/otro', URL_RENDERER.replace('index.html', 'otra.html')]) {
        r.frame.url = url; assert.throws(() => r.validar(r.evento), /IPC.*autorizad/);
    }
});
test('F17 guardia real: rechaza subframes, emisores ajenos, frames ausentes y emisores destruidos', () => {
    const r = origen();
    for (const e of [null, {}, { sender: r.sender }, { sender: r.sender, senderFrame: { url: URL_RENDERER } },
        { sender: { ...r.sender }, senderFrame: r.frame }]) assert.throws(() => r.validar(e), /IPC.*autorizad/);
    r.sender.isDestroyed = () => true; assert.throws(() => r.validar(r.evento), /IPC.*autorizad/);
});
test('F17 guardia real: no confía solo en el URL declarado por un frame o en un getter desprendido', () => {
    const r = origen(); r.sender.getURL = () => 'https://ejemplo.invalid/'; assert.throws(() => r.validar(r.evento), /IPC.*autorizad/);
    r.sender.getURL = () => { throw Error('detalle privado'); };
    assert.throws(() => r.validar(r.evento), (e) => /IPC.*autorizad/.test(e.message) && !e.message.includes('privado'));
});
test('F17 configuración: registrar IPC sin guardia falla de forma cerrada', () => {
    assert.throws(() => require('../src/main/ipc').register({}), /validación.*emisor IPC/);
});

function archivos(t) {
    const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f17-medios-'));
    t.after(() => fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
    const dir = path.join(temporal, 'selección 日本'); fs.mkdirSync(dir);
    const ruta = path.join(dir, 'audio.wav'); fs.writeFileSync(ruta, 'centinela de prueba');
    return { temporal, dir, ruta };
}
test('F17 registro real: solo el emisor que recibió autorización puede resolver un medio Unicode', (t) => {
    const r = archivos(t), a = {}, b = {}, medios = crearRegistroMedios();
    const real = medios.registrar(a, r.ruta); assert.equal(real, fs.realpathSync(r.ruta));
    assert.equal(medios.resolver(a, r.ruta), real); assert.throws(() => medios.resolver(b, r.ruta), /autorizad/);
    assert.equal(fs.readFileSync(r.ruta, 'utf8'), 'centinela de prueba');
});
test('F17 registro real: una entrada desconocida no se consulta en fs ni se concede por normalizarla', () => {
    let accesos = 0; const medios = crearRegistroMedios({ realpathSync() { accesos++; throw Error('no debe ocurrir'); } });
    for (const ruta of ['C:\\privado\\audio.wav', '../audio.wav', 'https://ejemplo.invalid/', 'file:///privado']) {
        assert.throws(() => medios.resolver({}, ruta), /autorizad|ruta/i);
    }
    assert.equal(accesos, 0);
});
test('F17 registro real: eliminar un medio autorizado produce un error seguro, sin buscar sustitutos', (t) => {
    const r = archivos(t), a = {}, medios = crearRegistroMedios(); medios.registrar(a, r.ruta); fs.unlinkSync(r.ruta);
    assert.throws(() => medios.resolver(a, r.ruta), (e) => /medio.*disponible/i.test(e.message) && !e.message.includes(r.temporal));
});
test('F17 registro Windows: retargetear una junction seleccionada no cambia el archivo ya autorizado', { skip: process.platform !== 'win32' }, (t) => {
    const r = archivos(t), a = {}, medios = crearRegistroMedios(), otro = path.join(r.temporal, 'otro'), alias = path.join(r.temporal, 'alias');
    fs.mkdirSync(otro); fs.writeFileSync(path.join(otro, 'audio.wav'), 'otro centinela'); fs.symlinkSync(r.dir, alias, 'junction');
    const entrada = path.join(alias, 'audio.wav'), autorizado = medios.registrar(a, entrada);
    fs.unlinkSync(alias); fs.symlinkSync(otro, alias, 'junction');
    assert.equal(medios.resolver(a, entrada), autorizado); assert.equal(autorizado, fs.realpathSync(r.ruta));
});
test('F17 registro Windows: reemplazar el padre canónico por una junction se detecta antes de stat/access del nuevo destino', { skip: process.platform !== 'win32' }, (t) => {
    const r = archivos(t), a = {}, consultas = [], medios = crearRegistroMedios({ ...fs, statSync: (p) => { consultas.push(p); return fs.statSync(p); } });
    medios.registrar(a, r.ruta); const respaldo = path.join(r.temporal, 'respaldo'), otro = path.join(r.temporal, 'otro');
    fs.mkdirSync(otro); fs.writeFileSync(path.join(otro, 'audio.wav'), 'otro centinela');
    fs.renameSync(r.dir, respaldo); fs.symlinkSync(otro, r.dir, 'junction'); consultas.length = 0;
    assert.throws(() => medios.resolver(a, r.ruta), /medio.*disponible/i);
    assert.equal(consultas.length, 0, 'no consultar metadata del destino que no fue autorizado');
});

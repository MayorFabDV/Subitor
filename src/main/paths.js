'use strict';
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const { esNombreModelo, validarNombreModelo } = require('./modelos');

// Rutas bulletproof: desarrollo -> carpeta resources/ del repo; empaquetado -> process.resourcesPath/resources
function dirRecursos() {
    if (app.isPackaged) {
        return path.join(process.resourcesPath, 'resources');
    }
    return path.resolve(__dirname, '..', '..', 'resources');
}

function dirModelos() {
    return path.join(dirRecursos(), 'models');
}

function dirTemp() {
    const dir = path.join(app.getPath('temp'), 'subitor');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function existe(p) {
    return fs.existsSync(p) && fs.statSync(p).isFile();
}

function binario(nombre) {
    const ruta = path.join(dirRecursos(), nombre);
    return existe(ruta) ? ruta : null;
}

function modelo(name) {
    validarNombreModelo(name); // antes de cualquier acceso a fs o construcción de ruta
    try {
        const dir = raizModelosSegura();
        const ruta = path.resolve(dir, name);
        const info = fs.lstatSync(ruta);
        if (info.isSymbolicLink() || !info.isFile()) throw new Error('Modelo no regular.');
        const real = fs.realpathSync(ruta);
        if (path.relative(dir, path.dirname(real)) !== '') throw new Error('Modelo fuera del directorio.');
        fs.accessSync(real, fs.constants.R_OK);
        return real;
    } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw new Error('Modelo no disponible o no autorizado.');
    }
}

function raizModelosSegura() {
    const dir = dirModelos(), info = fs.lstatSync(dir);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Directorio de modelos no autorizado.');
    const recursos = fs.realpathSync(dirRecursos()), real = fs.realpathSync(dir);
    const relativo = path.relative(recursos, real);
    if ((path.sep === '\\' ? relativo.toLowerCase() : relativo) !== 'models') throw new Error('Directorio de modelos no autorizado.');
    return real;
}

function listarModelos() {
    try {
        const dir = raizModelosSegura(), salida = [];
        for (const nombre of fs.readdirSync(dir).filter(esNombreModelo)) {
            try {
                const ruta = modelo(nombre);
                if (ruta) salida.push({ nombre, tamano: fs.statSync(ruta).size });
            } catch (e) { /* Un enlace, archivo inaccesible o modelo retirado no se publica. */ }
        }
        return salida.sort((a, b) => a.nombre.localeCompare(b.nombre));
    } catch (e) { return []; }
}

module.exports = {
    dirRecursos,
    dirModelos,
    dirTemp,
    binario,
    modelo,
    listarModelos,
};

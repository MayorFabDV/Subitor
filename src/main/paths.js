'use strict';
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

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
    if (!name) return null;
    const ruta = path.join(dirModelos(), name);
    return existe(ruta) ? ruta : null;
}

function listarModelos() {
    const dir = dirModelos();
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .filter((n) => n.endsWith('.bin'))
        .map((n) => ({ nombre: n, ruta: path.join(dir, n), tamano: fs.statSync(path.join(dir, n)).size }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

module.exports = {
    dirRecursos,
    dirModelos,
    dirTemp,
    binario,
    modelo,
    listarModelos,
};
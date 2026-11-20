'use strict';
const fs = require('fs');
const path = require('path');
const { validarRutaArgumento } = require('./ipc-seguro');

// Solo main registra medios tras sus diálogos/preparación de proyectos. Una ruta
// recibida por IPC no concede autoridad y no se consulta en fs si no está registrada.
function crearRegistroMedios(fileSystem = fs) {
    const porEmisor = new WeakMap();
    function comprobarArchivo(ruta, esperado) {
        const real = fileSystem.realpathSync(path.resolve(ruta));
        if (esperado && path.relative(esperado, real) !== '') throw new Error('El destino cambió.');
        if (!fileSystem.statSync(real).isFile()) throw new Error('No es un archivo.');
        fileSystem.accessSync(real, fileSystem.constants.R_OK);
        return real;
    }
    return {
        registrar(emisor, ruta) {
            validarRutaArgumento(ruta);
            let real;
            try { real = comprobarArchivo(ruta); } catch (e) { throw new Error('El medio seleccionado no está disponible.'); }
            let permisos = porEmisor.get(emisor);
            if (!permisos) { permisos = new Map(); porEmisor.set(emisor, permisos); }
            permisos.set(ruta, real); permisos.set(real, real);
            return real;
        },
        resolver(emisor, ruta) {
            validarRutaArgumento(ruta);
            const real = porEmisor.get(emisor)?.get(ruta);
            if (!real) throw new Error('Medio no autorizado para este emisor.');
            try {
                comprobarArchivo(real, real);
            } catch (e) { throw new Error('El medio autorizado no está disponible.'); }
            return real;
        },
    };
}

module.exports = { crearRegistroMedios };

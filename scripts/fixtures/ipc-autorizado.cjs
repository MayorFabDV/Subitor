'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { crearValidadorEmisor, URL_RENDERER } = require('../../src/main/ipc-seguro');
const { crearRegistroMedios } = require('../../src/main/medios');

// Host virtual para las regresiones anteriores: usa la guardia real, frames
// conocidos y un registro real con fs simulado. No desactiva controles de main.
function crearIpcPrueba() {
    const conocidos = new WeakSet();
    const medios = crearRegistroMedios({ constants: fs.constants, realpathSync: (p) => path.resolve(p),
        statSync: () => ({ isFile: () => true }), accessSync() {} });
    return {
        medios,
        validarEmisor: crearValidadorEmisor((s) => conocidos.has(s)),
        evento(sender = { send() {} }) {
            if (!conocidos.has(sender)) {
                if (!sender.mainFrame) sender.mainFrame = { url: URL_RENDERER };
                if (!sender.getURL) sender.getURL = () => sender.mainFrame.url;
                if (!sender.isDestroyed) sender.isDestroyed = () => false;
                conocidos.add(sender);
                // Entradas que estos hosts ya trataban como seleccionadas. Los
                // demás medios solo se conceden mediante los diálogos simulados.
                medios.registrar(sender, 'video.mp4'); medios.registrar(sender, 'A.mp4');
            }
            return { sender, senderFrame: sender.mainFrame };
        },
    };
}

module.exports = { crearIpcPrueba };

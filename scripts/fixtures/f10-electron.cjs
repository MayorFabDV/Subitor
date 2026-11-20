'use strict';
const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');

app.setPath('userData', process.env.SUBITOR_F10_USER_DATA);
app.on('browser-window-created', (_event, win) => win.hide());
require('../../main.cjs');
const procesos = require('../../src/main/procesos');

app.whenReady().then(() => {
    const trabajo = procesos.crearTrabajo();
    let hijo;
    let finalizado = false;
    procesos.ejecutarProceso(() => {
        hijo = spawn(process.env.SUBITOR_F10_NODE, ['-e', "console.log('READY');setInterval(()=>{},1000)"],
            { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
        return hijo;
    }, {
        signal: trabajo.signal,
        onStdout: (texto) => {
            if (!texto.includes('READY')) return;
            process.stdout.write(`F10_CHILD ${hijo.pid}\n`);
            BrowserWindow.getAllWindows()[0].close();
        },
    }).then(() => {}, () => {}).finally(() => { finalizado = true; trabajo.finalizar(); });
    app.on('will-quit', () => {
        process.stdout.write(`F10_CLEAN ${finalizado && (hijo.exitCode != null || hijo.signalCode != null)}\n`);
    });
});

'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('subitor', {
    importarVideo: () => ipcRenderer.invoke('subitor:import'),
    importarSRT: () => ipcRenderer.invoke('subitor:importar-srt'),
    getEstado: () => ipcRenderer.invoke('subitor:get-estado'),
    transcribir: (opts) => ipcRenderer.invoke('subitor:transcribe', opts),
    cancelarTranscripcion: (operacionId) => ipcRenderer.invoke('subitor:cancel-transcribe', { operacionId }),
    guardarTexto: (payload) => ipcRenderer.invoke('subitor:guardar-texto', payload),
    exportarASS: (payload) => ipcRenderer.invoke('subitor:export-ass', payload),
    guardarProyecto: (datos) => ipcRenderer.invoke('subitor:guardar-proyecto', datos),
    abrirProyecto: () => ipcRenderer.invoke('subitor:abrir-proyecto'),
    getEstilos: () => ipcRenderer.invoke('subitor:get-estilos'),
    resolverEstilo: (opts) => ipcRenderer.invoke('subitor:resolver-estilo', opts),
    activarLicencia: (codigo) => ipcRenderer.invoke('subitor:activar-licencia', codigo),
    onTranscribeProgress: (cb, operacionId) => {
        const listener = (_e, p) => {
            if (operacionId !== undefined && (!p || p.operacionId !== operacionId)) return;
            cb(p && typeof p === 'object' ? p.progreso : p);
        };
        ipcRenderer.on('subitor:transcribe-progress', listener);
        return () => ipcRenderer.removeListener('subitor:transcribe-progress', listener);
    },
});

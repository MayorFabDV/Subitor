'use strict';
const { randomUUID } = require('crypto');
const { spawn } = require('child_process');
const path = require('path');
const sistema = require('process');

const hijos = new Set();
const auxiliares = new Set();
const trabajos = new Set();
const observadores = new Set();
let cerrando = false;
let cierrePendiente = null;

function estaCerrando() { return cerrando; }
function comprobarAbierto() {
    if (cerrando) throw new Error('Subitor se está cerrando; no se pueden iniciar nuevos trabajos.');
}
function avisarCambio() { for (const fn of [...observadores]) fn(); }
function pendientes() { return hijos.size + auxiliares.size + trabajos.size; }

function comprobarCancelacion(signal) {
    if (signal && signal.aborted) throw new Error('Transcripción cancelada.');
}

function crearTrabajo() {
    comprobarAbierto();
    const control = new AbortController();
    const trabajo = {
        id: randomUUID(),
        signal: control.signal,
        cancelar: () => control.abort(),
        comprobar: () => { comprobarCancelacion(control.signal); comprobarAbierto(); },
        finalizar: () => { trabajos.delete(trabajo); avisarCambio(); },
    };
    trabajos.add(trabajo);
    return trabajo;
}

function terminarArbol(registro) {
    if (registro.confirmar() || registro.arbolSolicitado || !Number.isInteger(registro.proc.pid)) return;
    registro.arbolSolicitado = true;
    let herramienta;
    let finalizado = false;
    const auxiliar = { confirmar: () => false, forzar: () => {} };
    const terminado = () => {
        if (finalizado) return;
        finalizado = true;
        registro.arbolSolicitado = false;
        auxiliares.delete(auxiliar);
        avisarCambio();
    };
    try {
        herramienta = spawn(path.join(sistema.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
            ['/PID', String(registro.proc.pid), '/T', '/F'], { windowsHide: true, shell: false, stdio: 'ignore' });
        auxiliares.add(auxiliar);
        auxiliar.confirmar = () => {
            if (herramienta.exitCode != null || herramienta.signalCode != null) { terminado(); return true; }
            return false;
        };
        auxiliar.forzar = () => {
            if (auxiliar.confirmar()) return;
            try { herramienta.kill('SIGKILL'); } catch (e) { /* Se mantiene registrada si sigue viva. */ }
        };
        herramienta.on('exit', terminado);
        herramienta.on('close', terminado);
        herramienta.on('error', () => { if (!herramienta.pid) terminado(); });
    } catch (e) {
        terminado();
    }
}

function esperarSalida(ms) {
    if (!pendientes()) return Promise.resolve(true);
    return new Promise((resolve) => {
        const acabar = (ok) => { clearTimeout(timer); observadores.delete(revisar); resolve(ok); };
        const revisar = () => { if (!pendientes()) acabar(true); };
        const timer = setTimeout(() => acabar(false), ms);
        observadores.add(revisar);
        revisar();
    });
}

function cerrarTodo({ graciaMs = 1000, plazoMs = 5000 } = {}) {
    if (cierrePendiente) return cierrePendiente;
    cerrando = true;
    cierrePendiente = (async () => {
        // En Windows se solicita el árbol antes de abortar al padre.
        if (sistema.platform === 'win32') for (const h of [...hijos]) terminarArbol(h);
        for (const trabajo of [...trabajos]) trabajo.cancelar();
        for (const h of [...hijos]) h.terminar();
        if (!await esperarSalida(Math.min(graciaMs, plazoMs))) {
            for (const h of [...hijos, ...auxiliares]) h.forzar();
            await esperarSalida(Math.max(0, plazoMs - graciaMs));
        }
        for (const h of [...hijos, ...auxiliares]) h.confirmar();
        return { ok: pendientes() === 0, procesosPendientes: hijos.size,
            auxiliaresPendientes: auxiliares.size, trabajosPendientes: trabajos.size };
    })().finally(() => { cierrePendiente = null; });
    return cierrePendiente;
}

// Cada invocación es dueña de su hijo y sus listeners; no existe un proceso global.
function ejecutarProceso(iniciar, { signal, onStderr, onStdout, timeoutMs, esperarClose = false } = {}) {
    return new Promise((resolve, reject) => {
        let proc = null;
        let terminado = false;
        let terminacionSolicitada = false;
        let error = null;
        let stderr = '';
        let timer = null;
        let registro = null;
        const haSalido = () => proc && (proc.exitCode != null || proc.signalCode != null);
        const finalizar = (codigo, senal) => {
            if (terminado) return;
            terminado = true;
            if (timer) clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', abortar);
            for (const stream of [proc && proc.stdout, proc && proc.stderr]) {
                try {
                    if (stream && typeof stream.destroy === 'function') stream.destroy();
                } catch (e) {
                    error = error || e;
                }
            }
            if (signal && signal.aborted) reject(new Error('Transcripción cancelada.'));
            else if (error) reject(error);
            else resolve({ codigo, senal, stderr });
            if (registro) hijos.delete(registro);
            avisarCambio();
        };
        const forzar = () => {
            if (terminado) return;
            if (haSalido()) { finalizar(proc.exitCode, proc.signalCode); return; }
            try { proc.kill('SIGKILL'); } catch (e) {
                error = error || e;
                if (!proc.pid || haSalido()) finalizar(proc.exitCode, proc.signalCode);
            }
        };
        const terminarHijo = () => {
            if (terminado || terminacionSolicitada) return;
            if (haSalido()) {
                finalizar(proc.exitCode, proc.signalCode);
                return;
            }
            if (cerrando && sistema.platform === 'win32' && registro.arbolSolicitado) return;
            terminacionSolicitada = true;
            forzar();
        };
        const abortar = () => { if (proc) terminarHijo(); };
        const manejarError = (e) => {
            if (terminado) return;
            error = error || e;
            if (!proc.pid || haSalido()) finalizar(proc.exitCode, proc.signalCode);
            else terminarHijo();
        };

        try {
            comprobarAbierto();
            comprobarCancelacion(signal);
            proc = iniciar();
            registro = { proc, arbolSolicitado: false, terminar: terminarHijo, forzar,
                confirmar: () => { if (haSalido()) finalizar(proc.exitCode, proc.signalCode); return terminado; } };
            hijos.add(registro);
            proc.on('error', manejarError);
            // FFprobe necesita terminar de leer stdout; el cierre global no espera sus pipes.
            proc.on('exit', (codigo, senal) => {
                if (!esperarClose || cerrando || error || (signal && signal.aborted)) finalizar(codigo, senal);
            });
            proc.on('close', finalizar);
            if (proc.stderr) {
                proc.stderr.on('error', manejarError);
                proc.stderr.on('data', (datos) => {
                    if (terminado || cerrando || (signal && signal.aborted)) return;
                    const texto = datos.toString();
                    stderr = (stderr + texto).slice(-4096);
                    try { if (onStderr) onStderr(texto); } catch (e) { manejarError(e); }
                });
            }
            if (proc.stdout) {
                proc.stdout.on('error', manejarError);
                proc.stdout.on('data', (datos) => {
                    if (terminado || cerrando || (signal && signal.aborted)) return;
                    try { if (onStdout) onStdout(datos.toString()); } catch (e) { manejarError(e); }
                });
            }
            if (signal) {
                signal.addEventListener('abort', abortar, { once: true });
                if (signal.aborted) abortar();
            }
            if (timeoutMs > 0 && !terminado) timer = setTimeout(() => {
                error = new Error('Tiempo de espera del proceso superado.');
                terminarHijo();
            }, timeoutMs);
            if (cerrando) {
                if (sistema.platform === 'win32') terminarArbol(registro);
                terminarHijo();
            }
        } catch (e) {
            if (proc && proc.pid) manejarError(e);
            else {
                error = e;
                finalizar();
            }
        }
    });
}

module.exports = { crearTrabajo, ejecutarProceso, comprobarCancelacion, comprobarAbierto, estaCerrando, cerrarTodo };

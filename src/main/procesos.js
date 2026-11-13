'use strict';
const { randomUUID } = require('crypto');

function comprobarCancelacion(signal) {
    if (signal && signal.aborted) throw new Error('Transcripción cancelada.');
}

function crearTrabajo() {
    const control = new AbortController();
    return {
        id: randomUUID(),
        signal: control.signal,
        cancelar: () => control.abort(),
        comprobar: () => comprobarCancelacion(control.signal),
    };
}

// Cada invocación es dueña de su hijo y sus listeners; no existe un proceso global.
function ejecutarProceso(iniciar, { signal, onStderr } = {}) {
    return new Promise((resolve, reject) => {
        let proc = null;
        let terminado = false;
        let terminacionSolicitada = false;
        let error = null;
        let stderr = '';
        const haSalido = () => proc && (proc.exitCode != null || proc.signalCode != null);
        const finalizar = (codigo, senal) => {
            if (terminado) return;
            terminado = true;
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
        };
        const terminarHijo = () => {
            if (terminado || terminacionSolicitada) return;
            if (haSalido()) {
                finalizar(proc.exitCode, proc.signalCode);
                return;
            }
            terminacionSolicitada = true;
            try {
                proc.kill('SIGKILL');
            } catch (e) {
                error = error || e;
                if (!proc.pid || haSalido()) finalizar(proc.exitCode, proc.signalCode);
            }
        };
        const abortar = () => { if (proc) terminarHijo(); };
        const manejarError = (e) => {
            if (terminado) return;
            error = error || e;
            if (!proc.pid || haSalido()) finalizar(proc.exitCode, proc.signalCode);
            else terminarHijo();
        };

        try {
            comprobarCancelacion(signal);
            proc = iniciar();
            proc.on('error', manejarError);
            // exit confirma que terminó el hijo, aunque un pipe retrase close.
            proc.on('exit', finalizar);
            proc.on('close', finalizar);
            if (proc.stderr) {
                proc.stderr.on('error', manejarError);
                proc.stderr.on('data', (datos) => {
                    if (terminado || (signal && signal.aborted)) return;
                    const texto = datos.toString();
                    stderr = (stderr + texto).slice(-4096);
                    try { if (onStderr) onStderr(texto); } catch (e) { manejarError(e); }
                });
            }
            if (proc.stdout) {
                proc.stdout.on('error', manejarError);
                proc.stdout.on('data', () => {});
            }
            if (signal) {
                signal.addEventListener('abort', abortar, { once: true });
                if (signal.aborted) abortar();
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

module.exports = { crearTrabajo, ejecutarProceso, comprobarCancelacion };

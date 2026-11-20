'use strict';

function registrarCierre({ app, procesos, dialog }) {
    let permitido = false;
    let pendiente = null;
    const impedirHastaLimpiar = (event) => {
        if (permitido) return;
        event.preventDefault();
        if (pendiente) return;
        pendiente = procesos.cerrarTodo().then((resultado) => {
            if (!resultado.ok) throw new Error('Quedan procesos o trabajos activos. El cierre fue abortado para no abandonarlos.');
            permitido = true;
            app.quit();
        }).catch((error) => {
            dialog.showErrorBox('No se pudo cerrar Subitor', `${error.message}\nPuedes volver a intentar cerrar la aplicación.`);
        }).finally(() => { pendiente = null; });
    };
    app.on('before-quit', impedirHastaLimpiar);
    app.on('will-quit', impedirHastaLimpiar);
    return { puedeSalir: () => permitido };
}

module.exports = { registrarCierre };

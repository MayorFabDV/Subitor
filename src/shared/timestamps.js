(function () {
    'use strict';

    function validarTiempo(valor, nombre = 'Timestamp') {
        if (typeof valor !== 'number' || !Number.isFinite(valor)) {
            throw new Error(`${nombre} debe ser un número finito.`);
        }
        if (valor < 0) throw new Error(`${nombre} no puede ser negativo.`);
        return valor;
    }

    function validarIntervalo(start, end) {
        validarTiempo(start, 'El inicio');
        validarTiempo(end, 'El final');
        if (end <= start) throw new Error('El final debe ser estrictamente posterior al inicio.');
    }

    function validarSubtitulos(subs, nombre = 'Subtítulos') {
        if (!Array.isArray(subs)) throw new Error(`${nombre}: se esperaba una lista de subtítulos.`);
        for (let i = 0; i < subs.length; i++) {
            const s = subs[i];
            try {
                validarIntervalo(s && s.start, s && s.end);
            } catch (e) {
                throw new Error(`${nombre}, subtítulo ${i + 1}: ${e.message}`);
            }
        }
        return subs;
    }

    function validarPistas(pistas) {
        if (!pistas || typeof pistas !== 'object' || Array.isArray(pistas)) {
            throw new Error('Proyecto inválido: faltan las pistas de subtítulos.');
        }
        for (const nombre of ['original', 'traduccion']) {
            const pista = pistas[nombre];
            if (pista == null) continue;
            validarSubtitulos(pista.subs === undefined ? [] : pista.subs, `Pista ${nombre}`);
        }
    }

    function parsearTiempoSrt(texto) {
        const m = /^(\d+):([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(texto);
        if (!m) throw new Error(`Timestamp SRT inválido: ${texto}`);
        const ms = Number(m[1]) * 3600000 + Number(m[2]) * 60000 + Number(m[3]) * 1000 + Number(m[4]);
        return validarTiempo(ms / 1000);
    }

    // La cuantización pertenece al archivo de salida, nunca al documento editable.
    function unidadesDeTiempo(segundos, precision) {
        validarTiempo(segundos);
        const unidades = Math.round(segundos * precision);
        if (!Number.isSafeInteger(unidades)) throw new Error('Timestamp fuera del rango representable en el formato de salida.');
        return unidades;
    }

    function validarIntervaloExportable(start, end, precision) {
        validarIntervalo(start, end);
        if (unidadesDeTiempo(end, precision) <= unidadesDeTiempo(start, precision)) {
            throw new Error(`El intervalo no es representable con precisión de ${1 / precision} segundos.`);
        }
    }

    const api = {
        validarTiempo, validarIntervalo, validarSubtitulos, validarPistas,
        parsearTiempoSrt, unidadesDeTiempo, validarIntervaloExportable,
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else window.AppTiempos = api;
})();

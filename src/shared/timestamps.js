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

    // Perfiles de salida, no restricciones del editor ni del esquema .subito.
    // ASS: horas 0–595 (guía de generación de libass/compatibilidad VSFilter).
    // SRT: horas int32 y duración int32 en ms (lector de FFmpeg), sin tope de 99 h.
    function perfilExportacion(precision) {
        if (precision === 1000) return { nombre: 'SRT', decimales: 3, maximo: 7730941132799999 };
        if (precision === 100) return { nombre: 'ASS', decimales: 2, maximo: 214559999 };
        throw new Error('Precisión de exportación no admitida: usar 1000 (SRT) o 100 (ASS).');
    }

    function validarUnidadesExportables(unidades, precision) {
        const perfil = perfilExportacion(precision);
        if (!Number.isSafeInteger(unidades) || unidades < 0 || unidades > perfil.maximo) {
            throw new Error(`${perfil.nombre}: timestamp fuera del rango de horas representable en la exportación.`);
        }
        return perfil;
    }

    // Solo salida: half-up decimal sobre String(Number), igual que la representación
    // persistida en JSON. BigInt evita el doble redondeo de segundos * precisión,
    // sin epsilon que pueda promover valores realmente inferiores al empate.
    function unidadesDeTiempo(segundos, precision) {
        validarTiempo(segundos);
        const perfil = perfilExportacion(precision);
        const [mantisa, exponente = '0'] = String(segundos).split('e');
        const [entero, fraccion = ''] = mantisa.split('.');
        const coeficiente = BigInt(entero + fraccion);
        const escala = Number(exponente) - fraccion.length + perfil.decimales;
        let unidades;
        if (escala >= 0) {
            unidades = coeficiente * 10n ** BigInt(escala);
        } else {
            const divisor = 10n ** BigInt(-escala);
            unidades = coeficiente / divisor;
            if ((coeficiente % divisor) * 2n >= divisor) unidades++;
        }
        if (unidades > BigInt(perfil.maximo)) {
            throw new Error(`${perfil.nombre}: timestamp fuera del rango de horas representable en la exportación.`);
        }
        return Number(unidades);
    }

    // Recibe las mismas unidades enteras devueltas por validarIntervaloExportable.
    // Toda descomposición y acarreo es entero, nunca se recuantiza el intervalo.
    function formatearUnidadesDeTiempo(unidades, precision) {
        const perfil = validarUnidadesExportables(unidades, precision);
        const u = BigInt(unidades), p = BigInt(precision);
        const hora = 3600n * p, minuto = 60n * p;
        const h = String(u / hora).padStart(precision === 1000 ? 2 : 1, '0');
        const m = String((u % hora) / minuto).padStart(2, '0');
        const s = String((u % minuto) / p).padStart(2, '0');
        const fraccion = String(u % p).padStart(perfil.decimales, '0');
        return `${h}:${m}:${s}${precision === 1000 ? ',' : '.'}${fraccion}`;
    }

    function validarIntervaloExportable(start, end, precision) {
        validarIntervalo(start, end);
        const cuantizado = { start: unidadesDeTiempo(start, precision), end: unidadesDeTiempo(end, precision) };
        const perfil = perfilExportacion(precision);
        if (cuantizado.end <= cuantizado.start) {
            throw new Error(`${perfil.nombre}: el intervalo no es representable con precisión de ${1 / precision} segundos (el final cuantizado debe ser posterior al inicio).`);
        }
        if (precision === 1000 && cuantizado.end - cuantizado.start > 2147483647) {
            throw new Error('SRT: la duración cuantizada supera los 2147483647 ms admitidos por el lector FFmpeg.');
        }
        return cuantizado;
    }

    const api = {
        validarTiempo, validarIntervalo, validarSubtitulos, validarPistas,
        parsearTiempoSrt, unidadesDeTiempo, validarIntervaloExportable, formatearUnidadesDeTiempo,
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else window.AppTiempos = api;
})();

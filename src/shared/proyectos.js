(function () {
    'use strict';
    const enMain = typeof module !== 'undefined' && module.exports;
    const tiempos = enMain ? require('./timestamps') : window.AppTiempos;
    const normalizarTexto = (texto) => texto.trim().replace(/\s+/g, ' ');

    function clonarSegmentos(lista, nombre) {
        tiempos.validarSubtitulos(lista, nombre);
        return lista.map((s, i) => {
            if (typeof s.text !== 'string') throw new Error(`${nombre}, subtítulo ${i + 1}: el texto debe ser una cadena.`);
            if (s.id != null && (typeof s.id === 'object' || typeof s.id === 'function')) {
                throw new Error(`${nombre}, subtítulo ${i + 1}: identificador inválido.`);
            }
            return { id: s.id, start: s.start, end: s.end, text: s.text };
        });
    }

    function comprobarBase(subs, base, nombre) {
        const incompatible = () => { throw new Error(`${nombre}: la base no corresponde a los subtítulos actuales.`); };
        let indice = 0;
        for (const original of base) {
            const fragmentos = [];
            let fin = original.start;
            while (fin < original.end) {
                const s = subs[indice++];
                if (!s || s.start !== fin || s.end > original.end) incompatible();
                fragmentos.push(s);
                fin = s.end;
            }
            if (fragmentos.length === 1) {
                if (fragmentos[0].text !== original.text) incompatible();
                continue;
            }
            const textos = fragmentos.map((s) => normalizarTexto(s.text));
            if (textos.some((texto, i) => texto !== fragmentos[i].text) ||
                textos.join(' ') !== normalizarTexto(original.text)) incompatible();

            // F06 reparte cada bloque por caracteres. No aceptar una base que borre
            // ajustes manuales de sus límites internos al volver a segmentar.
            const total = textos.reduce((n, texto) => n + texto.length, 0) || 1;
            let inicio = original.start;
            for (let i = 0; i < fragmentos.length - 1; i++) {
                const esperado = inicio + (original.end - original.start) * (textos[i].length / total);
                if (fragmentos[i].end !== esperado) incompatible();
                inicio = esperado;
            }
        }
        if (indice !== subs.length) incompatible();
    }

    function prepararPista(pista, nombre) {
        if (pista == null) return { subs: [], base: null };
        if (typeof pista !== 'object' || Array.isArray(pista)) throw new Error(`Pista ${nombre} inválida.`);
        const subs = clonarSegmentos(pista.subs === undefined ? [] : pista.subs, `Pista ${nombre}`);
        // Ausente en proyectos antiguos y null por ediciones manuales: no inferir base.
        const base = pista.base == null ? null : clonarSegmentos(pista.base, `Base ${nombre}`);
        if (base !== null) comprobarBase(subs, base, `Pista ${nombre}`);
        return { subs, base };
    }

    function prepararPistas(pistas) {
        tiempos.validarPistas(pistas);
        return {
            original: prepararPista(pistas.original, 'original'),
            traduccion: prepararPista(pistas.traduccion, 'traduccion'),
        };
    }

    function validarPistaActiva(valor) {
        const nombre = valor || 'original';
        if (nombre !== 'original' && nombre !== 'traduccion') throw new Error('Pista activa inválida en el proyecto.');
        return nombre;
    }

    const esObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor);

    function cadena(valor, nombre, vacia = false) {
        if (typeof valor !== 'string' || (!vacia && !valor.trim()) || /[\0\r\n]/.test(valor)) {
            throw new Error(`${nombre}: se esperaba una cadena válida.`);
        }
        return valor;
    }

    function prepararEstilo(valor) {
        if (valor === undefined || valor === null) valor = {};
        if (!esObjeto(valor)) throw new Error('Estilo de proyecto inválido.');
        const modo = valor.modo === undefined || valor.modo === '' ? 'normal' : valor.modo;
        if (!['normal', 'creepy', 'tutorial', 'gameplay'].includes(modo)) throw new Error('Modo de proyecto inválido.');
        let plantilla = valor.plantilla === undefined ? '' : valor.plantilla;
        if (!['', 'horizontal', 'vertical'].includes(plantilla)) throw new Error('Plantilla de proyecto inválida.');
        if (plantilla === 'horizontal') plantilla = '';
        let overrides = null;
        if (valor.overrides != null) {
            if (!esObjeto(valor.overrides)) throw new Error('Personalización de proyecto inválida.');
            overrides = {};
            for (const campo of ['color', 'colorContorno']) {
                if (valor.overrides[campo] === undefined) continue;
                const color = valor.overrides[campo];
                if (typeof color !== 'string' || !/^#[a-f\d]{6}$/i.test(color)) throw new Error(`${campo}: color inválido.`);
                overrides[campo] = color;
            }
            if (valor.overrides.fuente !== undefined) {
                const fuente = cadena(valor.overrides.fuente, 'Fuente');
                if (fuente.length > 64 || /[,\t]/.test(fuente)) throw new Error('Fuente de proyecto inválida.');
                overrides.fuente = fuente;
            }
            if (valor.overrides.posicion !== undefined) {
                if (!['abajo', 'centro', 'arriba'].includes(valor.overrides.posicion)) throw new Error('Posición de proyecto inválida.');
                overrides.posicion = valor.overrides.posicion;
            }
        }
        return { modo, plantilla, overrides };
    }

    function prepararProyecto(datos) {
        if (!esObjeto(datos)) throw new Error('Proyecto inválido: se esperaba un objeto.');
        const version = datos.version === undefined ? 1 : datos.version;
        if (version !== 1 && version !== 2) throw new Error('Versión de proyecto no admitida.');
        if (!esObjeto(datos.pistas) || !esObjeto(datos.pistas.original) || !Array.isArray(datos.pistas.original.subs)) {
            throw new Error('Proyecto incompleto: falta la pista Original con sus subtítulos.');
        }
        if ((version === 2 || datos.pistas.traduccion !== undefined) &&
            (!esObjeto(datos.pistas.traduccion) || !Array.isArray(datos.pistas.traduccion.subs))) {
            throw new Error('Proyecto incompleto: pista Traducción inválida.');
        }
        if (datos.pistaActiva != null && typeof datos.pistaActiva !== 'string') throw new Error('Pista activa inválida.');
        const pistaActiva = validarPistaActiva(datos.pistaActiva);
        if (pistaActiva === 'traduccion' && !datos.pistas.traduccion) throw new Error('La pista activa no existe en el archivo.');
        const pistas = prepararPistas(datos.pistas);
        for (const pista of Object.values(pistas)) {
            for (const lista of [pista.subs, pista.base || []]) {
                const ids = new Set();
                for (let i = 0; i < lista.length; i++) {
                    const id = lista[i].id;
                    if (id !== undefined && (!Number.isSafeInteger(id) || id < 1)) throw new Error('Identificador de subtítulo inválido.');
                    if (version === 2 && id !== undefined && ids.has(id)) throw new Error('Identificadores duplicados en el proyecto.');
                    ids.add(id);
                }
                if (version === 1 || lista.some((s) => s.id === undefined)) lista.forEach((s, i) => { s.id = i + 1; });
            }
        }
        const limitePalabras = datos.limitePalabras === undefined ? 0 : datos.limitePalabras;
        if (!Number.isInteger(limitePalabras) || limitePalabras < 0 || limitePalabras > 10) throw new Error('Límite de palabras inválido.');
        let video = null;
        if (datos.video != null) {
            if (!esObjeto(datos.video)) throw new Error('Referencia multimedia inválida.');
            const ruta = cadena(datos.video.ruta, 'Ruta multimedia');
            if (/^[a-z][a-z\d+.-]*:/i.test(ruta) && !/^[a-z]:[\\/]/i.test(ruta)) throw new Error('El medio debe ser una ruta de archivo local.');
            const nombre = datos.video.nombre === undefined ? (ruta.split(/[\\/]/).pop() || 'medio') : cadena(datos.video.nombre, 'Nombre multimedia');
            const dur = datos.video.dur === undefined || (version === 1 && datos.video.dur === null)
                ? 0 : tiempos.validarTiempo(datos.video.dur, 'Duración multimedia');
            video = { ruta, nombre, dur };
        }
        const nombreBase = datos.nombreBase === undefined || datos.nombreBase === '' ? 'subtitulos' : cadena(datos.nombreBase, 'Nombre de proyecto');
        return { version, pistas, pistaActiva, video, limitePalabras, estilo: prepararEstilo(datos.estilo), nombreBase };
    }

    const api = { prepararPistas, validarPistaActiva, prepararProyecto };
    if (enMain) module.exports = api;
    else window.AppProyectos = api;
})();

'use strict';
const tiempos = require('../shared/timestamps');
const RESOLUCION_ASS = { ancho: 1920, alto: 1080 };

// Motor SRT->ASS (port JS de backend/modules/generar_ass.py de Loquendo Studio).
// ASS es el producto premium de Subitor; este módulo es el corazón exportable.
//
// FUENTE ÚNICA DE VERDAD de los estilos: el export (generar) y la previsualización
// (resolverEstilo, vía IPC) resuelven siempre con las MISMAS funciones, así que
// lo que el usuario ve sobre el video es exactamente lo que se exporta.

function formatearTiempoAss(segundos) {
    const unidades = tiempos.unidadesDeTiempo(segundos, 100);
    return tiempos.formatearUnidadesDeTiempo(unidades, 100);
}

// ASS serializa los colores como &HAABBGGRR (alfa + BGR), orden INVERSO al de CSS.
// Aceptamos '#RRGGBB' de los <input type="color"> del renderer y traducimos aquí.
function hexToAss(hex) {
    const h = String(hex || '').trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    const rr = h.slice(0, 2).toUpperCase();
    const gg = h.slice(2, 4).toUpperCase();
    const bb = h.slice(4, 6).toUpperCase();
    return '&H00' + bb + gg + rr;
}

// Atajo para declarar los modos en notación CSS (#RRGGBB), mucho menos propenso a error.
const BGR = (hex) => hexToAss(hex);

// Personalidad de cada modo: color, tamaño, contorno/sombra y fade de entrada/salida.
const ESTILOS = {
    normal: {
        fontname: 'Arial', fontsize: 48,
        primary: BGR('#FFFFFF'), secondary: BGR('#FFFF00'),
        outlineColour: BGR('#000000'), backColour: '&H80000000',
        outline: 3, shadow: 2, bold: -1, italic: 0,
        fadeIn: 200, fadeOut: 300,
    },
    creepy: {
        fontname: 'Arial', fontsize: 54,
        primary: BGR('#E53935'), secondary: BGR('#B71C1C'),
        outlineColour: BGR('#000000'), backColour: '&H80000000',
        outline: 5, shadow: 4, bold: -1, italic: 0,
        fadeIn: 700, fadeOut: 900,
    },
    tutorial: {
        fontname: 'Arial', fontsize: 44,
        primary: BGR('#FFC107'), secondary: BGR('#FF8F00'),
        outlineColour: BGR('#000000'), backColour: '&H40000000',
        outline: 2, shadow: 1, bold: -1, italic: 0,
        fadeIn: 250, fadeOut: 250,
    },
    gameplay: {
        fontname: 'Arial', fontsize: 46,
        primary: BGR('#7CFC00'), secondary: BGR('#32CD32'),
        outlineColour: BGR('#000000'), backColour: '&H80000000',
        outline: 3, shadow: 2, bold: -1, italic: 0,
        fadeIn: 120, fadeOut: 180,
    },
};

// Fuentes del desplegable. Las 'comun' vienen con Windows 10/11 y se ofrecen siempre;
// las demas solo aparecen si el usuario las tiene instaladas (lo comprueba el renderer).
const FUENTES = [
    { valor: 'Arial', etiqueta: 'Arial', comun: true },
    { valor: 'Verdana', etiqueta: 'Verdana', comun: true },
    { valor: 'Tahoma', etiqueta: 'Tahoma', comun: true },
    { valor: 'Trebuchet MS', etiqueta: 'Trebuchet MS', comun: true },
    { valor: 'Georgia', etiqueta: 'Georgia (serif)', comun: true },
    { valor: 'Impact', etiqueta: 'Impact', comun: true },
    { valor: 'Courier New', etiqueta: 'Courier New (mono)', comun: true },
    { valor: 'Roboto', etiqueta: 'Roboto', comun: false },
    { valor: 'Montserrat', etiqueta: 'Montserrat', comun: false },
    { valor: 'Inter', etiqueta: 'Inter', comun: false },
];

// Posicion vertical -> Alignment ASS numpad. Solo columna central (col = centro),
// que es lo que la previsualicion reproduce con text-align:center.
const POSICIONES = {
    abajo: { etiqueta: 'Abajo (estándar)', alignment: 2 },
    centro: { etiqueta: 'Centro', alignment: 5 },
    arriba: { etiqueta: 'Arriba', alignment: 8 },
};

// Inversa de POSICIONES, para rellenar el desplegable desde un estilo ya resuelto.
const POSICION_POR_ALIGNMENT = { 2: 'abajo', 5: 'centro', 8: 'arriba' };

// Defaults ASS del Style (Alignment/Margenes) cuando el modo no los define.
const ASS_DEFAULTS = { alignment: 2, marginL: 10, marginR: 10, marginV: 40 };

// Solo texto de usuario, nunca overrides generados por la aplicación.
// ASS no tiene un escape literal universal: \\ no escapa \N y \{ / \}
// son extensiones de libass que VSFilter puede interpretar como comandos.
// Política portable: llaves fullwidth U+FF5B/U+FF5D y barra U+FF3C solo
// ante N/n/h literales. El resto de Unicode y de las barras se conserva.
function serializarTextoAss(texto) {
    if (texto.includes('\0')) throw new Error('El texto ASS no admite NUL (U+0000).');
    // Una sola pasada: el \N creado por un salto real no se vuelve a neutralizar.
    return texto.replace(/\r\n|[\r\n{}]|\\(?=[Nnh])/g, (secuencia) => {
        if (secuencia === '{') return '｛';
        if (secuencia === '}') return '｝';
        if (secuencia === '\\') return '＼';
        return '\\N';
    });
}

function aplicarEfectos(texto, estilo) {
    const t = texto;
    if (!t) return t;
    const ent = Math.max(0, Math.round(Number(estilo.fadeIn) || 0));
    const sal = Math.max(0, Math.round(Number(estilo.fadeOut) || 0));
    if (!ent && !sal) return t;
    return `{\\fad(${ent},${sal})}` + t;
}

function limpiarRepeticiones(texto) {
    let t = String(texto || '').trim();
    if (!t) return t;
    const patronFrase = /((?:\b\w+\b(?:\s+|[,;.!?])?){2,6})\s*(?:[,;.!?]\s*)?\1(?:\s*(?:[,;.!?]\s*)?\1)+/gi;
    t = t.replace(patronFrase, '$1');
    const patronPalabra = /\b(\w+)(?:\s+\1){3,}\b/gi;
    t = t.replace(patronPalabra, '$1');
    return t.replace(/\s+/g, ' ').trim();
}

// Plantillas mínima vertical (TikTok/Reels) y horizontal (YouTube).
function plantilla(mode) {
    if (mode === 'vertical') {
        return {
            modo: 'normal',
            estiloOverrides: { fontsize: 62, alignment: 2, marginV: 70 },
        };
    }
    return {
        modo: 'normal',
        estiloOverrides: { fontsize: 48, alignment: 2, marginV: 40 },
    };
}

// Overrides de layout que aporta una plantilla sobre el modo elegido.
// El modo NUNCA cambia al aplicar plantilla: solo fontsize/margin/alignment.
function overridesDe(modo, nombrePlantilla) {
    if (!nombrePlantilla) return {};
    const p = plantilla(nombrePlantilla);
    return (p && p.estiloOverrides) || {};
}

// Fuente a la que se cae cuando el nombre elegido no es válido. Arial viene con
// Windows 10/11 y con cualquier lector de ASS, así que el export nunca se rompe.
const FUENTE_SEGURA = 'Arial';
// Whitelist = el propio catálogo FUENTES (así no se desincroniza si se añade una fuente)
// + un puñado de fuentes de sistema igual de comunes que no se ofrecen en el desplegable.
const FUENTES_SEGURAS = new Set([
    ...FUENTES.map((f) => f.valor),
    'Segoe UI', 'Times New Roman', 'Calibri',
]);

// Valida el nombre de fuente ANTES de escribir la línea Style de ASS. Allí los campos
// van separados por comas, así que una coma o un salto de línea partirían el archivo;
// un nombre vacío o disparatado haría que libass cayera a un fallback distinto del que
// ve el usuario en el preview. Se normaliza a una fuente siempre segura, y se obliga a
// un conjunto pequeño de nombres conocidos para evitar diferencias de render entre SOs.
function fuenteSegura(nombre) {
    const f = String(nombre == null ? '' : nombre)
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/,/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!f || f.length > 64) return FUENTE_SEGURA;
    if (FUENTES_SEGURAS.has(f)) return f;
    return FUENTE_SEGURA;
}

// Traduce lo que elige el usuario en la UI (colores CSS, fuente, posición) a campos ASS.
// Es el único sitio donde se hace esa conversión: lo usan el export y el preview.
function overridesAss(overrides) {
    const o = overrides || {};
    const out = {};
    const col = hexToAss(o.color);
    if (col) out.primary = col;
    const contorno = hexToAss(o.colorContorno);
    if (contorno) out.outlineColour = contorno;
    if (o.fuente) out.fontname = fuenteSegura(o.fuente);
    const pos = POSICIONES[o.posicion];
    if (pos) out.alignment = pos.alignment;
    return out;
}

// Estilo final = modo + plantilla + personalización del usuario, ya normalizado.
// La usa `generar` para el export y el renderer (vía IPC) para la previsualización.
function resolverEstilo({ modo = 'normal', plantilla: nombrePlantilla, overrides } = {}) {
    const base = ESTILOS[modo] || ESTILOS.normal;
    const estilo = Object.assign({}, base, overridesDe(modo, nombrePlantilla), overridesAss(overrides));

    // ASS solo admite enteros, y el que el modo no defina toma ASS_DEFAULTS.
    const entero = (v, def) => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n >= 0 ? n : def;
    };
    estilo.fontsize = entero(estilo.fontsize, base.fontsize);
    estilo.outline = entero(estilo.outline, 0);
    estilo.shadow = entero(estilo.shadow, 0);
    estilo.alignment = entero(estilo.alignment, ASS_DEFAULTS.alignment) || ASS_DEFAULTS.alignment;
    estilo.marginL = entero(estilo.marginL, ASS_DEFAULTS.marginL);
    estilo.marginR = entero(estilo.marginR, ASS_DEFAULTS.marginR);
    estilo.marginV = entero(estilo.marginV, ASS_DEFAULTS.marginV);
    estilo.fadeIn = entero(estilo.fadeIn, 0);
    estilo.fadeOut = entero(estilo.fadeOut, 0);
    // Último filtro de la fuente (cubre modo, plantilla y override): aquí ya no puede
    // colarse un nombre que rompa la línea Style del export.
    estilo.fontname = fuenteSegura(estilo.fontname || base.fontname || FUENTE_SEGURA);
    return estilo;
}

// Estilos completos para que el renderer pinte el preview en vivo igual que el export ASS.
function estilos() {
    return {
        resolucion: { ...RESOLUCION_ASS },
        modos: ESTILOS,
        fuentes: FUENTES,
        fuenteSegura: FUENTE_SEGURA,
        posiciones: POSICIONES,
        posicionPorAlignment: POSICION_POR_ALIGNMENT,
        plantillas: { vertical: plantilla('vertical'), horizontal: plantilla('horizontal') },
    };
}

// segmentos: [{ start (s), end (s), text }] | modo: normal|creepy|tutorial|gameplay
// overrides: { color, colorContorno, fuente, posicion } tal cual los da la UI
function generar(subs, { modo = 'normal', plantilla: nombrePlantilla, overrides, titulo = 'Subitor', limpiar = false } = {}) {
    tiempos.validarSubtitulos(subs);
    const estilo = resolverEstilo({ modo, plantilla: nombrePlantilla, overrides });
    const salida = [];

    salida.push('[Script Info]');
    salida.push(`Title: ${titulo}`);
    salida.push('ScriptType: v4.00+');
    salida.push(`PlayResX: ${RESOLUCION_ASS.ancho}`);
    salida.push(`PlayResY: ${RESOLUCION_ASS.alto}`);
    salida.push('ScaledBorderAndShadow: yes');
    salida.push('');
    salida.push('[V4+ Styles]');
    salida.push('Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding');
    salida.push(
        `Style: Default,${estilo.fontname},${estilo.fontsize},` +
        `${estilo.primary},${estilo.secondary},` +
        `${estilo.outlineColour},${estilo.backColour},` +
        `${estilo.bold},${estilo.italic},0,0,100,100,0,0,1,` +
        `${estilo.outline},${estilo.shadow},${estilo.alignment},` +
        `${estilo.marginL},${estilo.marginR},${estilo.marginV},1`
    );
    salida.push('');
    salida.push('[Events]');
    salida.push('Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text');

    for (const s of subs || []) {
        const texto = String(s.text || '');
        if (!texto.trim()) continue;
        // La limpieza opcional actúa sobre cada línea, sin borrar sus saltos.
        const textoFinal = limpiar ? texto.split(/\r\n|[\r\n]/).map(limpiarRepeticiones).join('\n') : texto;
        const textoAss = serializarTextoAss(textoFinal);
        const unidades = tiempos.validarIntervaloExportable(s.start, s.end, 100);
        const inicio = tiempos.formatearUnidadesDeTiempo(unidades.start, 100);
        const fin = tiempos.formatearUnidadesDeTiempo(unidades.end, 100);
        salida.push(`Dialogue: 0,${inicio},${fin},Default,,0,0,0,,${aplicarEfectos(textoAss, estilo)}`);
    }

    return salida.join('\n');
}

module.exports = { generar, plantilla, overridesDe, resolverEstilo, hexToAss, fuenteSegura, formatearTiempoAss, limpiarRepeticiones, estilos };

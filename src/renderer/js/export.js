'use strict';

function formatoSRT(t) {
    const unidades = window.AppTiempos.unidadesDeTiempo(t, 1000);
    return window.AppTiempos.formatearUnidadesDeTiempo(unidades, 1000);
}

function baseVideo() {
    const v = window.App.video;
    return v ? v.nombre.replace(/\.[^.]+$/, '') : 'subtitulos';
}

function construirSRT(subs) {
    window.AppTiempos.validarSubtitulos(subs);
    return subs.map((s, i) => {
        const unidades = window.AppTiempos.validarIntervaloExportable(s.start, s.end, 1000);
        const inicio = window.AppTiempos.formatearUnidadesDeTiempo(unidades.start, 1000);
        const fin = window.AppTiempos.formatearUnidadesDeTiempo(unidades.end, 1000);
        return `${i + 1}\n${inicio} --> ${fin}\n${s.text}\n`;
    }).join('\n');
}

const AppExport = {
    async srt() {
        const contenido = construirSRT(window.App.subs);
        return window.subitor.guardarTexto({ contenido, nombre: baseVideo() + '.srt' });
    },

    async srtTraduccion() {
        const subs = (window.App.pistas && window.App.pistas.traduccion.subs) || [];
        const contenido = construirSRT(subs);
        return window.subitor.guardarTexto({ contenido, nombre: baseVideo() + '.en.srt' });
    },

    async ass() {
        return this._ass(window.App.subs, baseVideo() + '.ass');
    },

    // ASS de la pista traducción. El estilo (modo/plantilla/overrides) es global, no por
    // pista: sale de la misma fuente que el preview, así lo que ves es lo que exportas.
    async assTraduccion() {
        const subs = (window.App.pistas && window.App.pistas.traduccion.subs) || [];
        if (!subs.length) return { ok: false, vacia: true };
        return this._ass(subs, baseVideo() + '.en.ass');
    },

    async _ass(subs, nombre) {
        window.AppTiempos.validarSubtitulos(subs);
        // Por si el usuario acaba de tocar un control y el preview aún no ha repintado.
        if (window.AppPreview) await window.AppPreview.esperar();
        return window.subitor.exportarASS({
            subs,
            nombre,
            modo: $('selModo').value,
            plantilla: $('selPlantilla').value || undefined,
            // Colores, fuente y posición tal cual están en pantalla (previsualización).
            overrides: window.AppPreview ? window.AppPreview.overrides() : undefined,
            titulo: 'Subitor',
        });
    },
};

window.AppExport = AppExport;
window.construirSRT = construirSRT;
window.formatoSRT = formatoSRT;

'use strict';

// Mismos defaults del Style ASS (src/main/ass.js ASS_DEFAULTS) para que el
// preview coincida con el export cuando el modo no define alineación/márgenes.
const ASS_PREVIEW_DEFAULT = { alignment: 2, marginL: 10, marginR: 10, marginV: 40 };

// Altura aproximada de la barra nativa de <video controls>. En la posición "abajo" se
// eleva el subtítulo este tanto para que la barra de reproducción no lo tape. Es un
// añadido SOLO del preview (el ASS exportado no lleva controles), no del estilo ASS.
const CONTROLES_VIDEO_PX = 56;

// Fuentes de reserva por si el IPC de estilos falla (las 7 de Windows 10/11).
const FUENTES_FALLBACK = [
    { valor: 'Arial', etiqueta: 'Arial', comun: true },
    { valor: 'Verdana', etiqueta: 'Verdana', comun: true },
    { valor: 'Tahoma', etiqueta: 'Tahoma', comun: true },
    { valor: 'Trebuchet MS', etiqueta: 'Trebuchet MS', comun: true },
    { valor: 'Georgia', etiqueta: 'Georgia (serif)', comun: true },
    { valor: 'Impact', etiqueta: 'Impact', comun: true },
    { valor: 'Courier New', etiqueta: 'Courier New (mono)', comun: true },
];

const RESOLVER_DELAY_MS = 80;

// Fuente de reserva. El valor definitivo lo manda el proceso principal
// (ass.js FUENTE_SEGURA); esta es solo la red de seguridad por si falla el IPC.
const FUENTE_SEGURA = 'Arial';

// Preview de subtítulos sobre el video. Traduce el estilo ASS a CSS en vivo para que
// lo que ves coincida con el ASS exportado. El estilo NUNCA se calcula aquí: lo pide
// al proceso principal (src/main/ass.js resolverEstilo, vía IPC), la MISMA función que
// usa el export. El renderer solo traduce el resultado a CSS.
const AppPreview = {
    overlay: null,
    texto: null,
    videoEl: null,
    estilos: { modos: {}, plantillas: {}, fuentes: [], posiciones: {} },
    estilo: null,
    _ctx: null,
    _clave: null,
    _timerOcultar: null,
    _timerResolver: null,
    _pendiente: null,
    _activa: false,
    _ciclo: 0,
    _generacionFade: 0,
    _contexto: null,
    _escuchas: [],
    _generacionEstilo: 0,
    _inicializacion: null,
    _observadorTamanio: null,

    init() {
        this._limpiar();
        this._activa = true;
        this._inicializacion = this._iniciar(this._ciclo);
        return this._inicializacion;
    },

    async _iniciar(ciclo) {
        const revisionInicial = this._generacionEstilo;
        this.overlay = $('videoOverlay');
        this.texto = $('subTexto');
        this.videoEl = $('videoPlayer');
        try {
            const est = await window.subitor.getEstilos();
            if (!this._vigente(ciclo)) return;
            if (est) this.estilos = est;
        } catch (e) {
            console.error('No se pudieron cargar los estilos para el preview:', e);
        }
        if (!this._vigente(ciclo)) return;
        this._poblarFuentes();
        this._wire();
        // La escala depende del tamaño visible del frame: aún no se conoce al arrancar.
        this._escuchar(this.videoEl, 'loadedmetadata', () => this._aplicarEstilo());
        const sincronizarVideo = () => {
            const video = window.App.video, el = this.videoEl;
            if (!video || el.src !== video.url || (el.currentSrc && el.currentSrc !== video.url)) return;
            this._sync(el.currentTime);
        };
        for (const evento of ['seeking', 'seeked', 'pause', 'play']) this._escuchar(this.videoEl, evento, sincronizarVideo);
        this._escuchar(window, 'resize', () => this._aplicarEstilo());
        this._escuchar(window, 'pagehide', () => this.destruir());
        this._escuchar(window, 'beforeunload', () => this.destruir());
        if (typeof ResizeObserver === 'function' && this.videoEl) {
            this._observadorTamanio = new ResizeObserver(() => { if (this._vigente(ciclo)) this._aplicarEstilo(); });
            this._observadorTamanio.observe(this.videoEl);
        }
        // No sobrescribir una personalización hecha mientras llegaba el catálogo.
        await this.refrescarEstilo(revisionInicial === this._generacionEstilo);
    },

    _vigente(ciclo) {
        return this._activa && this._ciclo === ciclo;
    },

    _escuchar(elemento, evento, fn) {
        if (!elemento) return;
        const ciclo = this._ciclo;
        const handler = (e) => { if (this._vigente(ciclo)) return fn(e); };
        elemento.addEventListener(evento, handler);
        this._escuchas.push(() => elemento.removeEventListener(evento, handler));
    },

    _cancelarOcultacion() {
        this._generacionFade++;
        if (this._timerOcultar !== null) clearTimeout(this._timerOcultar);
        this._timerOcultar = null;
    },

    _cancelarResolver() {
        if (this._timerResolver !== null) clearTimeout(this._timerResolver);
        this._timerResolver = null;
    },

    _limpiar() {
        this._activa = false;
        this._ciclo++;
        this._generacionEstilo++;
        this._cancelarOcultacion();
        this._cancelarResolver();
        for (const quitar of this._escuchas) quitar();
        this._escuchas = [];
        if (this._observadorTamanio) this._observadorTamanio.disconnect();
        this._observadorTamanio = null;
        this._inicializacion = null;
        this._pendiente = null;
        this._contexto = null;
        this._clave = null;
    },

    destruir() {
        this._limpiar();
        if (this.overlay) this.overlay.hidden = true;
        if (this.texto) {
            this.texto.style.transitionDuration = '0s';
            this.texto.style.opacity = '0';
        }
    },

    // ======================== ESTILO (UI) ========================
    _wire() {
        // Cambiar de modo restaura su personalidad (color, fuente, posición).
        this._escuchar($('selModo'), 'change', () => this.refrescarEstilo(true));
        this._escuchar($('btnEstiloModo'), 'click', () => this.refrescarEstilo(true));
        this._escuchar($('selPlantilla'), 'change', () => this.refrescarEstilo(false));
        // 'input' en los color picker = arrastre en vivo; 'change' en los desplegables.
        this._escuchar($('colTexto'), 'input', () => this._programarEstilo());
        this._escuchar($('colContorno'), 'input', () => this._programarEstilo());
        this._escuchar($('selFuente'), 'change', () => this.refrescarEstilo(false));
        this._escuchar($('selPosicion'), 'change', () => this.refrescarEstilo(false));
    },

    _programarEstilo() {
        if (!this._activa) return;
        this._generacionEstilo++; // el input invalida una respuesta anterior antes del debounce
        this._cancelarResolver();
        const ciclo = this._ciclo;
        const timer = setTimeout(() => {
            if (!this._vigente(ciclo) || this._timerResolver !== timer) return;
            this._timerResolver = null;
            this.refrescarEstilo(false);
        }, RESOLVER_DELAY_MS);
        this._timerResolver = timer;
    },

    // Lo que el usuario ha personalizado; es lo que viaja al export ASS.
    overrides() {
        return {
            color: $('colTexto').value,
            colorContorno: $('colContorno').value,
            fuente: this._fuenteSegura($('selFuente').value),
            posicion: $('selPosicion').value || undefined,
        };
    },

    // Fuerza a terminar cualquier refresco pendiente y espera al resultado, para que
    // un export inmediato use los valores que hay en pantalla y no los anteriores.
    async esperar() {
        if (!this._activa) return;
        const ciclo = this._ciclo;
        if (this._inicializacion) await this._inicializacion;
        while (this._vigente(ciclo)) {
            if (this._timerResolver !== null) {
                this._cancelarResolver();
                this.refrescarEstilo(false);
            }
            const pendiente = this._pendiente;
            if (pendiente) await pendiente;
            if (this._timerResolver === null && this._pendiente === pendiente) return;
        }
    },

    refrescarEstilo(rellenarControles) {
        if (!this._activa) return Promise.resolve();
        this._cancelarResolver();
        this._pendiente = this._refrescarEstilo(rellenarControles, this._ciclo, ++this._generacionEstilo);
        return this._pendiente;
    },

    async _refrescarEstilo(rellenarControles, ciclo, generacion) {
        const vigente = () => this._vigente(ciclo) && this._generacionEstilo === generacion;
        const base = {
            modo: $('selModo').value || 'normal',
            plantilla: $('selPlantilla').value || undefined,
        };
        try {
            if (rellenarControles) {
                // Pide el estilo puro del modo y lo refleja en los controles, para que
                // color/fuente/posición que se toman del modo no sean inventados aquí.
                const delModo = await window.subitor.resolverEstilo(base);
                if (!vigente()) return;
                this._rellenarControles(delModo);
            }
            // Los overrides del usuario (color, fuente, posicion) van dentro de la key
            // 'overrides', NO mezclados en el nivel raíz. resolverEstilo() en ass.js
            // los espera en { modo, plantilla, overrides }, y overridesAss() los traduce.
            // El export.js ya hacía esto bien; aquí estaba la divergencia.
            const estilo = await window.subitor.resolverEstilo({
                ...base,
                overrides: this.overrides(),
            });
            if (!vigente()) return;
            this.estilo = estilo;
        } catch (e) {
            console.error('No se pudo resolver el estilo ASS:', e);
        }
        if (!vigente()) return;
        this._aplicarEstilo();
        this._sync();
    },

    _poblarFuentes() {
        const sel = $('selFuente');
        if (!sel) return;
        const catalogo = this._catalogo();
        sel.replaceChildren();
        for (const f of catalogo.filter((f) => f.comun || this._fuenteInstalada(f.valor))) {
            const op = document.createElement('option');
            op.value = f.valor;
            op.textContent = f.etiqueta;
            sel.appendChild(op);
        }
    },

    _catalogo() {
        const c = this.estilos.fuentes;
        return (c && c.length) ? c : FUENTES_FALLBACK;
    },

    // Última comprobación de la fuente: si la elegida no está en el catálogo o ya no
    // está instalada (p. ej. se desinstaló con la app abierta), se cae a la fuente
    // segura. El export usa exactamente este mismo valor, así que preview y ASS coinciden.
    _fuenteSegura(nombre) {
        const n = String(nombre == null ? '' : nombre).replace(/[,\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
        const segura = this.estilos.fuenteSegura || FUENTE_SEGURA;
        if (!n || n.length > 64) return segura;
        const f = this._catalogo().find((x) => x.valor === n);
        if (!f) return this._fuenteInstalada(n) ? n : segura;
        if (f.comun) return n;
        return this._fuenteInstalada(n) ? n : segura;
    },

    // Las fuentes no comunes (Roboto, Montserrat, Inter) solo se ofrecen si están
    // instaladas: si no, ni el preview ni libass podrían dibujarlas.
    // Se detectan midiendo en canvas: document.fonts.check() no sirve para fuentes
    // del sistema porque devuelve true aunque caiga al fallback.
    _fuenteInstalada(nombre) {
        try {
            if (!this._ctx) this._ctx = document.createElement('canvas').getContext('2d');
            if (!this._ctx) return false;
            return ['monospace', 'serif', 'sans-serif'].some((base) => {
                this._ctx.font = '72px ' + base;
                const anchoBase = this._ctx.measureText('Subitor 123').width;
                this._ctx.font = '72px "' + nombre + '", ' + base;
                return this._ctx.measureText('Subitor 123').width !== anchoBase;
            });
        } catch (e) {
            return false;
        }
    },

    _rellenarControles(estilo) {
        $('colTexto').value = this._assAHex(estilo.primary);
        $('colContorno').value = this._assAHex(estilo.outlineColour);
        const sel = $('selFuente');
        const fuente = this._fuenteSegura(estilo.fontname);
        if (sel) {
            // Un proyecto puede usar una fuente resuelta por main que no figuraba
            // en el catálogo inicial. El selector no debe perderla al exportar.
            if (![...sel.options].some((o) => o.value === fuente)) {
                const op = document.createElement('option');
                op.value = op.textContent = fuente;
                sel.appendChild(op);
            }
            sel.value = fuente;
        }
        const porAlign = this.estilos.posicionPorAlignment || {};
        $('selPosicion').value = porAlign[String(estilo.alignment)] || 'abajo';
    },

    // ======================== PINTADO ========================
    // '&HAABBGGRR' (ASS) -> '#RRGGBB' (CSS)
    _assAHex(c) {
        let h = String(c || '&H00FFFFFF').replace(/^&H/, '');
        if (h.length === 6) h = '00' + h;
        if (h.length < 8) return '#ffffff';
        return '#' + h.slice(6, 8) + h.slice(4, 6) + h.slice(2, 4);
    },

    // Coordenadas CSS del frame object-fit: contain, excluyendo las bandas negras.
    _marcoVideo() {
        const v = this.videoEl;
        const medio = window.App.video;
        if (!v || !medio || v.src !== medio.url || (v.currentSrc && v.currentSrc !== medio.url) || !v.videoWidth || !v.videoHeight) return null;
        const cw = v.clientWidth, ch = v.clientHeight;
        if (!(cw > 0 && ch > 0)) return null;
        const factor = Math.min(cw / v.videoWidth, ch / v.videoHeight);
        const ancho = v.videoWidth * factor, alto = v.videoHeight * factor;
        return { ancho, alto, izquierda: (v.offsetLeft || 0) + (cw - ancho) / 2, arriba: (v.offsetTop || 0) + (ch - alto) / 2 };
    },

    _escala(marco = this._marcoVideo()) {
        return marco ? marco.alto / (this.estilos.resolucion || { alto: 1080 }).alto : 0.56;
    },

    // Estilo resuelto por el main; si el IPC falló, se replica la fusión base + plantilla.
    _estilo() {
        if (this.estilo) return this.estilo;
        const modo = $('selModo').value || 'normal';
        const modos = this.estilos.modos || {};
        const base = modos[modo] || modos.normal || {};
        const plant = $('selPlantilla').value || '';
        const pp = (this.estilos.plantillas || {})[plant];
        return pp && pp.estiloOverrides ? Object.assign({}, base, pp.estiloOverrides) : Object.assign({}, base);
    },

    _aplicarEstilo() {
        if (!this._activa || !this.texto || !this.overlay) return;
        const conf = this._estilo();
        const marco = this._marcoVideo(), scale = this._escala(marco);
        const scaleX = marco ? marco.ancho / (this.estilos.resolucion || { ancho: 1920 }).ancho : scale;

        const st = this.texto.style;
        st.fontFamily = '"' + this._fuenteSegura(conf.fontname) + '", Arial, sans-serif';
        const tam = (conf.fontsize || 48) * scale;
        st.fontSize = (marco ? tam : Math.max(14, Math.round(tam))) + 'px';
        st.color = this._assAHex(conf.primary);
        st.fontWeight = conf.bold === -1 ? '700' : '400';
        st.fontStyle = conf.italic ? 'italic' : 'normal';

        const pxOutline = Math.max(1, Math.round((conf.outline || 0) * scale));
        st.webkitTextStroke = pxOutline > 1 ? pxOutline + 'px ' + this._assAHex(conf.outlineColour) : '';

        const shadow = conf.shadow > 0 ? Math.max(1, Math.round(conf.shadow * scale)) : 0;
        st.textShadow = shadow > 0 ? `0 ${shadow}px ${shadow * 1.4}px rgba(0,0,0,.9)` : 'none';

        // Alineación ASS (1-9): col 1 izq / 2 centro / 3 der; fila 1 abajo / 2 medio / 3 arriba.
        // .overlay es flex-direction: column => justify-content = vertical (fila), align-items = horizontal (col).
        // Margenes con los mismos defaults ASS (10,10,40 @1080) para coincidir con el export.
        const al = conf.alignment || ASS_PREVIEW_DEFAULT.alignment;
        const col = (al - 1) % 3;
        const fila = Math.floor((al - 1) / 3);
        const mV = conf.marginV != null ? conf.marginV : ASS_PREVIEW_DEFAULT.marginV;
        const mL = conf.marginL != null ? conf.marginL : ASS_PREVIEW_DEFAULT.marginL;
        const mR = conf.marginR != null ? conf.marginR : ASS_PREVIEW_DEFAULT.marginR;
        const cont = this.overlay.style;
        cont.left = (marco ? marco.izquierda : 0) + 'px';
        cont.top = (marco ? marco.arriba : 0) + 'px';
        cont.width = marco ? marco.ancho + 'px' : '100%';
        cont.height = marco ? marco.alto + 'px' : '100%';
        cont.right = cont.bottom = 'auto';
        cont.justifyContent = ['flex-end', 'center', 'flex-start'][fila];
        cont.alignItems = ['flex-start', 'center', 'flex-end'][col];
        // Los 4 márgenes se fijan siempre: el padding por defecto de .overlay
        // (0 4% 8%) desplazaría el subtítulo en la posición central.
        cont.paddingTop = fila === 2 ? Math.round(mV * scale) + 'px' : '0px';
        // En "abajo" se suma la altura de la barra de controles para no quedar tapado.
        cont.paddingBottom = fila === 0 ? Math.round(mV * scale) + CONTROLES_VIDEO_PX + 'px' : '0px';
        cont.paddingLeft = Math.round(mL * scaleX) + 'px';
        cont.paddingRight = Math.round(mR * scaleX) + 'px';
    },

    // ======================== TEXTO Y FADE ========================
    update(t) {
        this._sync(t);
    },

    refresh() {
        if (!this._activa) return;
        this._cancelarOcultacion();
        this._clave = null;
        this._sync(window.App.current);
    },

    _contextoActual() {
        const app = window.App;
        return [app.pistas, app.pistaActiva, app.pistas && app.pistas[app.pistaActiva], app.subs, app.video];
    },

    _mismoContexto(a, b) {
        return !!a && a.every((valor, i) => valor === b[i]);
    },

    _sync(tiempo) {
        if (!this._activa || !this.overlay || !this.texto) return;
        const contexto = this._contextoActual();
        if (!this._mismoContexto(this._contexto, contexto)) {
            this._cancelarOcultacion();
            this._contexto = contexto;
        }
        const t = tiempo != null ? tiempo : window.App.current;
        const textos = window.App.subs.filter((x) => t >= x.start && t < x.end)
            .map((s) => String(s.text || '')).filter((texto) => texto.trim());
        // Con el estilo global de Subitor, abajo los eventos posteriores quedan
        // encima del primero; centro y arriba conservan el orden de lectura.
        if ((this._estilo().alignment || 2) <= 3) textos.reverse();
        const texto = textos.join('\n');
        if (!texto) {
            if (!this.overlay.hidden) this._desvanecer();
            return;
        }
        const saliendo = this._timerOcultar !== null || this.texto.style.opacity === '0';
        // También con overlay visible: aún puede estar terminando la salida de A.
        this._cancelarOcultacion();
        if (texto !== this._clave) {
            this._clave = texto;
            this.texto.textContent = texto;
        }
        if (this.overlay.hidden) this._aparecer();
        else {
            // Interrumpir una salida no fuerza opacidad cero ni un nuevo reflow.
            if (saliendo) this.texto.style.transitionDuration = (Math.max(0, Math.round(this._estilo().fadeIn) || 0) / 1000) + 's';
            this.texto.style.opacity = '1';
        }
    },

    // Fade de entrada del modo actual: el mismo \fad(entrada,salida) que se exporta.
    _aparecer() {
        const ms = Math.max(0, Math.round(this._estilo().fadeIn) || 0);
        this._cancelarOcultacion();
        const st = this.texto.style;
        st.transitionDuration = (ms / 1000) + 's';
        st.opacity = '0';
        this.overlay.hidden = false;
        void this.texto.offsetWidth; // reflow: obliga a arrancar la transición
        st.opacity = '1';
    },

    // Fade de salida del modo actual. El overlay se oculta al terminar la transición.
    _desvanecer() {
        if (this._timerOcultar !== null) return; // no retrasar el fade en cada timeupdate
        const ms = Math.max(0, Math.round(this._estilo().fadeOut) || 0);
        const st = this.texto.style;
        st.transitionDuration = (ms / 1000) + 's';
        st.opacity = '0';
        if (!ms) { this.overlay.hidden = true; return; }
        const generacion = this._generacionFade, ciclo = this._ciclo;
        const overlay = this.overlay, texto = this.texto, contexto = this._contexto;
        const timer = setTimeout(() => {
            if (!this._vigente(ciclo) || generacion !== this._generacionFade || this._timerOcultar !== timer) return;
            this._timerOcultar = null;
            if (overlay !== this.overlay || texto !== this.texto || !this._mismoContexto(contexto, this._contextoActual())) return;
            overlay.hidden = true;
        }, ms);
        this._timerOcultar = timer;
    },
};

window.AppPreview = AppPreview;

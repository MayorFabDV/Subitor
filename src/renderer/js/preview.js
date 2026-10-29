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

    async init() {
        this.overlay = $('videoOverlay');
        this.texto = $('subTexto');
        this.videoEl = $('videoPlayer');
        try {
            const est = await window.subitor.getEstilos();
            if (est) this.estilos = est;
        } catch (e) {
            console.error('No se pudieron cargar los estilos para el preview:', e);
        }
        this._poblarFuentes();
        this._wire();
        // La escala depende del tamaño visible del frame: aún no se conoce al arrancar.
        if (this.videoEl) this.videoEl.addEventListener('loadedmetadata', () => this._aplicarEstilo());
        window.addEventListener('resize', () => this._aplicarEstilo());
        await this.refrescarEstilo(true);
    },

    // ======================== ESTILO (UI) ========================
    _wire() {
        // Cambiar de modo restaura su personalidad (color, fuente, posición).
        $('selModo').addEventListener('change', () => this.refrescarEstilo(true));
        $('btnEstiloModo').addEventListener('click', () => this.refrescarEstilo(true));
        $('selPlantilla').addEventListener('change', () => this.refrescarEstilo(false));
        // 'input' en los color picker = arrastre en vivo; 'change' en los desplegables.
        $('colTexto').addEventListener('input', () => this._programarEstilo());
        $('colContorno').addEventListener('input', () => this._programarEstilo());
        $('selFuente').addEventListener('change', () => this.refrescarEstilo(false));
        $('selPosicion').addEventListener('change', () => this.refrescarEstilo(false));
    },

    _programarEstilo() {
        if (this._timerResolver) clearTimeout(this._timerResolver);
        this._timerResolver = setTimeout(() => {
            this._timerResolver = null;
            this.refrescarEstilo(false);
        }, RESOLVER_DELAY_MS);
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
        if (this._timerResolver) {
            clearTimeout(this._timerResolver);
            this._timerResolver = null;
            this.refrescarEstilo(false);
        }
        if (this._pendiente) await this._pendiente;
    },

    refrescarEstilo(rellenarControles) {
        this._pendiente = this._refrescarEstilo(rellenarControles);
        return this._pendiente;
    },

    async _refrescarEstilo(rellenarControles) {
        const base = {
            modo: $('selModo').value || 'normal',
            plantilla: $('selPlantilla').value || undefined,
        };
        try {
            if (rellenarControles) {
                // Pide el estilo puro del modo y lo refleja en los controles, para que
                // color/fuente/posición que se toman del modo no sean inventados aquí.
                const delModo = await window.subitor.resolverEstilo(base);
                this._rellenarControles(delModo);
            }
            // Los overrides del usuario (color, fuente, posicion) van dentro de la key
            // 'overrides', NO mezclados en el nivel raíz. resolverEstilo() en ass.js
            // los espera en { modo, plantilla, overrides }, y overridesAss() los traduce.
            // El export.js ya hacía esto bien; aquí estaba la divergencia.
            this.estilo = await window.subitor.resolverEstilo({
                ...base,
                overrides: this.overrides(),
            });
        } catch (e) {
            console.error('No se pudo resolver el estilo ASS:', e);
        }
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
        if (sel && [...sel.options].some((o) => o.value === fuente)) sel.value = fuente;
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

    // Escala = altura VISIBLE del frame (sin letterbox de object-fit: contain)
    // relativa al lienzo ASS 1080px. Así el tamaño coincide con el ASS exportado.
    _escala() {
        const v = this.videoEl;
        if (!v || !v.videoWidth || !v.videoHeight) return 0.56;
        const cw = v.clientWidth, ch = v.clientHeight;
        if (cw <= 0 || ch <= 0) return 0.56;
        const ar = v.videoWidth / v.videoHeight;
        const visH = cw / ch > ar ? ch : cw / ar;
        return Math.min(Math.max(visH / 1080, 0.35), 1.2);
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
        if (!this.texto) return;
        const conf = this._estilo();
        const scale = this._escala();

        const st = this.texto.style;
        st.fontFamily = '"' + this._fuenteSegura(conf.fontname) + '", Arial, sans-serif';
        st.fontSize = Math.max(14, Math.round((conf.fontsize || 48) * scale)) + 'px';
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
        cont.justifyContent = ['flex-end', 'center', 'flex-start'][fila];
        cont.alignItems = ['flex-start', 'center', 'flex-end'][col];
        // Los 4 márgenes se fijan siempre: el padding por defecto de .overlay
        // (0 4% 8%) desplazaría el subtítulo en la posición central.
        cont.paddingTop = fila === 2 ? Math.round(mV * scale) + 'px' : '0px';
        // En "abajo" se suma la altura de la barra de controles para no quedar tapado.
        cont.paddingBottom = fila === 0 ? Math.round(mV * scale) + CONTROLES_VIDEO_PX + 'px' : '0px';
        cont.paddingLeft = Math.round(mL * scale) + 'px';
        cont.paddingRight = Math.round(mR * scale) + 'px';
    },

    // ======================== TEXTO Y FADE ========================
    update(t) {
        this._sync(t);
    },

    refresh() {
        this._clave = null;
        this._sync(window.App.current);
    },

    _sync(tiempo) {
        if (!this.overlay) return;
        const t = tiempo != null ? tiempo : window.App.current;
        const s = window.App.subs.find((x) => t >= x.start && t < x.end);
        const texto = s ? String(s.text || '').trim() : '';
        if (!texto) {
            if (!this.overlay.hidden) this._desvanecer();
            return;
        }
        if (texto !== this._clave) {
            this._clave = texto;
            this.texto.textContent = texto;
        }
        if (this.overlay.hidden) this._aparecer();
        else this.texto.style.opacity = '1';
    },

    // Fade de entrada del modo actual: el mismo \fad(entrada,salida) que se exporta.
    _aparecer() {
        const ms = Math.max(0, Math.round(this._estilo().fadeIn) || 0);
        if (this._timerOcultar) {
            clearTimeout(this._timerOcultar);
            this._timerOcultar = null;
        }
        const st = this.texto.style;
        st.transitionDuration = (ms / 1000) + 's';
        st.opacity = '0';
        this.overlay.hidden = false;
        void this.texto.offsetWidth; // reflow: obliga a arrancar la transición
        st.opacity = '1';
    },

    // Fade de salida del modo actual. El overlay se oculta al terminar la transición.
    _desvanecer() {
        const ms = Math.max(0, Math.round(this._estilo().fadeOut) || 0);
        if (this._timerOcultar) clearTimeout(this._timerOcultar);
        const st = this.texto.style;
        st.transitionDuration = (ms / 1000) + 's';
        st.opacity = '0';
        this._timerOcultar = setTimeout(() => {
            this.overlay.hidden = true;
            this._timerOcultar = null;
        }, ms);
    },
};

window.AppPreview = AppPreview;

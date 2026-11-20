'use strict';

const AppPlayer = {
    el: null,
    onTime: null,

    init(videoEl) {
        this.el = videoEl;
        if (!this.el) return;
        this.el.addEventListener('timeupdate', () => {
            const video = window.App.video;
            if (!video || this.el.src !== video.url || (this.el.currentSrc && this.el.currentSrc !== video.url)) return;
            window.App.current = this.el.currentTime;
            if (this.onTime) this.onTime(this.el.currentTime);
        });
    },

    prepararMedio(url, { vigente = () => true, cancelarAl = () => {}, timeoutMs = 8000 } = {}) {
        if (!/^subitor:\/\/[^/]+\/$/.test(url)) return Promise.reject(new Error('URL multimedia de proyecto inválida.'));
        const prueba = document.createElement('video');
        return new Promise((resolve, reject) => {
            let terminado = false;
            let timer;
            const limpiar = () => {
                clearTimeout(timer);
                prueba.removeEventListener('loadeddata', listo);
                prueba.removeEventListener('error', error);
                try { prueba.pause(); prueba.removeAttribute('src'); prueba.load(); } catch (e) {}
            };
            const finalizar = (medio, fallo) => {
                if (terminado) return;
                terminado = true;
                limpiar();
                if (fallo) reject(fallo);
                else resolve(medio);
            };
            const error = () => finalizar({ url: null, duracion: 0, aviso: 'El medio no se puede reproducir en este equipo.' });
            const listo = () => {
                if (!vigente()) { finalizar(null); return; }
                if (!Number.isFinite(prueba.duration) || prueba.duration <= 0) { error(); return; }
                finalizar({ url, duracion: prueba.duration, aviso: null });
            };
            prueba.addEventListener('loadeddata', listo);
            prueba.addEventListener('error', error);
            cancelarAl(() => finalizar(null));
            if (terminado) return;
            timer = setTimeout(error, timeoutMs);
            try {
                prueba.preload = 'auto'; prueba.muted = true;
                prueba.src = url;
                prueba.load();
            } catch (e) { finalizar(null, e); }
        });
    },

    getTime() {
        return this.el ? this.el.currentTime : 0;
    },

    setTime(t) {
        if (!this.el) return;
        try {
            this.el.currentTime = t;
            window.App.current = t;
            if (this.onTime) this.onTime(t);
        } catch (e) {}
    },

    seekBy(delta) {
        this.setTime(this.getTime() + delta);
    },

    play() { if (this.el) this.el.play().catch(() => {}); },
    pause() { if (this.el) this.el.pause(); },
    togglePlay() {
        if (!this.el) return;
        if (this.el.paused) this.play();
        else this.pause();
    },
};

window.AppPlayer = AppPlayer;

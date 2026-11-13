'use strict';

// Timeline: bloques de subtítulos posicionados por tiempo, clic para buscar,
// arrastre de bordes para ajustar inicio/fin. Sin librerías.
const AppTimeline = {
    track: null,
    playhead: null,
    drag: null,
    callbacks: { onSeek: null, onSelect: null, onEdit: null, onDragStart: null, onDragEnd: null },

    init() {
        this.track = $('timelineTrack');
        this.playhead = document.createElement('div');
        this.playhead.id = 'playhead';
        this.track.appendChild(this.playhead);

        this.track.addEventListener('mousedown', (e) => {
            if (e.target.classList.contains('timeline-block') ||
                e.target.classList.contains('hd')) return;
            const t = this._timeFromEvent(e);
            if (this.callbacks.onSeek) this.callbacks.onSeek(t);
        });
    },

    setCallbacks(cb) {
        this.callbacks = Object.assign(this.callbacks, cb);
    },

    total() {
        const dur = window.App.video ? window.App.video.dur : 0;
        if (dur > 0) return dur;
        const ultimo = window.App.subs[window.App.subs.length - 1];
        return Math.max(ultimo ? ultimo.end + 2 : 10, 10);
    },

    render() {
        const total = this.total();
        if (total <= 0 || !this.track) return;

        this.track.querySelectorAll('.timeline-block').forEach((b) => b.remove());
        const dur = window.App.video ? window.App.video.dur : 0;

        window.App.subs.forEach((s) => {
            const block = document.createElement('div');
            block.className = 'timeline-block' + (s.id === window.App.selectedId ? ' activo' : '');
            block.style.left = (s.start / total) * 100 + '%';
            block.style.width = Math.max(((s.end - s.start) / total) * 100, 0.6) + '%';
            block.dataset.id = s.id;

            const hdIzq = document.createElement('div');
            hdIzq.className = 'hd izq';
            const hdDer = document.createElement('div');
            hdDer.className = 'hd der';

            block.addEventListener('mousedown', (e) => {
                if (e.target.classList.contains('hd')) {
                    this._startDrag(e, s.id, e.target.classList.contains('izq') ? 'start' : 'end');
                } else if (this.callbacks.onSelect) {
                    this.callbacks.onSelect(s.id);
                }
            });

            hdIzq.addEventListener('mousedown', (e) => this._startDrag(e, s.id, 'start'));
            hdDer.addEventListener('mousedown', (e) => this._startDrag(e, s.id, 'end'));

            block.append(hdIzq, hdDer);
            this.track.appendChild(block);
        });

        this._movePlayhead();
    },

    _startDrag(e, id, edge) {
        e.stopPropagation();
        if (e.button != null && e.button !== 0) return;
        this.finalizarArrastre();
        const transaccion = this.callbacks.onDragStart ? this.callbacks.onDragStart(id, edge) : null;
        if (this.callbacks.onDragStart && !transaccion) return;
        const drag = {
            id, edge, transaccion, x0: e.clientX,
            pista: window.App.pistas[window.App.pistaActiva], subs: window.App.subs,
        };
        this.drag = drag;
        const handler = (ev) => {
            if (this.drag !== drag) return;
            if (ev.buttons === 0 || window.App.pistas[window.App.pistaActiva] !== drag.pista ||
                window.App.subs !== drag.subs || drag.pista.subs !== drag.subs) {
                this.finalizarArrastre();
                return;
            }
            const t = transaccion && ev.clientX === drag.x0 ? transaccion.valorInicial : this._timeFromEvent(ev);
            try {
                if (this.callbacks.onEdit) this.callbacks.onEdit(id, edge, t, transaccion);
            } catch (error) {
                this.finalizarArrastre(true);
                console.error('Error durante el arrastre:', error);
            }
        };
        const up = () => this.finalizarArrastre();
        const visibility = () => { if (document.hidden) this.finalizarArrastre(); };
        const key = (ev) => {
            if (this.drag !== drag || ['Shift', 'Control', 'Alt', 'Meta'].includes(ev.key)) return;
            if (ev.key === 'Escape') {
                ev.preventDefault();
                this.finalizarArrastre(true);
            } else this.finalizarArrastre();
        };
        drag.limpiar = () => {
            window.removeEventListener('mousemove', handler);
            window.removeEventListener('mouseup', up);
            window.removeEventListener('blur', up);
            window.removeEventListener('pagehide', up);
            window.removeEventListener('beforeunload', up);
            window.removeEventListener('contextmenu', up);
            window.removeEventListener('keydown', key, true);
            document.removeEventListener('visibilitychange', visibility);
        };
        window.addEventListener('mousemove', handler);
        window.addEventListener('mouseup', up);
        window.addEventListener('blur', up);
        window.addEventListener('pagehide', up);
        window.addEventListener('beforeunload', up);
        window.addEventListener('contextmenu', up);
        window.addEventListener('keydown', key, true);
        document.addEventListener('visibilitychange', visibility);
    },

    finalizarArrastre(cancelar = false) {
        const drag = this.drag;
        if (!drag) return;
        this.drag = null;
        drag.limpiar();
        if (this.callbacks.onDragEnd) this.callbacks.onDragEnd(drag.transaccion, cancelar);
    },

    _timeFromEvent(e) {
        const rect = this.track.getBoundingClientRect();
        const total = this.total();
        const frac = (e.clientX - rect.left) / rect.width;
        if (rect.width <= 0 || !Number.isFinite(frac)) return NaN;
        return Math.min(Math.max(0, frac * total), total);
    },

    movePlayhead() {
        if (this.playhead) this._movePlayhead();
    },

    _movePlayhead() {
        const total = this.total();
        const t = Math.min(window.App.current, total);
        this.playhead.style.left = (total > 0 ? (t / total) * 100 : 0) + '%';
    },
};

window.AppTimeline = AppTimeline;

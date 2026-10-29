'use strict';

// Timeline: bloques de subtítulos posicionados por tiempo, clic para buscar,
// arrastre de bordes para ajustar inicio/fin. Sin librerías.
const AppTimeline = {
    track: null,
    playhead: null,
    drag: null, // { id, edge, x0 }
    callbacks: { onSeek: null, onSelect: null, onEdit: null },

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
        this.drag = { id, edge, x0: e.clientX };
        const handler = (ev) => {
            if (!this.drag) return;
            const t = this._timeFromEvent(ev);
            if (this.callbacks.onEdit) this.callbacks.onEdit(this.drag.id, this.drag.edge, t);
        };
        const up = () => {
            this.drag = null;
            window.removeEventListener('mousemove', handler);
            window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', handler);
        window.addEventListener('mouseup', up);
    },

    _timeFromEvent(e) {
        const rect = this.track.getBoundingClientRect();
        const total = this.total();
        const frac = (e.clientX - rect.left) / rect.width;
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
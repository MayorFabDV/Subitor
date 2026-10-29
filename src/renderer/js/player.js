'use strict';

const AppPlayer = {
    el: null,
    onTime: null,

    init(videoEl) {
        this.el = videoEl;
        if (!this.el) return;
        this.el.addEventListener('timeupdate', () => {
            window.App.current = this.el.currentTime;
            if (this.onTime) this.onTime(this.el.currentTime);
        });
    },

    getTime() {
        return this.el ? this.el.currentTime : 0;
    },

    setTime(t) {
        if (!this.el) return;
        try { this.el.currentTime = t; window.App.current = t; } catch (e) {}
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
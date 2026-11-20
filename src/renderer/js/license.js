'use strict';

// Estado global compartido por todos los módulos del renderer.
// Pistas: original (idioma de origen) y traduccion (inglés). `subs` es SIEMPRE la pista
// activa (misma referencia que pistas[pistaActiva].subs); el resto del código trabaja
// contra `subs` sin saber de pistas. Cada pista guarda su propia `base` (transcripción
// sin limitar palabras) para que el selector "Palabras" funcione por separado.
window.App = {
    estado: null,        // respuesta de subitor:get-estado
    video: null,         // { url, ruta, nombre, dur }
    videoReferencia: null, // Referencia guardada cuando el medio no se puede previsualizar.
    pistas: {
        original: { subs: [], base: null },
        traduccion: { subs: [], base: null },
    },
    pistaActiva: 'original',
    subs: [],            // === pistas[pistaActiva].subs; [{ id, start, end, text }]
    selectedId: null,
    current: 0,          // playhead (seg)
};
window.App.subs = window.App.pistas[window.App.pistaActiva].subs;

const $ = (id) => document.getElementById(id);

const AppLicense = {
    async refresh(vigente = () => true) {
        const est = await window.subitor.getEstado();
        if (!vigente()) return est;
        window.App.estado = est;
        this._render();
        return est;
    },

    isPremium() {
        return !!(window.App.estado && window.App.estado.premium);
    },

    async activar(codigo) {
        const r = await window.subitor.activarLicencia({ codigo });
        if (r.ok) await this.refresh();
        return r;
    },

    _render() {
        const est = window.App.estado;
        if (!est) return;

        const pill = $('estadoPill');
        pill.textContent = est.premium ? 'Premium' : 'Free';
        pill.className = 'pill ' + (est.premium ? 'pill-premium' : 'pill-free');

        $('cuotaTexto').textContent = est.premium
            ? 'Uso ilimitado'
            : `Transcripciones hoy: ${est.cuota.usadas}/${est.cuota.limiteDiario} (premium = ilimitado)`;

        const sel = $('selModelo');
        const previo = sel.value;
        sel.innerHTML = '';
        (est.modelosPermitidos || []).forEach((m) => {
            const opt = document.createElement('option');
            opt.value = m.nombre;
            opt.textContent = m.nombre + (m.tamano > 0 ? ` (${(m.tamano / (1024 * 1024)).toFixed(0)} MB)` : '');
            sel.appendChild(opt);
        });
        if (previo && [...sel.options].some((o) => o.value === previo)) sel.value = previo;

        // El desplegable de modelos se acaba de reconstruir: el botón de traducir
        // depende del modelo elegido (los .en no pueden traducir).
        if (typeof actualizarBotonTraducir === 'function') actualizarBotonTraducir();

        $('btnExportarASS').disabled = !est.premium;

        const aviso = $('avisoBinarios');
        const ok = est.binariosOk;
        if (!ok.whisper || !ok.ffmpeg || !ok.ffprobe) {
            const faltan = ['whisper', 'ffmpeg', 'ffprobe'].filter((k) => !ok[k]).join(', ');
            aviso.hidden = false;
            aviso.textContent = `Faltan binarios: ${faltan}. Ejecuta: powershell -File scripts/sync-binaries.ps1 (copia los binarios desde Loquendo Studio).`;
        } else {
            aviso.hidden = true;
        }
    },
};

window.AppLicense = AppLicense;

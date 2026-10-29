'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// Cuota diaria de transcripciones en modo FREE. Se persiste en userData.
// La validación vive EN EL PROCESO PRINCIPAL (nunca en el renderer).
const LIMITE_DIARIO = 3;

function archivoQuota() {
    return path.join(app.getPath('userData'), 'quota.json');
}

function asegurarUserData() {
    const dir = app.getPath('userData');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function hoy() {
    return new Date().toISOString().slice(0, 10);
}

function leer() {
    try {
        const data = JSON.parse(fs.readFileSync(archivoQuota(), 'utf8'));
        if (data.fecha === hoy()) {
            return { fecha: data.fecha, usadas: data.usadas || 0 };
        }
    } catch (e) { /* archivo ausente/corrupto -> se omite */ }
    return { fecha: hoy(), usadas: 0 };
}

function guardar(q) {
    asegurarUserData();
    fs.writeFileSync(archivoQuota(), JSON.stringify(q, null, 2), 'utf8');
}

// Consume una transcripción. Si premium: siempre ok. Si no: respeta límite diario.
function consumir(premium) {
    if (premium) return { ok: true, usadas: -1, limiteDiario: -1 };
    const q = leer();
    if (q.usadas >= LIMITE_DIARIO) {
        return { ok: false, usadas: q.usadas, limiteDiario: LIMITE_DIARIO };
    }
    q.usadas += 1;
    guardar(q);
    return { ok: true, usadas: q.usadas, limiteDiario: LIMITE_DIARIO };
}

function estado() {
    const q = leer();
    return { usadas: q.usadas, limiteDiario: LIMITE_DIARIO };
}

module.exports = { consumir, estado, LIMITE_DIARIO };
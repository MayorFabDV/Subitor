'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// Licencia premium de pago único. MVP: esquema placeholder (checksum simple).
// El esquema real (claves firmadas con llave privada / verificación online opcional)
// está pendiente; la estructura de archivos y flujo ya queda lista.
const CODIGO_DEMO = 'SUBITOR-PREMIUM-DEMO-2026';

// Temporal: modelo de licencia desvinculado para desarrollo (todo desbloqueado).
// Poner en true para reactivar el paywall (ASS premium + cuota diaria free).
const LICENCIA_HABILITADA = false;

function archivoLicencia() {
    return path.join(app.getPath('userData'), 'license.json');
}

function asegurarUserData() {
    const dir = app.getPath('userData');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function leer() {
    try {
        const data = JSON.parse(fs.readFileSync(archivoLicencia(), 'utf8'));
        return { premium: !!data.premium, activado: data.activado || null, codigo: data.codigo || null };
    } catch (e) {
        return { premium: false, activado: null, codigo: null };
    }
}

function guardar(estado) {
    asegurarUserData();
    fs.writeFileSync(archivoLicencia(), JSON.stringify(estado, null, 2), 'utf8');
}

function isPremium() {
    if (!LICENCIA_HABILITADA) return true;
    return leer().premium;
}

// Validación MVP: código demo o formato SUBITOR-XXXX-XXXX-XXXX con checksum.
function validarCodigo(codigo) {
    const c = String(codigo || '').trim().toUpperCase();
    if (c === CODIGO_DEMO) return true;
    const match = c.match(/^SUBITOR-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})$/);
    if (!match) return false;
    const suma = (match[1] + match[2] + match[3]).split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return suma % 11 === 0;
}

function activar(codigo) {
    if (!validarCodigo(codigo)) return { ok: false, error: 'Código inválido' };
    const estado = { premium: true, activado: new Date().toISOString(), codigo: String(codigo).trim().toUpperCase() };
    guardar(estado);
    return { ok: true, estado };
}

module.exports = { leer, activar, isPremium, validarCodigo, CODIGO_DEMO };
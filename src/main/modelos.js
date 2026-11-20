'use strict';

// Identificadores, no rutas. Las variantes nuevas deben admitirse explícitamente.
const familias = ['tiny', 'tiny.en', 'base', 'base.en', 'small', 'small.en', 'medium', 'medium.en',
    'large', 'large-v1', 'large-v2', 'large-v3', 'large-v3-turbo', 'large-turbo'];
const cuantizaciones = ['', '-q2_k', '-q3_k', '-q4_0', '-q4_1', '-q4_k', '-q5_0', '-q5_1', '-q5_k', '-q6_k', '-q8_0'];
const nombres = new Set(familias.flatMap((familia) => cuantizaciones.map((q) => `ggml-${familia}${q}.bin`)));

function esNombreModelo(nombre) {
    return typeof nombre === 'string' && nombre.length <= 80 && nombres.has(nombre);
}

function validarNombreModelo(nombre) {
    if (!esNombreModelo(nombre)) throw new Error('Identificador de modelo no permitido.');
    return nombre;
}

module.exports = { esNombreModelo, validarNombreModelo };

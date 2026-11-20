'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const ass = require('../src/main/ass');
const ffmpeg = path.join(__dirname, '../resources/ffmpeg.exe');
const ejecutar = promisify(execFile);
const disponible = process.platform === 'win32' && fs.existsSync(ffmpeg);
const cue = (text) => ({ start: 0, end: 5, text });
// Referencia independiente: texto ASS escrito para libass, no pasa por el serializador.
function referencia(texto) {
    return ass.generar([cue('MARCADOR')]).replace('MARCADOR', texto);
}
async function renderizar(temporal, archivo, contenido) {
    fs.writeFileSync(path.join(temporal, archivo), contenido, 'utf8');
    const { stdout } = await ejecutar(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=1',
        '-vf', `setpts=PTS+1/TB,ass=filename=${archivo}`, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
    { cwd: temporal, encoding: 'buffer', maxBuffer: 4 * 1024 * 1024, timeout: 15000, windowsHide: true });
    assert.equal(stdout.length, 640 * 360 * 3);
    assert.ok(stdout.some((v) => v !== 0), 'el render debe contener glifos visibles');
    return stdout;
}

for (const [nombre, texto, textoAss] of [
    ['LF y tres líneas', 'AAA\nBBB\nCCC', 'AAA\\NBBB\\NCCC'],
    ['CRLF y CR', 'AAA\r\nBBB\rCCC', 'AAA\\NBBB\\NCCC'],
    ['secuencias literales', String.raw`A\NB\nC\hD`, 'A＼NB＼nC＼hD'],
    ['etiquetas, alpha y posición literales', String.raw`{\alpha&HFF&\pos(100,200)\i1}Visible`, String.raw`｛\alpha&HFF&\pos(100,200)\i1｝Visible`],
    ['llaves y barras', String.raw`{hola} C:\media\clip \fin`, String.raw`｛hola｝ C:\media\clip \fin`],
    ['barra junto al salto', 'AAA\\\nBBB', 'AAA\\\\NBBB'],
    ['mezcla Unicode y secuencias', 'Árbol\n' + String.raw`\N {\i1}ñ`, 'Árbol\\N＼N ｛\\i1｝ñ'],
]) {
    test(`F13 libass real: ${nombre} coincide píxel a píxel con la referencia`, { skip: !disponible, timeout: 30000 }, async () => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f13-'));
        try {
            const real = await renderizar(temporal, 'real.ass', ass.generar([cue(texto)]));
            const esperado = await renderizar(temporal, 'referencia.ass', referencia(textoAss));
            assert.equal(Buffer.compare(real, esperado), 0, 'libass debe dibujar el contenido literal sin ejecutar etiquetas del usuario');
        } finally { fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    });
}

test('F13 libass real: duplicar barras no escapa N y las etiquetas crudas sí cambian el render', { skip: !disponible, timeout: 30000 }, async () => {
    const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-f13-semantica-'));
    try {
        const doble = await renderizar(temporal, 'doble.ass', referencia(String.raw`AAA\\NBBB`));
        const literal = await renderizar(temporal, 'literal.ass', referencia('AAA\\＼NBBB'));
        assert.notEqual(Buffer.compare(doble, literal), 0, 'una doble barra no es un escape tipo JSON');
        const etiqueta = await renderizar(temporal, 'etiqueta.ass', referencia(String.raw`{\pos(100,200)}Visible`));
        const texto = await renderizar(temporal, 'texto.ass', referencia(String.raw`｛\pos(100,200)｝Visible`));
        assert.notEqual(Buffer.compare(etiqueta, texto), 0);
    } finally { fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

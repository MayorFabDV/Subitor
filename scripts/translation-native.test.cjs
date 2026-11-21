'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');
const raiz = path.join(__dirname, '..');
const electron = path.join(raiz, 'node_modules/electron/dist/electron.exe');
const requisitos = ['ffmpeg.exe', 'ffprobe.exe', 'whisper-cli.exe', 'models/ggml-small.bin'].map((p) => path.join(raiz, 'resources', p));

test('Traducción real Windows: botón → IPC seguro → Whisper --translate → pista Traducción, sin autocancelación',
    { skip: process.platform !== 'win32' || !fs.existsSync(electron) || requisitos.some((p) => !fs.existsSync(p)), timeout: 300000 }, async (t) => {
        const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode', 'subitor-translation-'));
        let hijo, salida = '', errores = '';
        try {
            const audio = path.join(temporal, 'espanol.wav');
            const ps = "Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; " +
                "$v=@($s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'es' }); " +
                "if($v.Count -eq 0){$s.Dispose();'SIN_VOZ_ES';exit 0}; $s.SelectVoice($v[0].VoiceInfo.Name); $s.Rate=-1; " +
                "$s.SetOutputToWaveFile('" + audio.replace(/'/g, "''") + "'); " +
                "$s.Speak('Buenos días. El tren llega mañana a las ocho. Muchas gracias.');$s.Dispose();'AUDIO_ES_OK'";
            const sintetizado = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 30000 });
            if (sintetizado.stdout.includes('SIN_VOZ_ES')) { t.skip('Requiere una voz SAPI local en español.'); return; }
            assert.ok(fs.statSync(audio).size > 44);
            const env = { ...process.env, SUBITOR_TRANSLATION_TEMP: temporal }; delete env.ELECTRON_RUN_AS_NODE;
            hijo = spawn(electron, [path.join(__dirname, 'fixtures/translation-electron.cjs')], { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
            hijo.stdout.on('data', (d) => { salida += d; }); hijo.stderr.on('data', (d) => { errores = (errores + d).slice(-12000); });
            const timer = setTimeout(() => hijo.kill('SIGKILL'), 240000);
            let codigo; try { [codigo] = await once(hijo, 'close'); } finally { clearTimeout(timer); }
            const traza = fs.existsSync(path.join(temporal, 'traza.jsonl')) ? fs.readFileSync(path.join(temporal, 'traza.jsonl'), 'utf8') : '';
            assert.equal(codigo, 0, errores + '\n' + traza);
            assert.match(salida, /TRANSLATION_REAL_PASS/, errores + '\n' + traza);
            const resultado = JSON.parse(fs.readFileSync(path.join(temporal, 'resultado.json'), 'utf8'));
            assert.equal(resultado.cancelaciones, 0); assert.equal(resultado.pistaActiva, 'traduccion');
            assert.equal(resultado.original[0].text, 'Original conservado'); assert.ok(resultado.traduccion.length);
            const texto = resultado.traduccion.map((s) => s.text).join(' ');
            assert.match(texto, /train/i); assert.match(texto, /tomorrow/i);
            console.log('Traducción real comprobada: ' + texto);
        } finally {
            if (hijo && hijo.exitCode == null && hijo.signalCode == null) {
                await promisify(execFile)(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(hijo.pid), '/T', '/F'],
                    { windowsHide: true, timeout: 5000 }).catch(() => {});
            }
            if (process.env.SUBITOR_CONSERVAR_TRAZA === '1') console.log('Evidencia de traducción: ' + temporal);
            else fs.rmSync(temporal, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

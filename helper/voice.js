// Spoken briefing: Kokoro (open-source neural TTS, runs on this Mac; no audio or text leaves it) reads the briefing's
// `spoken` script in the voice picked in Settings (default George). One file, ~/.homi/voice.wav, for the current briefing; made right after each
// briefing and on demand if missing. The model (~90 MB) downloads from Hugging Face once, on first use.
const fs = require('node:fs');
const path = require('node:path');

const VOICES = ['bm_george', 'bf_emma', 'am_michael', 'af_heart'];
const pending = new Map();
const plain = (t) => String(t || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '');
// Older briefings have no spoken script: fall back to the headline and the top three asks.
const script = (rc) => plain(rc.spoken || [rc.headline, ...(rc.waiting_on_you || []).slice(0, 3).map((a) => `${String(a.who).split(/[ ,]/)[0]}: ${a.todo || a.ask}.`)].join(' '));

// ponytail: loads the model for each file (~2 s) and lets it go, so the helper stays small between briefings.
function voiceFile(dir, rc, voice = VOICES[0]) {
  if (!VOICES.includes(voice)) voice = VOICES[0];
  const file = path.join(dir, 'voice.wav'), meta = path.join(dir, 'voice.json');
  try { if ((m => m.at === rc.at && m.voice === voice)(JSON.parse(fs.readFileSync(meta, 'utf8'))) && fs.existsSync(file)) return Promise.resolve(file); } catch { /* none yet */ }
  const key = rc.at + voice;
  if (!pending.has(key)) pending.set(key, (async () => {
    const { KokoroTTS } = await import('kokoro-js');
    const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
    const tmp = path.join(dir, 'voice.tmp.wav');
    await (await tts.generate(script(rc), { voice, speed: 1.1 })).save(tmp);
    fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file);
    fs.writeFileSync(meta, JSON.stringify({ at: rc.at, voice }), { mode: 0o600 });
    return file;
  })().finally(() => pending.delete(key)));
  return pending.get(key);
}

module.exports = { voiceFile, script, VOICES };

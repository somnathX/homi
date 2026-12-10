// Spoken briefing: Kokoro (open-source neural TTS, runs on this Mac; no audio or text leaves it) reads the briefing's
// `spoken` script in the "George" voice. One file, ~/.homi/voice.wav, for the current briefing; made right after each
// briefing and on demand if missing. The model (~90 MB) downloads from Hugging Face once, on first use.
const fs = require('node:fs');
const path = require('node:path');

const VOICE = 'bm_george';
const pending = new Map();
const plain = (t) => String(t || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '');
// Older briefings have no spoken script: fall back to the headline and the top three asks.
const script = (rc) => plain(rc.spoken || [rc.headline, ...(rc.waiting_on_you || []).slice(0, 3).map((a) => `${String(a.who).split(/[ ,]/)[0]}: ${a.todo || a.ask}.`)].join(' '));

// ponytail: loads the model for each file (~2 s) and lets it go, so the helper stays small between briefings.
function voiceFile(dir, rc) {
  const file = path.join(dir, 'voice.wav'), meta = path.join(dir, 'voice.json');
  try { if (JSON.parse(fs.readFileSync(meta, 'utf8')).at === rc.at && fs.existsSync(file)) return Promise.resolve(file); } catch { /* none yet */ }
  if (!pending.has(rc.at)) pending.set(rc.at, (async () => {
    const { KokoroTTS } = await import('kokoro-js');
    const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
    const tmp = path.join(dir, 'voice.tmp.wav');
    await (await tts.generate(script(rc), { voice: VOICE, speed: 1.1 })).save(tmp);
    fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file);
    fs.writeFileSync(meta, JSON.stringify({ at: rc.at, voice: VOICE }), { mode: 0o600 });
    return file;
  })().finally(() => pending.delete(rc.at)));
  return pending.get(rc.at);
}

module.exports = { voiceFile, script };

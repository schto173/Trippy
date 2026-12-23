// A natural voice and good speech recognition, both on this server: no account, nothing leaves it.
//   speaking: Supertonic 3 (31 languages)   hearing: Parakeet TDT v3 (25 European languages)
// The models (620 MB) are downloaded once into DATA_DIR/voice. They run in their own process, which stops
// when nobody has used it for a while, so the memory (about 1.3 GB) is only taken while someone is talking.
import { fork, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const HOST = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/';
export const MODELS = {
  speak: { dir: 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11', url: HOST + 'tts-models/', sha: '82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427' },
  hear: { dir: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', url: HOST + 'asr-models/', sha: 'a2bc508667e1016024d4a335627c1f3d866a0b9e70a2279fed299b18e756e3d1' },
};
const IDLE_MS = 10 * 60e3;

/** Download, check and unpack one model. It only appears under its final name when it is complete. */
async function install(root, m) {
  const tmp = path.join(root, `${m.dir}.part`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const file = path.join(tmp, 'model.tar.bz2');
  const res = await fetch(`${m.url}${m.dir}.tar.bz2`);
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  const hash = createHash('sha256');
  await pipeline(Readable.fromWeb(res.body), new Transform({ transform(c, _, cb) { hash.update(c); cb(null, c); } }), fs.createWriteStream(file));
  if (hash.digest('hex') !== m.sha) throw new Error('download is damaged');
  await new Promise((ok, no) => {
    const p = spawn('tar', ['-xjf', file, '-C', tmp], { stdio: ['ignore', 'ignore', 'inherit'] });
    p.on('error', no); p.on('exit', code => (code ? no(new Error(`tar stopped with ${code}`)) : ok()));
  });
  fs.renameSync(path.join(tmp, m.dir), path.join(root, m.dir));
  fs.rmSync(tmp, { recursive: true, force: true });
}

export function startVoice(root, { onReady = () => {}, idleMs = IDLE_MS } = {}) {
  const can = { speak: false, hear: false };
  let child = null, idle = null, seq = 0, crashes = 0;
  const waiting = new Map();

  (async () => {
    fs.mkdirSync(root, { recursive: true });
    for (const [what, m] of Object.entries(MODELS)) {
      for (let attempt = 1; !can[what] && attempt <= 3; attempt++) {
        try {
          if (!fs.existsSync(path.join(root, m.dir))) { console.log(`voice: downloading the model to ${what}…`); await install(root, m); }
          can[what] = true; console.log(`voice: ready to ${what}`); onReady();
        } catch (e) {
          console.warn(`voice: no model to ${what} yet: ${e.message}`);
          if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 60e3).unref());
        }
      }
    }
  })().catch(e => console.warn('voice is off:', e.message));

  const stop = () => { clearTimeout(idle); child?.kill(); child = null; };
  const work = (msg, timeoutMs = 60e3) => new Promise((resolve, reject) => {
    if (!child) {
      const c = child = fork(fileURLToPath(new URL('./voice-worker.js', import.meta.url)), [root], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'ignore', 'ipc'] });
      c.on('message', ({ id, error, ...r }) => { const w = waiting.get(id); if (!w) return; waiting.delete(id); clearTimeout(w.timer); if (error) w.reject(new Error(error)); else { crashes = 0; w.resolve(r); } });
      c.on('error', () => {});
      c.on('exit', () => {
        if (child === c) child = null;
        const lost = [...waiting].filter(([, w]) => w.child === c);
        for (const [id, w] of lost) { waiting.delete(id); clearTimeout(w.timer); w.reject(new Error('The voice stopped')); }
        // e.g. too little memory: go back to the phone's own voice instead of trying forever
        if (lost.length && ++crashes >= 3) { can.speak = can.hear = false; console.warn('voice: switched off after 3 crashes (too little memory?)'); onReady(); }
      });
    }
    clearTimeout(idle); idle = setTimeout(stop, idleMs); idle.unref();
    const id = ++seq, c = child;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('The voice took too long')); }, timeoutMs);
    waiting.set(id, { resolve, reject, timer, child: c });
    c.send({ id, ...msg });
  });

  const said = new Map(); // the same sentences come back a lot: keep the last ones
  return {
    can: () => ({ ...can }),
    stop,
    warm: () => (can.hear ? work({ op: 'warm' }) : null),
    async speak(text, lang) {
      if (!can.speak) throw new Error('No voice on this server');
      const key = `${lang}|${text}`;
      if (!said.has(key)) {
        const p = work({ op: 'speak', text, lang }).then(r => Buffer.from(r.mp3));
        said.set(key, p); p.catch(() => said.delete(key));
        if (said.size > 200) said.delete(said.keys().next().value);
      }
      return said.get(key);
    },
    /** pcm: 16 bit mono */
    async hear(pcm, rate) {
      if (!can.hear) throw new Error('No speech recognition on this server');
      return (await work({ op: 'hear', pcm, rate })).text;
    },
  };
}

// Speaking and listening. Both prefer the server's own models; the phone's are the fallback (offline, or not installed).
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
let post = null, can = () => ({});
/** post(path, body, type) -> Response; can() -> { speak, hear } */
export function setupSpeech(o) { post = o.post; can = o.can; }

// ---------- speaking ----------
/** Short pieces: the first one can start while the next is still being made. */
export function sentences(text, max = 220) {
  const clean = String(text).replace(/\p{Extended_Pictographic}/gu, '').replace(/[·•]/g, ',').replace(/\s+/g, ' ').trim();
  const out = [];
  for (let s of clean.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?](?=\S)[^.!?]*)*[.!?]*/g) || []) {
    s = s.trim();
    while (s.length > max) { // no full stop for a long time: cut at a comma or a space
      const cut = Math.max(s.lastIndexOf(', ', max) + 1, 0) || s.lastIndexOf(' ', max) || max;
      out.push(s.slice(0, cut).trim()); s = s.slice(cut).trim();
    }
    if (!/[\p{L}\p{N}]/u.test(s)) continue;
    // very short ones ("1.") sound better together with what follows
    if (out.length && out.at(-1).length < 25 && out.at(-1).length + s.length < max) out[out.length - 1] += ` ${s}`; else out.push(s);
  }
  return out;
}
/** The app talks English, so an English voice, whatever language the phone is in. Best sounding first. */
export function bestVoice(voices) {
  const score = v => (/natural|neural|premium|enhanced|siri/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 2 : 0) + (v.localService === false ? 2 : 0) + (/GB|US/.test(v.lang) ? 1 : 0) - (/espeak|compact/i.test(v.name) ? 5 : 0);
  return voices.filter(v => /^en\b/i.test(v.lang.replace('_', '-'))).sort((a, b) => score(b) - score(a))[0] || null;
}
window.speechSynthesis?.getVoices(); // Chrome only loads the list after the first question

let player = null, run = 0, talking = null;
export function hush() { run++; talking = null; player?.pause(); window.speechSynthesis?.cancel(); }

function phoneVoice(text, mine) {
  return new Promise(done => {
    if (!('speechSynthesis' in window) || mine !== run) return done(false);
    const u = new SpeechSynthesisUtterance(text);
    const v = bestVoice(speechSynthesis.getVoices());
    if (v) u.voice = v;
    u.lang = v?.lang || 'en-GB';
    u.onend = () => done(true); u.onerror = () => done(false);
    speechSynthesis.speak(u);
  });
}
/** Reads a text. The same text again while it is being read stops it. Resolves false if there is no voice at all. */
export async function speak(text) {
  const again = talking === text;
  hush();
  if (again || !text) return true;
  const mine = run;
  talking = text;
  const parts = sentences(text);
  const get = s => { const p = post('/api/ai/speak', JSON.stringify({ text: s, lang: 'en' }), 'application/json').then(r => r.blob()); p.catch(() => {}); return p; };
  let i = 0, ok = true;
  if (can().speak && navigator.onLine !== false) {
    player ||= new Audio();
    let next = get(parts[0]);
    try {
      for (; i < parts.length; i++) {
        const blob = await next;
        if (mine !== run) return true;
        if (parts[i + 1]) next = get(parts[i + 1]);
        const url = player.src = URL.createObjectURL(blob);
        await new Promise((res, rej) => { player.onended = player.onpause = res; player.onerror = rej; player.play().catch(rej); });
        URL.revokeObjectURL(url);
        if (mine !== run) return true;
      }
    } catch { /* the rest with the phone's own voice */ }
  }
  if (i < parts.length && mine === run) ok = await phoneVoice(parts.slice(i).join(' '), mine);
  if (mine === run) talking = null;
  return ok;
}

// ---------- listening ----------
export const canListen = () => !!Rec || !!(can().hear && navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode);

/** Splits what the microphone hears into phrases: feed it blocks, it says when a phrase is over. */
export class Phrases {
  constructor({ rate, pause = 1.1 }) { this.rate = rate; this.pause = pause; this.floor = 0.01; this.reset(); }
  reset() { this.blocks = []; this.loud = 0; this.quiet = 0; }
  get talking() { return this.loud >= 0.2; }
  /** -> { level: 0..1, phrase: Float32Array | null } */
  add(block) {
    let sum = 0; for (const x of block) sum += x * x;
    const rms = Math.sqrt(sum / block.length), secs = block.length / this.rate;
    // follow the background noise: quickly down, slowly up
    this.floor = rms < this.floor ? this.floor * 0.7 + rms * 0.3 : Math.min(0.03, this.floor * 1.01);
    const loud = rms > Math.max(0.008, this.floor * 2.5);
    this.blocks.push(block);
    if (loud) { this.loud += secs; this.quiet = 0; } else { this.quiet += secs; if (!this.talking && this.quiet > 0.6) this.loud = 0; }
    if (!this.talking) while (this.blocks.length * secs > 1) this.blocks.shift(); // only the moment before the first word
    const over = this.talking && (this.quiet >= this.pause || this.blocks.length * secs >= 45);
    return { level: Math.min(1, rms * 8), phrase: over ? this.take() : null };
  }
  /** What was said so far, or null if nobody spoke. */
  take() {
    const has = this.loud >= 0.2, n = this.blocks.reduce((a, b) => a + b.length, 0), out = new Float32Array(n);
    let at = 0; for (const b of this.blocks) { out.set(b, at); at += b.length; }
    this.reset();
    return has ? out : null;
  }
}

/** 16 kHz, 16 bit: all the recognition needs, and small enough for a weak signal. */
export function toPcm(x, rate, want = 16000) {
  const step = Math.max(1, rate / want), out = new Int16Array(Math.floor(x.length / step));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step));
    let s = 0; for (let k = a; k < b; k++) s += x[k];
    out[i] = Math.max(-1, Math.min(1, s / (b - a))) * 32767;
  }
  return { pcm: out, rate: Math.round(rate / step) };
}

let serverEars = true; // false after a failure: use the phone's recognition for the rest of this visit
/**
 * Start listening. once: stop by itself after one phrase.
 * onText(text so far), onLevel(0..1), onWait() while the last words are worked out, onEnd({ text, error }): error is
 * 'blocked' | 'none' (nothing said) | 'failed'.
 * -> { stop() finish and keep, cancel() drop }
 */
export function listen(o) {
  hush();
  return can().hear && serverEars && navigator.onLine !== false && navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode ? listenServer(o) : listenPhone(o);
}

function listenServer({ once = false, onText = () => {}, onLevel = () => {}, onWait = () => {}, onEnd = () => {} }) {
  let stream, ctx, phrases, ended = false, closing = false, failed = false, lastWords = Date.now();
  const texts = []; let jobs = Promise.resolve();
  post('/api/ai/warm', '{}', 'application/json').catch(() => {});
  const send = phrase => {
    const { pcm, rate } = toPcm(phrase, ctx.sampleRate);
    const job = post(`/api/ai/hear?rate=${rate}`, pcm.buffer, 'application/octet-stream').then(r => r.json());
    job.catch(() => {});
    jobs = jobs.then(async () => {
      try { const { text } = await job; if (text && !ended) { texts.push(text); onText(texts.join(' ')); } } catch { failed = true; }
    });
  };
  const quiet = () => { stream?.getTracks().forEach(t => t.stop()); ctx?.close().catch(() => {}); };
  const end = error => { if (ended) return; ended = true; quiet(); onEnd({ text: texts.join(' '), error }); };
  const stop = async () => {
    if (closing || ended) return; closing = true;
    if (!phrases) return end('none');
    const rest = phrases.take(); if (rest) send(rest);
    quiet(); onWait();
    await jobs;
    if (failed && !texts.length) { serverEars = false; return end('failed'); }
    end(texts.length ? null : 'none');
  };
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      ctx = new AudioContext();
      await ctx.audioWorklet.addModule('mic-worklet.js');
      if (ended || closing) return quiet();
      phrases = new Phrases({ rate: ctx.sampleRate, pause: once ? 1.3 : 0.9 });
      const node = new AudioWorkletNode(ctx, 'mic');
      ctx.createMediaStreamSource(stream).connect(node);
      lastWords = Date.now();
      node.port.onmessage = ({ data }) => {
        if (closing || ended) return;
        const { level, phrase } = phrases.add(data);
        onLevel(level);
        if (phrases.talking) lastWords = Date.now();
        if (phrase) { lastWords = Date.now(); send(phrase); if (once) return stop(); }
        if (Date.now() - lastWords > (once ? 7000 : 60000)) stop(); // nobody is talking any more
      };
    } catch (e) { if (e.name !== 'NotAllowedError') serverEars = false; end(e.name === 'NotAllowedError' ? 'blocked' : 'failed'); }
  })();
  return { stop, cancel: () => { closing = true; if (!ended) { ended = true; quiet(); } } };
}

function listenPhone({ once = false, onText = () => {}, onEnd = () => {} }) {
  if (!Rec) { setTimeout(() => onEnd({ text: '', error: 'failed' })); return { stop() {}, cancel() {} }; }
  const r = new Rec();
  let text = '', error = null, dropped = false;
  r.lang = 'en-GB'; r.continuous = !once; r.interimResults = true;
  r.onresult = e => { text = [...e.results].map(x => x[0].transcript).join('').trim(); if (!dropped) onText(text); };
  r.onerror = e => { error = /not-allowed|service/.test(e.error) ? 'blocked' : e.error === 'no-speech' ? 'none' : 'failed'; };
  r.onend = () => { if (!dropped) onEnd({ text, error: text ? null : error || 'none' }); };
  try { r.start(); } catch { setTimeout(() => onEnd({ text: '', error: 'failed' })); }
  return { stop: () => r.stop(), cancel: () => { dropped = true; r.abort(); } };
}

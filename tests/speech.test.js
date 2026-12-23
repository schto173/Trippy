import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = {};
const { sentences, bestVoice, Phrases, toPcm } = await import('../public/speech.js');

test('text is read in sentences, times and prices stay whole', () => {
  assert.deepEqual(sentences('Next up: lunch in Colmar at 12.30. It takes about an hour. 🐻'), ['Next up: lunch in Colmar at 12.30.', 'It takes about an hour.']);
  assert.ok(sentences('word '.repeat(200)).every(s => s.length <= 220));
  assert.equal(sentences('word '.repeat(200)).join(' ').split(' ').length, 200);
  assert.deepEqual(sentences(''), []);
});
test('an English voice, the best one, on a German phone', () => {
  const v = (name, lang, localService = true) => ({ name, lang, localService });
  assert.equal(bestVoice([v('Deutsch', 'de-DE'), v('eSpeak English', 'en-US'), v('Google UK English', 'en-GB', false)]).name, 'Google UK English');
  assert.equal(bestVoice([v('Deutsch', 'de-DE')]), null);
});
test('a phrase ends after a pause, background noise is no phrase', () => {
  const p = new Phrases({ rate: 16000, pause: 1 }), block = a => Float32Array.from({ length: 1600 }, (_, i) => a * Math.sin(i / 5));
  for (let i = 0; i < 40; i++) assert.equal(p.add(block(0.004)).phrase, null);
  assert.equal(p.take(), null);
  for (let i = 0; i < 12; i++) assert.equal(p.add(block(0.2)).phrase, null);
  let got = null; for (let i = 0; i < 12 && !got; i++) got = p.add(block(0.004)).phrase;
  assert.ok(got && got.length >= 12 * 1600, 'has the words');
});
test('sound is made smaller to 16 kHz', () => {
  const r = toPcm(new Float32Array(48000).fill(0.5), 48000);
  assert.equal(r.pcm.length, 16000); assert.equal(r.rate, 16000); assert.equal(r.pcm[5], 16383);
});

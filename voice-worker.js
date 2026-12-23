// The process that holds the voice models (see voice.js). Loads each one when it is first needed.
import path from 'node:path';
import sherpa from 'sherpa-onnx-node';
import { Mp3Encoder } from '@breezystack/lamejs';
import { MODELS } from './voice.js';

const root = process.argv[2];
const at = (what, f) => path.join(root, MODELS[what].dir, f);
const VOICE = 1; // a calm female voice, the clearest of the ten with place names
let tts, asr;

const speaker = () => (tts ||= sherpa.OfflineTts.createAsync({
  model: {
    supertonic: {
      durationPredictor: at('speak', 'duration_predictor.int8.onnx'), textEncoder: at('speak', 'text_encoder.int8.onnx'),
      vectorEstimator: at('speak', 'vector_estimator.int8.onnx'), vocoder: at('speak', 'vocoder.int8.onnx'),
      ttsJson: at('speak', 'tts.json'), unicodeIndexer: at('speak', 'unicode_indexer.bin'), voiceStyle: at('speak', 'voice.bin'),
    },
    numThreads: 2, provider: 'cpu',
  },
  maxNumSentences: 1,
}));
const listener = () => (asr ||= sherpa.OfflineRecognizer.createAsync({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: at('hear', 'encoder.int8.onnx'), decoder: at('hear', 'decoder.int8.onnx'), joiner: at('hear', 'joiner.int8.onnx') },
    tokens: at('hear', 'tokens.txt'), modelType: 'nemo_transducer', numThreads: 2, provider: 'cpu',
  },
}));

function mp3({ samples, sampleRate }) {
  const pcm = Int16Array.from(samples, x => Math.max(-1, Math.min(1, x)) * 32767);
  const enc = new Mp3Encoder(1, sampleRate, 64);
  const out = [];
  for (let i = 0; i < pcm.length; i += 1152) out.push(Buffer.from(enc.encodeBuffer(pcm.subarray(i, i + 1152))));
  out.push(Buffer.from(enc.flush()));
  return Buffer.concat(out);
}

const ops = {
  warm: async () => { await listener(); return {}; },
  async speak({ text, lang }) {
    const generationConfig = new sherpa.GenerationConfig({ sid: VOICE, speed: 1, numSteps: 6, extra: { lang } });
    return { mp3: mp3(await (await speaker()).generateAsync({ text, sid: VOICE, speed: 1, generationConfig })) };
  },
  async hear({ pcm, rate }) {
    const ints = new Int16Array(new Uint8Array(pcm).buffer);
    const rec = await listener(), st = rec.createStream();
    st.acceptWaveform({ sampleRate: rate, samples: Float32Array.from(ints, x => x / 32768) });
    return { text: (await rec.decodeAsync(st)).text.trim() };
  },
};

// one at a time: two at once would only make both slower
let queue = Promise.resolve();
process.on('message', msg => {
  queue = queue.then(async () => {
    try { process.send({ id: msg.id, ...await ops[msg.op](msg) }); }
    catch (e) { process.send({ id: msg.id, error: e.message }); }
  });
});
process.on('disconnect', () => process.exit());

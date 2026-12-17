// Runs the model off the main thread so the page never freezes.
import { Charlie7 } from '../src/charlie7.js';
import { compress, decompress } from '../src/compress.js';

let lm = null;
let genToken = 0; // bumps to cancel a running generation

const post = (msg, transfer) => self.postMessage(msg, transfer || []);
const tick = () => new Promise((r) => setTimeout(r, 0));

async function train({ text, options, append }) {
  if (!lm || !append) lm = new Charlie7({ ...options, vocab: text });
  const t0 = performance.now();
  let last = 0;
  const r = await lm.trainAsync(text, {
    sliceMs: 40,
    onProgress: (frac, i, bps) => {
      const t = performance.now();
      if (t - last > 80 || frac === 1) {
        last = t;
        post({ type: 'progress', frac, symbols: i, bitsPerSymbol: bps, seconds: (t - t0) / 1000 });
      }
    },
  });
  post({ type: 'trained', result: r, stats: lm.stats() });
}

async function generate({ prompt, opts, id }) {
  const my = ++genToken;
  lm.lastLearned = null;
  const it = lm.stream(prompt, opts);
  let batch = [];
  let last = performance.now();
  for (const t of it) {
    batch.push(t);
    const n = performance.now();
    if (n - last > 30) {
      post({ type: 'tokens', id, tokens: batch });
      batch = [];
      last = n;
      await tick();
      if (my !== genToken) return post({ type: 'gen-done', id, stopped: true, learned: lm.lastLearned });
    }
  }
  post({ type: 'tokens', id, tokens: batch });
  post({ type: 'gen-done', id, learned: lm.lastLearned });
}

const handlers = {
  train,
  generate,
  stop() { genToken++; },
  explain({ context }) { post({ type: 'explained', result: lm.explain(context, { topK: 10, window: 80 }) }); },
  predict({ context }) { post({ type: 'predicted', result: lm.predict(context, { topK: 10 }) }); },
  evaluate({ text, adaptive }) { post({ type: 'evaluated', result: lm.evaluate(text, { adaptive }) }); },
  // Held-out score both ways: frozen first, then learning while reading (which keeps what it read).
  evaluateBoth({ text }) {
    const frozen = lm.evaluate(text);
    const adaptive = lm.evaluate(text, { adaptive: true });
    post({ type: 'evaluatedBoth', frozen, adaptive });
  },
  save() { const b = lm.save(); post({ type: 'saved', bytes: b }, [b.buffer]); },
  load({ bytes }) { lm = Charlie7.load(bytes); post({ type: 'trained', result: null, stats: lm.stats() }); },
  compress({ bytes, options }) {
    const t0 = performance.now();
    const out = compress(bytes, { ...options, onProgress: (f) => post({ type: 'zprogress', frac: f }) });
    post({ type: 'compressed', bytes: out, seconds: (performance.now() - t0) / 1000 }, [out.buffer]);
  },
  decompress({ bytes }) {
    const t0 = performance.now();
    const out = decompress(bytes, { onProgress: (f) => post({ type: 'zprogress', frac: f }) });
    post({ type: 'decompressed', bytes: out, seconds: (performance.now() - t0) / 1000 }, [out.buffer]);
  },
};

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (!handlers[msg.type]) throw new Error(`unknown request ${msg.type}`);
    if (msg.type !== 'train' && msg.type !== 'load' && msg.type !== 'compress' && msg.type !== 'decompress' && msg.type !== 'stop' && !lm) throw new Error('No model yet. Teach it some text first.');
    await handlers[msg.type](msg);
  } catch (err) {
    post({ type: 'error', request: msg.type, message: err.message });
  }
};

/**
 * Charlie7 — text generation with statistics and algorithms, no neural networks.
 *
 *   import { Charlie7 } from 'charlie7';
 *   const lm = new Charlie7();
 *   lm.train(corpus);
 *   lm.generate('ROMEO:', { length: 300, temperature: 0.8 });
 *   lm.evaluate(heldOut);          // -> { bitsPerChar, perplexity, ... }
 *   lm.explain('To be or not to ');  // why it predicts what it predicts
 */

import { Model, MODEL_DEFAULTS } from './model.js';
import { CharTokenizer, ByteTokenizer, tokenizerFromJSON } from './tokenizer.js';
import { Rng } from './rng.js';
import { pack, unpack } from './serialize.js';
import { PRESETS } from './presets.js';

export const VERSION = '2.1.0';

export { PRESETS } from './presets.js';

/** Characters added to a char vocabulary so prompts rarely hit unknown symbols. */
export const COMMON_CHARS =
  ' \n\t!"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~' +
  'ÇçĞğİıÖöŞşÜüÂâÎîÛû’“”—–…';

const MODEL_KEYS = new Set(Object.keys(MODEL_DEFAULTS));

function splitOptions(options) {
  const preset = PRESETS[options.preset || 'default'];
  if (!preset) throw new Error(`unknown preset "${options.preset}"`);
  const model = { ...preset };
  for (const [k, v] of Object.entries(options)) if (MODEL_KEYS.has(k)) model[k] = v;
  return model;
}

function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class Charlie7 {
  /**
   * @param {object} [options]
   * @param {'char'|'byte'} [options.tokenizer='char'] symbol unit
   * @param {string} [options.vocab] extra text whose characters join the char vocabulary
   * @param {string} [options.extraChars=COMMON_CHARS] characters always in the char vocabulary
   * @param {'default'|'small'|'large'|'kn'} [options.preset='default']
   * Any MODEL_DEFAULTS key (order, matchMinLens, chains, …) overrides the preset.
   */
  constructor(options = {}) {
    this.options = { tokenizer: 'char', extraChars: COMMON_CHARS, ...options };
    this.modelOptions = splitOptions(this.options);
    this.tokenizer = null;
    this.model = null;
    this.trainedSymbols = 0;
    this.trainBits = 0;
    this.lastLearned = null; // result of the last stream({ learnPrompt }) call
    if (this.options.tokenizer === 'byte') this._init(new ByteTokenizer());
    else if (this.options.vocab) this._init(CharTokenizer.fromText(this.options.vocab, this.options.extraChars));
  }

  _init(tokenizer) {
    this.tokenizer = tokenizer;
    this.model = new Model(tokenizer.size, tokenizer, this.modelOptions);
    this.out = new Float64Array(tokenizer.size);
    this.raw = new Float64Array(tokenizer.size);
  }

  _ensure(text = '') {
    if (!this.model) this._init(CharTokenizer.fromText(text, this.options.extraChars));
  }

  /** True once some text has been learned. */
  get trained() {
    return this.trainedSymbols > 0;
  }

  /**
   * Learn from text (prequential: predict each symbol, then count it).
   * Can be called repeatedly; later calls continue learning.
   * @returns {{symbols:number, bitsPerSymbol:number, seconds:number}}
   */
  train(text, { onProgress, progressEvery = 65536 } = {}) {
    this._ensure(text);
    const m = this.model;
    m.frozen = false;
    const ids = this.tokenizer.encode(text);
    const t0 = now();
    let bits = 0;
    m.resetContext();
    for (let i = 0; i < ids.length; i++) {
      const x = ids[i];
      bits -= Math.log2(m.probOf(x));
      m.advance(x, true);
      if (onProgress && i % progressEvery === 0) onProgress(i / ids.length, i);
    }
    if (onProgress) onProgress(1, ids.length);
    m.frozen = true;
    this.trainedSymbols += ids.length;
    this.trainBits += bits;
    return { symbols: ids.length, bitsPerSymbol: ids.length ? bits / ids.length : 0, seconds: (now() - t0) / 1000 };
  }

  /**
   * Same as train() but yields to the event loop every `sliceMs` milliseconds,
   * so a page stays responsive without a worker.
   */
  async trainAsync(text, { onProgress, sliceMs = 30 } = {}) {
    this._ensure(text);
    const m = this.model;
    m.frozen = false;
    const ids = this.tokenizer.encode(text);
    const t0 = now();
    let bits = 0, i = 0;
    m.resetContext();
    while (i < ids.length) {
      const end = now() + sliceMs;
      while (i < ids.length && (i & 1023 || now() < end)) {
        const x = ids[i++];
        bits -= Math.log2(m.probOf(x));
        m.advance(x, true);
      }
      if (onProgress) onProgress(i / ids.length, i, bits / Math.max(1, i));
      await new Promise((r) => setTimeout(r, 0));
    }
    m.frozen = true;
    this.trainedSymbols += ids.length;
    this.trainBits += bits;
    return { symbols: ids.length, bitsPerSymbol: ids.length ? bits / ids.length : 0, seconds: (now() - t0) / 1000 };
  }

  _need() {
    if (!this.model) throw new Error('train() the model first');
  }

  /**
   * Learn from a piece of text as context: predict each symbol, count it, and
   * leave the context pointing at the end of the text (ready to continue it).
   * Used by stream({ learnPrompt: true }) and handy for chat-style use.
   * @returns {{symbols:number, bitsPerSymbol:number}}
   */
  learnContext(text) {
    this._need();
    const m = this.model;
    m.frozen = false;
    m.resetContext();
    const ids = this.tokenizer.encode(text);
    let bits = 0;
    for (const x of ids) {
      bits -= Math.log2(m.probOf(x));
      m.advance(x, true);
    }
    m.frozen = true;
    this.trainedSymbols += ids.length;
    this.trainBits += bits;
    return { symbols: ids.length, bitsPerSymbol: ids.length ? bits / ids.length : 0 };
  }

  /** Feed context without learning. */
  _prime(context) {
    const m = this.model;
    m.frozen = true;
    m.resetContext();
    const ids = this.tokenizer.encode(context);
    for (const x of ids) m.advance(x, false);
    return ids;
  }

  /**
   * Cross-entropy of text under the model.
   * @param {string} text
   * @param {object} [o]
   * @param {boolean} [o.adaptive=false] keep learning while reading (changes the model)
   * @param {string} [o.context=''] text that precedes `text` (conditioned on, not scored)
   */
  evaluate(text, { adaptive = false, context = '' } = {}) {
    this._need();
    const m = this.model;
    this._prime(context);
    m.frozen = !adaptive;
    const ids = this.tokenizer.encode(text);
    const t0 = now();
    let bits = 0;
    for (const x of ids) {
      bits -= Math.log2(m.probOf(x));
      m.advance(x, adaptive);
    }
    m.frozen = true;
    if (adaptive) this.trainedSymbols += ids.length;
    const chars = [...text].length;
    const bps = bits / Math.max(1, ids.length);
    return {
      symbols: ids.length,
      characters: chars,
      bits,
      bitsPerSymbol: bps,
      bitsPerChar: bits / Math.max(1, chars),
      natsPerSymbol: bps * Math.LN2,
      perplexity: 2 ** bps,
      seconds: (now() - t0) / 1000,
    };
  }

  /** Top-k next-token predictions after `context`. */
  predict(context = '', { topK = 10 } = {}) {
    this._need();
    this._prime(context);
    const d = this.model.distribution(this.out);
    return topList(d, topK).map(([id, p]) => ({ token: this.tokenizer.token(id), id, prob: p }));
  }

  /**
   * Stream generated tokens.
   * @param {string} prompt
   * @param {object} [o]
   * @param {number} [o.length=300] tokens to generate
   * @param {number} [o.temperature=0.8]
   * @param {number} [o.topK=0] keep only the k most likely (0 = off)
   * @param {number} [o.topP=1] nucleus sampling mass
   * @param {number} [o.minP=0] drop tokens below minP × max probability
   * @param {number} [o.maxCopy=0] forbid copying more than this many symbols verbatim
   *   from the training text (0 = no limit)
   * @param {number} [o.seed] random seed (deterministic output)
   * @param {string[]} [o.stop] stop when the output ends with one of these
   * @param {boolean} [o.learnPrompt=false] learn from the prompt before writing (changes
   *   the model for good, like train()). The generated text itself is never learned:
   *   a model that studies its own output only reinforces its own habits.
   */
  *stream(prompt = '', o = {}) {
    this._need();
    const { length = 300, temperature = 0.8, topK = 0, topP = 1, minP = 0, maxCopy = 0, stop = [] } = o;
    const rng = new Rng(o.seed ?? (Date.now() ^ (Math.random() * 4294967296)) >>> 0);
    const m = this.model;
    if (o.learnPrompt && prompt.length) this.lastLearned = this.learnContext(prompt);
    else this._prime(prompt.length ? prompt : '\n');
    const byte = this.tokenizer.type === 'byte';
    const decoder = byte ? new TextDecoder() : null;
    let text = '';
    const d = this.out;
    for (let i = 0; i < length; i++) {
      m.distribution(d);
      let copyLen = 0;
      for (const mm of m.match) if (mm.len > copyLen) copyLen = mm.len;
      if (maxCopy > 0 && copyLen >= maxCopy) {
        let rest = 0;
        for (const mm of m.match) if (mm.len >= maxCopy) d[m.hist[mm.ptr]] = 0;
        for (let k = 0; k < d.length; k++) rest += d[k];
        if (rest === 0) m.distribution(d);
      }
      this.raw.set(d);
      const id = sample(d, rng, temperature, topK, topP, minP);
      const prob = this.raw[id];
      let copied = 0;
      for (const mm of m.match) if (mm.len > 0 && m.hist[mm.ptr] === id && mm.len > copied) copied = mm.len;
      m.advance(id, false);
      const tok = byte ? decoder.decode(Uint8Array.of(id), { stream: true }) : this.tokenizer.token(id);
      text += tok;
      yield { token: tok, id, prob, copied };
      if (stop.length && stop.some((s) => s && text.endsWith(s))) return;
    }
    if (byte) {
      const tail = decoder.decode();
      if (tail) yield { token: tail, id: -1, prob: 1, copied: 0 };
    }
  }

  /** Generate text after `prompt` (see stream() for options). */
  generate(prompt = '', o = {}) {
    let s = '';
    for (const t of this.stream(prompt, o)) s += t.token;
    return s;
  }

  /**
   * Look inside one prediction: which experts voted, with what weight, what
   * the counts were, and where in the training text a copy would come from.
   */
  explain(context = '', { topK = 8, window = 60 } = {}) {
    this._need();
    const m = this.model;
    const ids = this._prime(context);
    const d = Float64Array.from(m.distribution(this.out));
    const top = topList(d, topK);
    const names = m.expertNames();
    // effective weight of each expert (computed in distribution())
    const weights = Array.from(m.eff);
    const experts = names.map((name, k) => ({ name, weight: weights[k], probs: [] }));
    for (const [id] of top) {
      m.probOf(id);
      for (let k = 0; k < m.K; k++) experts[k].probs.push(m.p[k]);
    }
    const tok = (id) => this.tokenizer.token(id);
    const hi = m.hiOrder;
    const counts = [];
    m.kn[hi].forEach(m.slot[hi], (sym, c) => { if (c > 0) counts.push({ token: tok(sym), count: c }); });
    counts.sort((a, b) => b.count - a.count);
    const decode = (a, b) => this.tokenizer.decode(m.hist.subarray(Math.max(0, a), Math.min(m.histLen, b)));
    const matches = m.match.map((mm) => (mm.len > 0 ? {
      minLength: mm.L,
      length: mm.len,
      position: mm.ptr,
      next: tok(m.hist[mm.ptr]),
      reliability: mm.hits[0] >= 0 ? m._matchQ(mm) : 0,
      before: decode(mm.ptr - Math.min(mm.len, window), mm.ptr),
      after: decode(mm.ptr, mm.ptr + window),
    } : { minLength: mm.L, length: 0 }));
    return {
      context,
      contextSymbols: ids.length,
      predictions: top.map(([id, p]) => ({ token: tok(id), prob: p })),
      experts,
      knOrder: hi,
      knCounts: counts.slice(0, 12),
      matches,
    };
  }

  /** Sizes and settings. */
  stats() {
    const m = this.model;
    return {
      version: VERSION,
      tokenizer: this.tokenizer ? this.tokenizer.type : this.options.tokenizer,
      vocabSize: this.tokenizer ? this.tokenizer.size : 0,
      trainedSymbols: this.trainedSymbols,
      trainBitsPerSymbol: this.trainedSymbols ? this.trainBits / this.trainedSymbols : 0,
      experts: m ? m.expertNames() : [],
      memoryBytes: m ? m.bytes() : 0,
      options: m ? m.opts : this.modelOptions,
    };
  }

  /** Serialize to a Uint8Array (load with Charlie7.load). */
  save() {
    this._need();
    const { meta, arrays } = this.model.exportState();
    return pack({
      version: VERSION,
      options: this.options,
      tokenizer: this.tokenizer.toJSON(),
      trainedSymbols: this.trainedSymbols,
      trainBits: this.trainBits,
      model: meta,
    }, arrays);
  }

  static load(bytes) {
    const { meta, arrays } = unpack(bytes);
    const lm = new Charlie7({ ...meta.options, tokenizer: meta.tokenizer.type, vocab: undefined });
    lm.tokenizer = tokenizerFromJSON(meta.tokenizer);
    lm.model = Model.importState({ meta: meta.model, arrays }, lm.tokenizer);
    lm.model.frozen = true;
    lm.out = new Float64Array(lm.tokenizer.size);
    lm.raw = new Float64Array(lm.tokenizer.size);
    lm.trainedSymbols = meta.trainedSymbols;
    lm.trainBits = meta.trainBits;
    return lm;
  }
}

/** [id, prob] pairs of the k largest entries. */
export function topList(d, k) {
  const idx = [];
  for (let i = 0; i < d.length; i++) if (d[i] > 0) idx.push(i);
  idx.sort((a, b) => d[b] - d[a]);
  return idx.slice(0, k).map((i) => [i, d[i]]);
}

/** Sample an index from probabilities d (modified in place) with the usual controls. */
export function sample(d, rng, temperature = 1, topK = 0, topP = 1, minP = 0) {
  const n = d.length;
  if (temperature <= 0) {
    let best = 0;
    for (let i = 1; i < n; i++) if (d[i] > d[best]) best = i;
    return best;
  }
  let max = 0;
  for (let i = 0; i < n; i++) if (d[i] > max) max = d[i];
  if (temperature !== 1) {
    const inv = 1 / temperature;
    for (let i = 0; i < n; i++) d[i] = d[i] > 0 ? Math.pow(d[i] / max, inv) : 0;
    max = 1;
  }
  if (minP > 0) for (let i = 0; i < n; i++) if (d[i] < minP * max) d[i] = 0;
  if ((topK > 0 && topK < n) || topP < 1) {
    const order = [];
    for (let i = 0; i < n; i++) if (d[i] > 0) order.push(i);
    order.sort((a, b) => d[b] - d[a]);
    let total = 0;
    for (const i of order) total += d[i];
    let keep = order.length, acc = 0;
    if (topK > 0) keep = Math.min(keep, topK);
    if (topP < 1) {
      for (let j = 0; j < keep; j++) {
        acc += d[order[j]];
        if (acc >= topP * total) { keep = j + 1; break; }
      }
    }
    for (let j = keep; j < order.length; j++) d[order[j]] = 0;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += d[i];
  let r = rng.next() * sum;
  for (let i = 0; i < n; i++) {
    r -= d[i];
    if (r < 0 && d[i] > 0) return i;
  }
  for (let i = n - 1; i >= 0; i--) if (d[i] > 0) return i;
  return 0;
}

export { Model, MODEL_DEFAULTS, CharTokenizer, ByteTokenizer };

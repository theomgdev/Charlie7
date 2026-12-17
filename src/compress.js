/**
 * Lossless compression with the Charlie7 model + arithmetic coding.
 *
 * A language model that assigns probability p to the next byte can store
 * that byte in about −log2(p) bits. compress() turns the model's predictions
 * into integer frequencies and drives a 32-bit arithmetic coder
 * (Witten–Neal–Cleary). The decoder runs the very same model, so both sides
 * see identical frequencies: the probability path only uses + − × ÷, which
 * IEEE-754 makes bit-identical in every JavaScript engine.
 *
 * Container: "C7Z1" | u32 header length | header JSON | coded bytes
 */

import { Model, MODEL_DEFAULTS } from './model.js';
import { ByteTokenizer } from './tokenizer.js';
import { PRESETS } from './presets.js';

const MAGIC = [0x43, 0x37, 0x5a, 0x31]; // C7Z1
const FREQ_BITS = 16;
const FREQ_TOTAL = 1 << FREQ_BITS;
const TOP = 2 ** 32;
const HALF = 2 ** 31;
const QUARTER = 2 ** 30;

let CRC_TABLE = null;
export function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Quantize probabilities into cumulative frequencies (every symbol ≥ 1). */
function quantize(d, cum) {
  const A = d.length;
  const scale = FREQ_TOTAL - A;
  let acc = 0;
  for (let i = 0; i < A; i++) {
    cum[i] = acc;
    acc += 1 + Math.floor(d[i] * scale);
  }
  cum[A] = acc;
  return acc;
}

class BitWriter {
  constructor() { this.buf = new Uint8Array(1 << 16); this.n = 0; this.cur = 0; this.bits = 0; }
  bit(b) {
    this.cur = (this.cur << 1) | b;
    if (++this.bits === 8) {
      if (this.n === this.buf.length) { const nb = new Uint8Array(this.buf.length * 2); nb.set(this.buf); this.buf = nb; }
      this.buf[this.n++] = this.cur;
      this.cur = 0; this.bits = 0;
    }
  }
  finish() {
    while (this.bits) this.bit(0);
    return this.buf.subarray(0, this.n);
  }
}

class Encoder {
  constructor() { this.low = 0; this.high = TOP - 1; this.pending = 0; this.out = new BitWriter(); }
  _emit(b) {
    this.out.bit(b);
    for (; this.pending > 0; this.pending--) this.out.bit(b ^ 1);
  }
  encode(lo, hi, total) {
    const range = this.high - this.low + 1;
    this.high = this.low + Math.floor((range * hi) / total) - 1;
    this.low = this.low + Math.floor((range * lo) / total);
    for (;;) {
      if (this.high < HALF) this._emit(0);
      else if (this.low >= HALF) { this._emit(1); this.low -= HALF; this.high -= HALF; }
      else if (this.low >= QUARTER && this.high < HALF + QUARTER) { this.pending++; this.low -= QUARTER; this.high -= QUARTER; }
      else break;
      this.low *= 2;
      this.high = this.high * 2 + 1;
    }
  }
  finish() {
    this.pending++;
    this._emit(this.low < QUARTER ? 0 : 1);
    return this.out.finish();
  }
}

class Decoder {
  constructor(bytes) {
    this.bytes = bytes; this.pos = 0;
    this.low = 0; this.high = TOP - 1; this.code = 0;
    for (let i = 0; i < 32; i++) this.code = this.code * 2 + this._bit();
  }
  _bit() {
    const i = this.pos++;
    const byte = i >> 3 < this.bytes.length ? this.bytes[i >> 3] : 0;
    return (byte >> (7 - (i & 7))) & 1;
  }
  target(total) {
    const range = this.high - this.low + 1;
    return Math.floor(((this.code - this.low + 1) * total - 1) / range);
  }
  consume(lo, hi, total) {
    const range = this.high - this.low + 1;
    this.high = this.low + Math.floor((range * hi) / total) - 1;
    this.low = this.low + Math.floor((range * lo) / total);
    for (;;) {
      if (this.high < HALF) { /* nothing */ }
      else if (this.low >= HALF) { this.low -= HALF; this.high -= HALF; this.code -= HALF; }
      else if (this.low >= QUARTER && this.high < HALF + QUARTER) { this.low -= QUARTER; this.high -= QUARTER; this.code -= QUARTER; }
      else break;
      this.low *= 2;
      this.high = this.high * 2 + 1;
      this.code = this.code * 2 + this._bit();
    }
  }
}

function modelFor(options) {
  const preset = PRESETS[options.preset || 'default'] || {};
  const o = { ...preset };
  for (const [k, v] of Object.entries(options)) if (k in MODEL_DEFAULTS) o[k] = v;
  const tok = new ByteTokenizer();
  return { model: new Model(256, tok, o), opts: o };
}

function toBytes(input) {
  if (typeof input === 'string') return new TextEncoder().encode(input);
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  throw new TypeError('compress() takes a string, Uint8Array or ArrayBuffer');
}

/**
 * Compress bytes (or a string, as UTF-8).
 * @param {string|Uint8Array|ArrayBuffer} input
 * @param {object} [options] preset and model options (same as Charlie7)
 * @param {(fraction:number)=>void} [options.onProgress]
 * @returns {Uint8Array}
 */
export function compress(input, options = {}) {
  const data = toBytes(input);
  const { model, opts } = modelFor(options);
  const d = new Float64Array(256);
  const cum = new Float64Array(257);
  const enc = new Encoder();
  const every = 1 << 15;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const total = quantize(model.distribution(d), cum);
    enc.encode(cum[x], cum[x + 1], total);
    model.probOf(x);
    model.advance(x, true);
    if (options.onProgress && (i & (every - 1)) === 0) options.onProgress(i / data.length);
  }
  const body = enc.finish();
  const header = new TextEncoder().encode(JSON.stringify({ v: 1, n: data.length, crc: crc32(data), opts }));
  const out = new Uint8Array(8 + header.length + body.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  out.set(body, 8 + header.length);
  return out;
}

/** Inverse of compress(). Throws if the data is damaged. */
export function decompress(packed, { onProgress } = {}) {
  packed = toBytes(packed);
  for (let i = 0; i < 4; i++) if (packed[i] !== MAGIC[i]) throw new Error('not Charlie7 compressed data');
  const hl = new DataView(packed.buffer, packed.byteOffset).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(packed.subarray(8, 8 + hl)));
  if (header.v !== 1) throw new Error(`unsupported format version ${header.v}`);
  const { model } = modelFor(header.opts);
  const d = new Float64Array(256);
  const cum = new Float64Array(257);
  const dec = new Decoder(packed.subarray(8 + hl));
  const out = new Uint8Array(header.n);
  const every = 1 << 15;
  for (let i = 0; i < header.n; i++) {
    const total = quantize(model.distribution(d), cum);
    const t = dec.target(total);
    let lo = 0, hi = 255;
    while (lo < hi) { // largest x with cum[x] <= t
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid] <= t) lo = mid; else hi = mid - 1;
    }
    const x = lo;
    dec.consume(cum[x], cum[x + 1], total);
    out[i] = x;
    model.probOf(x);
    model.advance(x, true);
    if (onProgress && (i & (every - 1)) === 0) onProgress(i / header.n);
  }
  if (crc32(out) !== header.crc) throw new Error('checksum mismatch: data is damaged');
  return out;
}

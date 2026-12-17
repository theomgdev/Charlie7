import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Charlie7, compress, decompress, crc32, pack, unpack, sample } from '../index.js';
import { ContextTable } from '../src/table.js';
import { Rng } from '../src/rng.js';

const corpus = readFileSync(new URL('../bench/data/tinyshakespeare.txt', import.meta.url), 'utf8');
const train = corpus.slice(0, 60000);
const held = corpus.slice(60000, 66000);

let shared;
function model() {
  if (!shared) { shared = new Charlie7(); shared.train(train); }
  return shared;
}

test('distribution is a proper probability distribution', () => {
  const lm = model();
  lm._prime('ROMEO:\nWhat ');
  const d = lm.model.distribution(new Float64Array(lm.tokenizer.size));
  let sum = 0;
  for (const p of d) { assert.ok(p > 0 && Number.isFinite(p)); sum += p; }
  assert.ok(Math.abs(sum - 1) < 1e-9, `sum ${sum}`);
});

test('probOf agrees with distribution for every symbol', () => {
  const lm = model();
  const m = lm.model;
  lm._prime('First Citizen:\nWe are accounted poor');
  const d = Float64Array.from(m.distribution(new Float64Array(lm.tokenizer.size)));
  for (let x = 0; x < d.length; x++) {
    const p = m.probOf(x);
    assert.ok(Math.abs(p - d[x]) < 1e-9 * Math.max(1, d[x] * 1e3), `symbol ${x}: ${p} vs ${d[x]}`);
  }
});

test('learning makes held-out text cheaper than a uniform guess', () => {
  const r = model().evaluate(held);
  assert.ok(r.bitsPerChar < 3.2, `bpc ${r.bitsPerChar}`);
  assert.ok(r.bitsPerChar > 1, `bpc ${r.bitsPerChar} is suspiciously low`);
});

test('static evaluation does not change the model', () => {
  const lm = model();
  const a = lm.evaluate(held).bits;
  const b = lm.evaluate(held).bits;
  assert.equal(a, b);
});

test('training is deterministic', () => {
  const a = new Charlie7({ preset: 'small' }); a.train(train.slice(0, 20000));
  const b = new Charlie7({ preset: 'small' }); b.train(train.slice(0, 20000));
  assert.equal(a.evaluate(held).bits, b.evaluate(held).bits);
  assert.equal(a.generate('KING:', { seed: 5, length: 100 }), b.generate('KING:', { seed: 5, length: 100 }));
});

test('save / load round trip keeps predictions and generation identical', () => {
  const lm = model();
  const bytes = lm.save();
  const copy = Charlie7.load(Buffer.from(bytes)); // Buffer path, like readFileSync
  assert.equal(copy.evaluate(held).bits, lm.evaluate(held).bits);
  assert.equal(copy.generate('JULIET:', { seed: 9, length: 120 }), lm.generate('JULIET:', { seed: 9, length: 120 }));
  // a loaded model keeps learning
  const before = copy.evaluate(held).bits;
  copy.train(held);
  assert.ok(copy.evaluate(held).bits < before);
});

test('generation respects length, seed and stop strings', () => {
  const lm = model();
  const tokens = [...lm.stream('ROMEO:', { length: 50, seed: 1 })];
  assert.equal(tokens.length, 50);
  const s = lm.generate('', { length: 500, seed: 2, stop: ['\n\n'] });
  assert.ok(s.endsWith('\n\n') || s.length === 500);
  assert.equal(lm.generate('A', { seed: 3, length: 80, temperature: 0 }), lm.generate('A', { seed: 4, length: 80, temperature: 0 }));
});

test('maxCopy limits verbatim copying from the training text', () => {
  const lm = model();
  const out = lm.generate('First Citizen:\n', { length: 400, seed: 11, temperature: 0.3, maxCopy: 24 });
  // no 40-character span of the output may appear verbatim in the training text
  for (let i = 0; i + 40 <= out.length; i += 5) assert.ok(!train.includes(out.slice(i, i + 40)), out.slice(i, i + 40));
});

test('predict and explain return consistent, labelled results', () => {
  const lm = model();
  const p = lm.predict('To be, or not to ', { topK: 5 });
  assert.equal(p.length, 5);
  for (let i = 1; i < p.length; i++) assert.ok(p[i - 1].prob >= p[i].prob);
  const e = lm.explain('To be, or not to ');
  assert.equal(e.predictions[0].token, p[0].token);
  const w = e.experts.reduce((s, x) => s + x.weight, 0);
  assert.ok(Math.abs(w - 1) < 1e-6, `weights sum ${w}`);
});

test('byte tokenizer handles any UTF-8 text', () => {
  const lm = new Charlie7({ tokenizer: 'byte', preset: 'small' });
  lm.train('Merhaba dünya, çğıöşü ÇĞİÖŞÜ. '.repeat(50));
  const out = lm.generate('Merhaba', { length: 60, seed: 1, temperature: 0.2 });
  assert.ok(out.includes('dünya'));
});

test('compress / decompress round trip (text, binary, empty, repetitive)', () => {
  const rnd = new Rng(42);
  const bin = new Uint8Array(3000);
  for (let i = 0; i < bin.length; i++) bin[i] = rnd.u32() & 255;
  const cases = [new TextEncoder().encode(train.slice(0, 8000)), bin, new Uint8Array(0), new Uint8Array(5000).fill(7)];
  for (const data of cases) {
    const c = compress(data, { preset: 'small' });
    const d = decompress(c);
    assert.deepEqual(d, data);
  }
  const text = new TextEncoder().encode(train.slice(0, 8000));
  assert.ok(compress(text).length < text.length * 0.45, 'text should compress well');
});

test('decompress detects damage', () => {
  const c = compress('hello hello hello hello hello', { preset: 'small' });
  c[c.length - 2] ^= 0x55;
  assert.throws(() => decompress(c));
});

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('pack / unpack keeps typed arrays', () => {
  const b = pack({ hi: 1 }, { a: new Uint16Array([1, 2, 3]), b: new Float64Array([0.5, -1]) });
  const { meta, arrays } = unpack(b);
  assert.deepEqual(meta, { hi: 1 });
  assert.deepEqual([...arrays.a], [1, 2, 3]);
  assert.deepEqual([...arrays.b], [0.5, -1]);
});

test('context table counts, discounts and growth', () => {
  const t = new ContextTable(2, 4);
  for (let k = 1; k <= 500; k++) {
    const s = t.slot(k * 2654435761 >>> 0);
    t.inc(s, k % 7);
    t.inc(s, k % 7);
  }
  for (let k = 1; k <= 500; k++) {
    const s = t.find(k * 2654435761 >>> 0);
    assert.ok(s >= 0);
    assert.equal(t.count(s, k % 7), 2);
  }
});

test('sampling controls: topK=1 is greedy, minP filters', () => {
  const d = Float64Array.from([0.1, 0.6, 0.3]);
  assert.equal(sample(Float64Array.from(d), new Rng(1), 1, 1), 1);
  const rng = new Rng(2);
  for (let i = 0; i < 50; i++) assert.notEqual(sample(Float64Array.from(d), rng, 1, 0, 1, 0.5), 0);
});

#!/usr/bin/env node
/**
 * Charlie7 benchmark suite. Reproduces every number in BENCHMARKS.md.
 *
 *   node bench/run.js            full run (about 5–8 minutes on a laptop)
 *   node bench/run.js --quick    small slices, for a smoke test
 *   node bench/run.js --only lm,longrange,compress,generate
 *
 * Writes bench/results/results.json and bench/results/results.md.
 *
 * Protocol (language modelling): Tiny Shakespeare, the nanoGPT split: first
 * 90% of the file for training, last 10% for validation. Every setting of
 * Charlie7 and of the baselines was chosen on a development split inside the
 * training part (train on the first 81% of the file, score 81–90%); the
 * validation text was only used for the final numbers.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import os from 'node:os';
import { Charlie7, VERSION } from '../src/charlie7.js';
import { compress, decompress } from '../src/compress.js';
import { CharTokenizer } from '../src/tokenizer.js';
import { Uniform, MarkovAddAlpha, V0DistanceVote } from './baselines.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const argv = process.argv.slice(2);
const QUICK = argv.includes('--quick');
const onlyArg = argv.indexOf('--only');
const ONLY = onlyArg >= 0 ? new Set(argv[onlyArg + 1].split(',')) : null;
const want = (k) => !ONLY || ONLY.has(k);

const LN2 = Math.LN2;
const now = () => performance.now() / 1000;
const log = (...a) => console.error(...a);

// Published reference (not run here): nanoGPT README, "baby GPT" on
// shakespeare_char: 6 layers, 6 heads, 384 channels, context 256, about
// 10.7M parameters, ~3 minutes on one A100, best validation loss 1.4697.
const NANOGPT = { valLossNats: 1.4697, source: 'https://github.com/karpathy/nanoGPT (README, shakespeare_char)' };

const shakespeare = readFileSync(join(HERE, 'data', 'tinyshakespeare.txt'), 'utf8');
const ottoman = readFileSync(join(ROOT, 'DATA', 'ottoman_wikipedia.txt'));

const cut = Math.floor(shakespeare.length * 0.9);
let trainText = shakespeare.slice(0, cut);
let valText = shakespeare.slice(cut);
if (QUICK) { trainText = trainText.slice(0, 150000); valText = valText.slice(0, 15000); }

const results = {
  version: VERSION,
  date: new Date().toISOString(),
  quick: QUICK,
  machine: { node: process.version, cpu: os.cpus()[0]?.model || 'unknown', cores: os.cpus().length, platform: `${os.platform()} ${os.arch()}` },
  dataset: { name: 'Tiny Shakespeare', trainChars: trainText.length, valChars: valText.length },
};

function trained(options) {
  const lm = new Charlie7({ ...options, vocab: shakespeare, extraChars: '' });
  const r = lm.train(trainText);
  return { lm, r };
}

/* ---------------- 1. language modelling ---------------- */
function benchLM() {
  log('\n[1/4] language modelling on Tiny Shakespeare');
  const rows = [];
  const tok = CharTokenizer.fromText(shakespeare, '');
  const trIds = tok.encode(trainText), vaIds = tok.encode(valText);
  const add = (name, kind, bits, extra = {}) => {
    const bpc = bits / vaIds.length;
    rows.push({ name, kind, bitsPerChar: +bpc.toFixed(4), natsPerChar: +(bpc * LN2).toFixed(4), ...extra });
    log(`  ${name.padEnd(46)} ${bpc.toFixed(4)} bpc  ${(bpc * LN2).toFixed(4)} nats`);
  };
  add('Uniform guess (65 symbols)', 'reference', new Uniform(tok.size).bits(vaIds));

  let t = now();
  const mk = new MarkovAddAlpha(tok.size, 3, 0.1); mk.train(trIds);
  add('Markov chain, order 3, add-0.1', 'baseline', mk.bits(vaIds, trIds.subarray(-3)), { seconds: +(now() - t).toFixed(1) });

  t = now();
  const v0 = new V0DistanceVote(tok.size, 100, 0.05); v0.train(trIds);
  add('Charlie7 v0 idea (2024): distance vote, 100 chars', 'baseline', v0.bits(vaIds, trIds.subarray(-100)), { seconds: +(now() - t).toFixed(1) });

  for (const [name, opts] of [
    ['Kneser–Ney order 8 (Charlie7 preset "kn")', { preset: 'kn' }],
    ['Charlie7 2.0, preset "small"', { preset: 'small' }],
    ['Charlie7 2.0 (default)', {}],
  ]) {
    t = now();
    const { lm, r } = trained(opts);
    const trainSec = now() - t;
    const st = lm.evaluate(valText, { context: trainText.slice(-64) });
    add(`${name}, static`, 'charlie7', st.bits, { seconds: +trainSec.toFixed(1), memoryMB: +(lm.stats().memoryBytes / 1e6).toFixed(0), trainSymbolsPerSec: Math.round(r.symbols / r.seconds), evalSymbolsPerSec: Math.round(st.symbols / st.seconds) });
    const ad = lm.evaluate(valText, { adaptive: true, context: trainText.slice(-64) });
    add(`${name}, adaptive`, 'charlie7-adaptive', ad.bits);
    if (opts.preset === undefined) results.defaultModel = { experts: lm.stats().experts, trainBitsPerChar: +r.bitsPerSymbol.toFixed(4), memoryMB: +(lm.stats().memoryBytes / 1e6).toFixed(0), saveMB: +(lm.save().length / 1e6).toFixed(0) };
  }
  rows.push({ name: 'nanoGPT "baby GPT" transformer (published, not run here)', kind: 'cited', natsPerChar: NANOGPT.valLossNats, bitsPerChar: +(NANOGPT.valLossNats / LN2).toFixed(4), source: NANOGPT.source });
  results.languageModelling = rows;
}

/* ---------------- 2. long-range recall ---------------- */
function benchLongRange() {
  log('\n[2/4] long-range recall: a passage seen once, then repeated after N characters of other text');
  const base = trained({}).lm.save();
  const baseKn = trained({ preset: 'kn' }).lm.save();
  const needleLen = 300;
  const needle = valText.slice(1000, 1000 + needleLen);
  const fillerPool = valText.slice(1000 + needleLen) + valText.slice(0, 1000);
  const ottomanText = new TextDecoder().decode(ottoman);
  const distances = QUICK ? [256, 4096] : [256, 4096, 65536, 1000000];
  const rows = [];
  for (const D of distances) {
    const filler = D <= fillerPool.length ? fillerPool.slice(0, D) : (fillerPool + ottomanText).slice(0, D);
    const row = { distance: D };
    for (const [key, bytes] of [['charlie7', base], ['kneserNey8', baseKn]]) {
      const lm = Charlie7.load(bytes);
      const first = lm.evaluate(needle, { adaptive: true });
      lm.evaluate(filler, { adaptive: true });
      const second = lm.evaluate(needle, { adaptive: true });
      row[key] = { firstBitsPerChar: +first.bitsPerChar.toFixed(3), secondBitsPerChar: +second.bitsPerChar.toFixed(3) };
    }
    row.transformerCtx256 = D + needleLen > 256 ? 'out of reach (context window is 256 characters)' : 'within reach';
    rows.push(row);
    log(`  distance ${String(D).padStart(8)}: Charlie7 ${row.charlie7.firstBitsPerChar} → ${row.charlie7.secondBitsPerChar} bpc,  KN-8 ${row.kneserNey8.firstBitsPerChar} → ${row.kneserNey8.secondBitsPerChar} bpc`);
  }
  results.longRange = { needleChars: needleLen, rows };
}

/* ---------------- 3. compression ---------------- */
function external(file) {
  const r = spawnSync('python3', [join(HERE, 'external.py'), file], { encoding: 'utf8', maxBuffer: 1 << 20 });
  if (r.status !== 0) { log('  (python3 not available: external compressors skipped)'); return {}; }
  return JSON.parse(r.stdout);
}

function benchCompress() {
  log('\n[3/4] lossless compression (bits per byte, lower is better)');
  const tmp = join(HERE, 'results', 'tmp');
  mkdirSync(tmp, { recursive: true });
  const files = [
    ['Tiny Shakespeare (English plays)', Buffer.from(shakespeare, 'utf8')],
    ['ottoman_wikipedia.txt (Turkish wiki markup)', ottoman],
  ];
  const rows = [];
  for (const [name, data0] of files) {
    const data = QUICK ? data0.subarray(0, 100000) : data0;
    const path = join(tmp, 'input.bin');
    writeFileSync(path, data);
    const sizes = external(path);
    let t = now();
    const packed = compress(data);
    const cSec = now() - t;
    t = now();
    const back = decompress(packed);
    const dSec = now() - t;
    const ok = Buffer.compare(Buffer.from(back), Buffer.from(data)) === 0;
    if (!ok) throw new Error('round trip failed');
    sizes['Charlie7 2.0'] = packed.length;
    const row = { file: name, bytes: data.length, roundTripVerified: ok, charlie7Seconds: { compress: +cSec.toFixed(1), decompress: +dSec.toFixed(1) }, bitsPerByte: {} };
    for (const [k, v] of Object.entries(sizes)) row.bitsPerByte[k] = +((v * 8) / data.length).toFixed(4);
    rows.push(row);
    log(`  ${name}: ` + Object.entries(row.bitsPerByte).map(([k, v]) => `${k} ${v}`).join(', '));
  }
  results.compression = rows;
}

/* ---------------- 4. generation ---------------- */
function rollingSet(text, L) {
  const set = new Set();
  for (let i = 0; i + L <= text.length; i++) set.add(text.slice(i, i + L));
  return set;
}

function benchGenerate() {
  log('\n[4/4] generation speed and originality');
  const { lm } = trained({});
  const n = QUICK ? 500 : 3000;
  const runs = [];
  const sets = Object.fromEntries([20, 40].map((L) => [L, rollingSet(trainText, L)]));
  for (const [label, o] of [['temperature 0.8', {}], ['temperature 0.8, maxCopy 24', { maxCopy: 24 }]]) {
    const t = now();
    const out = lm.generate('\n', { length: n, temperature: 0.8, seed: 1, ...o });
    const sec = now() - t;
    const copied = {};
    for (const L of [20, 40]) {
      let hit = 0, tot = 0;
      for (let i = 0; i + L <= out.length; i++) { tot++; if (sets[L].has(out.slice(i, i + L))) hit++; }
      copied[`${L}`] = +(hit / Math.max(1, tot) * 100).toFixed(1);
    }
    runs.push({ settings: label, tokensPerSecond: Math.round(n / sec), copiedWindowsPercent: copied, sample: out.slice(0, 600) });
    log(`  ${label}: ${Math.round(n / sec)} tokens/s, verbatim 20-char windows ${copied['20']}%, 40-char ${copied['40']}%`);
  }
  // the same measurement on real held-out Shakespeare, for scale
  const ref = {};
  for (const L of [20, 40]) {
    let hit = 0, tot = 0;
    const s = valText.slice(0, n);
    for (let i = 0; i + L <= s.length; i++) { tot++; if (sets[L].has(s.slice(i, i + L))) hit++; }
    ref[`${L}`] = +(hit / Math.max(1, tot) * 100).toFixed(1);
  }
  results.generation = { length: n, runs, heldOutShakespeareCopiedWindowsPercent: ref };
  log(`  held-out Shakespeare itself: 20-char ${ref['20']}%, 40-char ${ref['40']}%`);
}

/* ---------------- report ---------------- */
function markdown() {
  const L = [];
  L.push(`# Charlie7 ${results.version} benchmark results`, '');
  L.push(`Run ${results.date.slice(0, 10)} on ${results.machine.cpu} (${results.machine.cores} cores), Node ${results.machine.node}${results.quick ? ' — QUICK MODE, numbers are not comparable' : ''}.`, '');
  if (results.languageModelling) {
    L.push('## Language modelling: Tiny Shakespeare validation', '', '| Model | bits/char | nats/char |', '|---|---:|---:|');
    for (const r of results.languageModelling) L.push(`| ${r.name} | ${r.bitsPerChar.toFixed(4)} | ${r.natsPerChar.toFixed(4)} |`);
    L.push('');
  }
  if (results.longRange) {
    L.push(`## Long-range recall (${results.longRange.needleChars}-character passage, bits/char on its second appearance)`, '', '| Distance | Charlie7 first → second | Kneser–Ney 8 first → second | Transformer, context 256 |', '|---:|---|---|---|');
    for (const r of results.longRange.rows) L.push(`| ${r.distance.toLocaleString('en-US')} | ${r.charlie7.firstBitsPerChar} → **${r.charlie7.secondBitsPerChar}** | ${r.kneserNey8.firstBitsPerChar} → ${r.kneserNey8.secondBitsPerChar} | ${r.transformerCtx256} |`);
    L.push('');
  }
  if (results.compression) {
    for (const r of results.compression) {
      L.push(`## Compression: ${r.file} (${r.bytes.toLocaleString('en-US')} bytes, bits per byte)`, '', '| Compressor | bits/byte |', '|---|---:|');
      for (const [k, v] of Object.entries(r.bitsPerByte).sort((a, b) => a[1] - b[1])) L.push(`| ${k === 'Charlie7 2.0' ? '**Charlie7 2.0**' : k} | ${v.toFixed(3)} |`);
      L.push('', `Round trip verified: ${r.roundTripVerified}. Charlie7 time: ${r.charlie7Seconds.compress} s to compress, ${r.charlie7Seconds.decompress} s to decompress.`, '');
    }
  }
  if (results.generation) {
    const g = results.generation;
    L.push('## Generation', '', '| Settings | tokens/s | verbatim 20-char windows | verbatim 40-char windows |', '|---|---:|---:|---:|');
    for (const r of g.runs) L.push(`| ${r.settings} | ${r.tokensPerSecond} | ${r.copiedWindowsPercent['20']}% | ${r.copiedWindowsPercent['40']}% |`);
    L.push(`| held-out real Shakespeare (for scale) | – | ${g.heldOutShakespeareCopiedWindowsPercent['20']}% | ${g.heldOutShakespeareCopiedWindowsPercent['40']}% |`, '');
    L.push('Sample (seed 1, temperature 0.8):', '', '```', g.runs[0].sample, '```', '');
  }
  return L.join('\n');
}

const t0 = now();
if (want('lm')) benchLM();
if (want('longrange')) benchLongRange();
if (want('compress')) benchCompress();
if (want('generate')) benchGenerate();
results.totalSeconds = +(now() - t0).toFixed(0);
const outDir = join(HERE, 'results');
mkdirSync(outDir, { recursive: true });
const suffix = QUICK ? '.quick' : ONLY ? `.${[...ONLY].join('-')}` : '';
writeFileSync(join(outDir, `results${suffix}.json`), JSON.stringify(results, null, 2) + '\n');
writeFileSync(join(outDir, `results${suffix}.md`), markdown() + '\n');
log(`\ndone in ${results.totalSeconds} s → bench/results/results${suffix}.{json,md}`);
if (existsSync(join(outDir, 'tmp', 'input.bin'))) spawnSync('rm', ['-f', join(outDir, 'tmp', 'input.bin')]);

#!/usr/bin/env node
/**
 * charlie7 command line.
 *
 *   charlie7 train <text-file> -o model.c7m [--preset small] [--order 8]
 *   charlie7 generate -m model.c7m [--prompt "ROMEO:"] [--length 400] [--temperature 0.8]
 *   charlie7 eval -m model.c7m <text-file> [--adaptive]
 *   charlie7 explain -m model.c7m --prompt "To be, or not to "
 *   charlie7 compress <file> [-o file.c7z]
 *   charlie7 decompress <file.c7z> [-o file]
 *   charlie7 chat <text-file>          (train in memory, then type prompts)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Charlie7, VERSION } from '../src/charlie7.js';
import { compress, decompress } from '../src/compress.js';
import { MODEL_DEFAULTS } from '../src/model.js';

const HELP = `charlie7 ${VERSION}: text generation with statistics, no neural networks

Usage:
  charlie7 train <text-file> -o <model.c7m> [model options]
  charlie7 generate -m <model.c7m> [--prompt TEXT] [--length N] [--temperature T]
                    [--top-k K] [--top-p P] [--min-p P] [--max-copy N] [--seed S]
  charlie7 eval -m <model.c7m> <text-file> [--adaptive]
  charlie7 explain -m <model.c7m> --prompt TEXT
  charlie7 chat <text-file> [--learn] [model options]   (--learn: also learn what you type)
  charlie7 compress <file> [-o <file.c7z>] [model options]
  charlie7 decompress <file.c7z> [-o <file>]

Model options:
  --preset default|small|large|kn   --order N   --tokenizer char|byte
  --match-min-lens 5,10,16,32       --chains word,sparse,line,fold
  --no-skip   --no-mixer

Examples:
  charlie7 train shakespeare.txt -o shakespeare.c7m
  charlie7 generate -m shakespeare.c7m --prompt "ROMEO:" --length 500 --seed 7
  charlie7 compress book.txt -o book.c7z
`;

function parse(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '-m') { args[a.slice(1)] = argv[++i]; continue; }
    if (a.startsWith('--no-')) { args[a.slice(5)] = false; continue; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) args[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[a.slice(2)] = argv[++i];
      else args[a.slice(2)] = true;
      continue;
    }
    args._.push(a);
  }
  return args;
}

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function modelOptions(args) {
  const o = {};
  for (const [k0, v] of Object.entries(args)) {
    const k = camel(k0);
    if (k === 'preset' || k === 'tokenizer') { o[k] = v; continue; }
    if (k === 'mixer' || k === 'skip') { o[k] = v !== false && v !== 'false'; continue; }
    if (!(k in MODEL_DEFAULTS)) continue;
    const def = MODEL_DEFAULTS[k];
    if (Array.isArray(def)) {
      const parts = String(v).split(',').filter(Boolean);
      o[k] = typeof def[0] === 'number' ? parts.map(Number) : parts;
    } else if (typeof def === 'number') o[k] = Number(v);
    else o[k] = v;
  }
  return o;
}

function genOptions(args) {
  const num = (k, d) => (args[k] !== undefined ? Number(args[k]) : d);
  return {
    length: num('length', 400),
    temperature: num('temperature', 0.8),
    topK: num('top-k', 0),
    topP: num('top-p', 1),
    minP: num('min-p', 0),
    maxCopy: num('max-copy', 0),
    seed: args.seed !== undefined ? Number(args.seed) : undefined,
  };
}

function progressBar(label) {
  if (!process.stderr.isTTY) return undefined;
  return (f) => process.stderr.write(`\r${label} ${(f * 100).toFixed(0).padStart(3)}%`);
}

function trainFrom(file, args) {
  const text = readFileSync(file, 'utf8');
  const lm = new Charlie7(modelOptions(args));
  const r = lm.train(text, { onProgress: progressBar('training') });
  if (process.stderr.isTTY) process.stderr.write('\r');
  console.error(`trained on ${r.symbols.toLocaleString()} symbols in ${r.seconds.toFixed(1)} s ` +
    `(${r.bitsPerSymbol.toFixed(3)} bits/symbol while learning, ${(lm.stats().memoryBytes / 1e6).toFixed(0)} MB)`);
  return lm;
}

function load(args) {
  if (!args.m) throw new Error('missing -m <model.c7m>');
  return Charlie7.load(readFileSync(args.m));
}

async function main() {
  const args = parse(process.argv.slice(2));
  const cmd = args._.shift();
  if (!cmd || cmd === 'help' || args.help || args.h) { console.log(HELP); return; }
  if (cmd === 'version' || args.version) { console.log(VERSION); return; }

  switch (cmd) {
    case 'train': {
      if (!args._[0] || !args.o) throw new Error('usage: charlie7 train <text-file> -o <model.c7m>');
      const lm = trainFrom(args._[0], args);
      const bytes = lm.save();
      writeFileSync(args.o, bytes);
      console.error(`saved ${args.o} (${(bytes.length / 1e6).toFixed(1)} MB)`);
      break;
    }
    case 'generate': {
      const lm = load(args);
      const prompt = args.prompt === undefined ? '' : String(args.prompt);
      process.stdout.write(prompt);
      for (const t of lm.stream(prompt, genOptions(args))) process.stdout.write(t.token);
      process.stdout.write('\n');
      break;
    }
    case 'eval': {
      const lm = load(args);
      if (!args._[0]) throw new Error('usage: charlie7 eval -m <model.c7m> <text-file>');
      const r = lm.evaluate(readFileSync(args._[0], 'utf8'), { adaptive: !!args.adaptive });
      console.log(JSON.stringify({
        symbols: r.symbols, bitsPerSymbol: +r.bitsPerSymbol.toFixed(4), bitsPerChar: +r.bitsPerChar.toFixed(4),
        natsPerSymbol: +r.natsPerSymbol.toFixed(4), perplexity: +r.perplexity.toFixed(3), seconds: +r.seconds.toFixed(2),
      }, null, 2));
      break;
    }
    case 'explain': {
      const lm = load(args);
      const e = lm.explain(String(args.prompt ?? ''));
      console.log('next-symbol predictions:');
      for (const p of e.predictions) console.log(`  ${JSON.stringify(p.token).padEnd(8)} ${(p.prob * 100).toFixed(2)}%`);
      console.log('expert weights:');
      for (const x of [...e.experts].sort((a, b) => b.weight - a.weight)) console.log(`  ${x.name.padEnd(14)} ${(x.weight * 100).toFixed(1)}%`);
      console.log(`longest context seen in training: ${e.knOrder} symbols`);
      for (const m of e.matches) if (m.length) console.log(`  match (≥${m.minLength}): ${m.length} symbols, next ${JSON.stringify(m.next)}: …${JSON.stringify(m.before.slice(-40))}`);
      break;
    }
    case 'chat': {
      if (!args._[0]) throw new Error('usage: charlie7 chat <text-file>');
      const lm = trainFrom(args._[0], args);
      const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
      console.log('Type a prompt and press Enter (Ctrl+D to quit).');
      rl.prompt();
      for await (const line of rl) {
        process.stdout.write(line);
        for (const t of lm.stream(line, { ...genOptions(args), learnPrompt: !!args.learn })) process.stdout.write(t.token);
        process.stdout.write('\n');
        rl.prompt();
      }
      break;
    }
    case 'compress': {
      const file = args._[0];
      if (!file) throw new Error('usage: charlie7 compress <file> [-o out.c7z]');
      const data = readFileSync(file);
      const t0 = Date.now();
      const out = compress(data, { ...modelOptions(args), onProgress: progressBar('compressing') });
      if (process.stderr.isTTY) process.stderr.write('\r');
      const dest = args.o || `${file}.c7z`;
      writeFileSync(dest, out);
      console.error(`${data.length} → ${out.length} bytes (${((out.length * 8) / Math.max(1, data.length)).toFixed(3)} bits/byte) in ${((Date.now() - t0) / 1000).toFixed(1)} s → ${dest}`);
      break;
    }
    case 'decompress': {
      const file = args._[0];
      if (!file) throw new Error('usage: charlie7 decompress <file.c7z> [-o out]');
      const out = decompress(readFileSync(file), { onProgress: progressBar('decompressing') });
      if (process.stderr.isTTY) process.stderr.write('\r');
      const dest = args.o || file.replace(/\.c7z$/, '') + (file.endsWith('.c7z') ? '' : '.out');
      writeFileSync(dest, out);
      console.error(`restored ${out.length} bytes → ${dest} (checksum OK)`);
      break;
    }
    default:
      throw new Error(`unknown command "${cmd}" (try: charlie7 help)`);
  }
}

main().catch((e) => {
  console.error(`charlie7: ${e.message}`);
  process.exit(1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Charlie7 } from '../index.js';

const corpus = readFileSync(new URL('../bench/data/tinyshakespeare.txt', import.meta.url), 'utf8');
const train = corpus.slice(0, 50000);
const held = corpus.slice(50000, 54000);
const fresh = () => { const lm = new Charlie7({ preset: 'small', vocab: corpus }); lm.train(train); return lm; };

test('writing without learnPrompt leaves the model unchanged', () => {
  const lm = fresh();
  const before = lm.evaluate(held).bitsPerChar;
  const n = lm.trainedSymbols;
  lm.generate('ROMEO:\n', { length: 200, seed: 1 });
  assert.equal(lm.trainedSymbols, n);
  assert.equal(lm.evaluate(held).bitsPerChar, before);
});

test('learnPrompt learns the prompt for good, and only the prompt', () => {
  const lm = fresh();
  const before = lm.evaluate(held).bitsPerChar;
  const n = lm.trainedSymbols;
  lm.generate(held, { length: 100, seed: 1, learnPrompt: true });
  assert.equal(lm.trainedSymbols, n + held.length, 'counts the prompt, not the generated text');
  assert.ok(lm.lastLearned && lm.lastLearned.symbols === held.length);
  assert.ok(lm.lastLearned.bitsPerSymbol > 1 && lm.lastLearned.bitsPerSymbol < 4);
  const after = lm.evaluate(held).bitsPerChar;
  assert.ok(after < before * 0.6, `having read it, the text is cheaper: ${before} -> ${after}`);
});

test('learnPrompt output is deterministic for a seed and continues the prompt', () => {
  const a = fresh().generate('KING:\nMy lord', { length: 80, seed: 7, learnPrompt: true });
  const b = fresh().generate('KING:\nMy lord', { length: 80, seed: 7, learnPrompt: true });
  assert.equal(a, b);
  assert.equal(a.length, 80);
});

test('adaptive evaluation beats static on held-out text and changes the model', () => {
  const lm = fresh();
  const stat = lm.evaluate(held).bitsPerChar;
  const adapt = lm.evaluate(held, { adaptive: true }).bitsPerChar;
  assert.ok(adapt < stat, `adaptive ${adapt} < static ${stat}`);
  assert.ok(lm.evaluate(held).bitsPerChar < stat, 'the model has now read the text');
});

test('learnContext keeps the context at the end of the text', () => {
  const lm = fresh();
  lm.learnContext('To be, or not to be, that is the ques');
  const top = lm.model.distribution(new Float64Array(lm.tokenizer.size));
  let best = 0;
  for (let i = 1; i < top.length; i++) if (top[i] > top[best]) best = i;
  assert.equal(lm.tokenizer.token(best), 't');
});

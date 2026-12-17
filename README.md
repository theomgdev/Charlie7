<p align="center"><img src="web/icon.svg" width="72" alt=""></p>

<h1 align="center">Charlie7</h1>

<p align="center"><b>Text generation with statistics and algorithms. No neural networks.</b><br>
Matches a small transformer on the standard Shakespeare benchmark, remembers text from a million characters back, compresses better than PPMd, and runs in your browser.</p>

<p align="center">
<a href="https://theomgdev.github.io/Charlie7/"><b>Try it in your browser</b></a> ·
<a href="BENCHMARKS.md">Benchmarks</a> ·
<a href="THEORY.md">How it works</a> ·
<a href="README_TR.md">Türkçe</a>
</p>

---

Large language models are not the only way to model language. Charlie7 is a test of that idea: a language model built entirely from counts, probability rules and online Bayesian mixing, with no embeddings, no hidden layers and no gradient descent. Every number inside it can be read and explained.

| Tiny Shakespeare, held-out 10% | bits/char | nats/char | Training |
|---|---:|---:|---|
| nanoGPT "baby GPT" transformer (published) | 2.1203 | 1.4697 | ~3 min on an A100 GPU |
| **Charlie7 2.0** | **2.1185** | **1.4684** | 13 s on one CPU core |
| Kneser–Ney 8-gram | 2.1610 | 1.4979 | 3 s |
| Markov chain, order 3 | 2.5752 | 1.7850 | 0.1 s |

On par with the transformer, not ahead of it: the difference is 0.1%. The point is that it gets there with statistics alone. Full protocol, long-range memory, compression and the limits of these results: **[BENCHMARKS.md](BENCHMARKS.md)**.

## What it can do

* **Write** text in the style of whatever it read: plays, Turkish prose, code, your own notes.
* **Explain itself.** For any prediction it shows which experts voted, how much each one is trusted in this context, the counts behind it and the earlier passage it is recalling.
* **Remember without a window.** Match experts find earlier occurrences of the current text at any distance. A passage seen once, a million characters ago, costs 10 times fewer bits the second time.
* **Compress losslessly.** The same model drives an arithmetic coder: 2.03 bits per byte on Shakespeare and 1.56 on Turkish Wikipedia, ahead of PPMd, bzip2, xz, zstd and brotli.
* **Run anywhere.** Plain JavaScript, zero dependencies, the same code in Node and the browser. Probabilities are bit-identical across engines.

## Try it

**In the browser:** open **[theomgdev.github.io/Charlie7](https://theomgdev.github.io/Charlie7/)**, pick Shakespeare, Ottoman history (Turkish) or your own text, press *Teach it*, then *Write*. Nothing is uploaded; training happens on your device in about 10–20 seconds. *Pro mode* shows every setting.

**From the command line** (Node 18 or newer):

```bash
git clone https://github.com/theomgdev/Charlie7.git && cd Charlie7
node bin/charlie7.js chat bench/data/tinyshakespeare.txt      # learn, then type prompts
                                                              # add --learn to also learn what you type
node bin/charlie7.js train bench/data/tinyshakespeare.txt -o shakespeare.c7m
node bin/charlie7.js generate -m shakespeare.c7m --prompt "ROMEO:" --length 500 --seed 7
node bin/charlie7.js explain -m shakespeare.c7m --prompt "To be, or not to "
node bin/charlie7.js compress book.txt -o book.c7z && node bin/charlie7.js decompress book.c7z -o book.txt
```

**As a library:**

```bash
npm install github:theomgdev/Charlie7
```

```js
import { Charlie7, compress, decompress } from 'charlie7';
import { readFileSync, writeFileSync } from 'node:fs';

const lm = new Charlie7();                       // or { preset: 'small' }
lm.train(readFileSync('shakespeare.txt', 'utf8'));

lm.generate('ROMEO:', { length: 400, temperature: 0.8, seed: 7 });
for (const t of lm.stream('JULIET:', { length: 200 })) process.stdout.write(t.token);

lm.evaluate(heldOutText);            // { bitsPerChar, natsPerSymbol, perplexity, ... }
lm.predict('To be, or not to ');     // [{ token: 'b', prob: 0.13 }, ...]
lm.explain('To be, or not to ');     // experts, weights, counts, recalled passages

writeFileSync('model.c7m', lm.save());
const again = Charlie7.load(readFileSync('model.c7m'));

const packed = compress(readFileSync('book.txt'));
const original = decompress(packed);
```

### API

| Call | What it does |
|---|---|
| `new Charlie7(options)` | `tokenizer: 'char' \| 'byte'`, `preset: 'default' \| 'small' \| 'large' \| 'kn'`, plus any model option below |
| `train(text)` / `trainAsync(text, { onProgress })` | Learn from text in one pass. Can be called again to keep learning. |
| `generate(prompt, opts)` / `stream(prompt, opts)` | `length`, `temperature`, `topK`, `topP`, `minP`, `maxCopy` (limit verbatim copying), `seed`, `stop`, `learnPrompt` (learn the prompt for good before writing; the generated text is never learned) |
| `learnContext(text)` | Learn a piece of text and keep it as the current context |
| `evaluate(text, { adaptive, context })` | Cross-entropy on text: bits per char, nats, perplexity. `adaptive: true` keeps learning while it reads (the model keeps what it read). |
| `predict(context, { topK })` | The most likely next tokens |
| `explain(context)` | Predictions, expert weights, n-gram counts, recalled passages |
| `save()` / `Charlie7.load(bytes)` | Binary model file (`.c7m`) |
| `stats()` | Vocabulary, experts, memory, options |
| `compress(bytes, opts)` / `decompress(bytes)` | Lossless compression (`.c7z`), CRC-checked |

Model options (defaults in [`src/model.js`](src/model.js)): `order` (8), `matchMinLens` ([5, 10, 16, 32]), `chains` (['word', 'sparse', 'line', 'fold']), `skip` (true), `selectors`, `eta1`, `share1`, `eta2`, `share2`, `avgRate`, `knD1..3`, `mixer` (false gives plain Kneser–Ney).

| Preset | Held-out bits/char | Memory for 1 MB of text | Training speed |
|---|---:|---:|---:|
| `default` | 2.1185 | 208 MB | ~76,000 chars/s |
| `small` | 2.1416 | 86 MB | ~240,000 chars/s |
| `kn` (Kneser–Ney only) | 2.1610 | 91 MB | ~330,000 chars/s |

## How it works

Eighteen small experts each give a full probability distribution for the next character, and an online Bayesian mixer combines them:

* **Kneser–Ney n-grams**, orders 0 to 8, each order a separate expert so the mixer can choose how much context to trust.
* **Match experts** that find the last time the recent text appeared, at any distance, and predict the same continuation. This is the unbounded memory.
* **Pitman–Yor chains** over abstract contexts: the current word, the words before it, the position on the line, lower-cased text.
* **The 2024 Charlie7 idea**: letters at distances 1–8 voting for what follows.
* **Soft-Bayes mixing with fixed share**, with different weight sets for different situations (after a long match, at the start of a word, after a given letter), and a second mixing layer on top.

Training is a single pass that predicts each character, then updates the counts and the weights. The full mathematics, with references: **[THEORY.md](THEORY.md)**.

## Repository

| Path | Contents |
|---|---|
| `index.js`, `src/` | The library: model, tokenizers, hash tables, compression, serialization |
| `bin/charlie7.js` | Command line |
| `index.html`, `web/` | Web interface (GitHub Pages), runs the library in a Web Worker |
| `bench/` | Benchmark suite (`node bench/run.js`), baselines, data, results |
| `test/` | Tests (`npm test`) |
| `legacy/v0.cjs` | The original 2024 experiment, kept for history |
| `DATA/` | Turkish Wikipedia text on Ottoman history, used since 2024 |

## Honest limits

* The benchmarks are on 1–3 MB of text. Whether count-based models keep up with transformers on gigabytes of varied text is the open question this project exists to push on, and it is not settled here.
* Memory grows with the text read (about 200 MB per million characters with the default preset).
* It is a character model: it writes in the style of its text and is good at local structure, but at this size it does not reason or hold a long argument, and neither does a transformer of the same quality.

## Contributing

Ideas, bug reports and experiments are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). The one rule of the project: **no neural networks**. Any idea from statistics, information theory, compression or algorithms is fair game. If you improve the model, run `node bench/run.js` and include the numbers.

## License

[MIT](LICENSE) © Cahit Karahan

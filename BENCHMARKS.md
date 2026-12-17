# Benchmarks

Every number on this page comes from one command:

```bash
node bench/run.js          # ~6 minutes, writes bench/results/results.{json,md}
node bench/run.js --quick  # 20-second smoke test on small slices
```

The run behind this page: Charlie7 2.0.0, Node 22, one core of a 4-core Intel Xeon cloud machine, 2026-12-17. Raw output: [bench/results/results.json](bench/results/results.json). The test page of the [web interface](https://theomgdev.github.io/Charlie7/#proof) shows the same file, and can re-score the held-out text in your own browser.

Türkçe: [README_TR.md](README_TR.md#kanıt-benchmarklar).

## Protocol

* **Data.** Tiny Shakespeare (1,115,394 characters, SHA-256 `86c4e6aa…2dc565ed`), the corpus of nanoGPT's character-level example, with the same split: the first 90% for training, the last 10% (111,540 characters) for validation.
* **No tuning on the validation text.** Every setting of Charlie7 and of the baselines (Kneser–Ney discounts, match lengths, mixer rates, the Markov order and smoothing) was chosen on a development split inside the training part: train on the first 81% of the file, score 81–90%. The validation text was only scored at the end.
* **Static vs adaptive.** *Static*: the model is frozen after training, the setting a trained transformer is evaluated in. *Adaptive*: the model keeps learning while it reads the validation text (dynamic evaluation). Adaptive numbers are a different setting and are never compared to static ones.
* **The transformer row is cited, not run.** This project does not train neural networks. nanoGPT's README reports a best validation loss of **1.4697** nats per character for its "baby GPT" (6 layers, 6 heads, 384 channels, 256-character context, about 10.7 M parameters, about 3 minutes on an A100 GPU) on exactly this split.

## Language modelling: Tiny Shakespeare validation

Lower is better. 1 nat = 1.4427 bits.

| Model | bits/char | nats/char | Train time | Memory |
|---|---:|---:|---:|---:|
| Uniform guess (65 symbols) | 6.0444 | 4.1897 | – | – |
| Charlie7 v0 idea (2024): distance vote over 100 characters | 4.7376 | 3.2839 | 0.6 s | 3.5 MB |
| Markov chain, order 3, add-0.1 smoothing | 2.5752 | 1.7850 | 0.1 s | – |
| Kneser–Ney order 8 (preset `kn`) | 2.1610 | 1.4979 | 3.1 s | 91 MB |
| Charlie7 2.0, preset `small` | 2.1416 | 1.4844 | 4.3 s | 86 MB |
| **Charlie7 2.0 (default)** | **2.1185** | **1.4684** | 13.3 s, one CPU core | 208 MB |
| nanoGPT baby GPT (published) | 2.1203 | 1.4697 | ~3 min, A100 GPU | 10.7 M params |

Adaptive (the model keeps learning on the validation text):

| Model | bits/char | nats/char |
|---|---:|---:|
| Kneser–Ney order 8 | 2.0102 | 1.3933 |
| Charlie7 2.0, `small` | 1.9842 | 1.3753 |
| **Charlie7 2.0 (default)** | **1.9576** | **1.3569** |

**Reading this fairly.** The static result is on par with the transformer: 1.4684 against 1.4697 nats is a difference of 0.1%, smaller than the run-to-run noise of a neural network trained from a random seed. It is not a win, and this page does not call it one. Two details of the protocols differ: Charlie7's vocabulary has one extra "unknown" symbol (66 instead of 65), which can only cost it; and nanoGPT estimates its loss over random 256-character windows while Charlie7 scores the validation text once from start to end. What the table does show is that a model made only of counts and closed-form weight updates reaches the same quality on the standard benchmark, trains in 13 seconds on one CPU core and needs no GPU.

**What each part adds** (development split, measured while building the model): raising the first Kneser–Ney discount (`knD1` 1.3) took plain Kneser–Ney 8 from 2.194 to 2.140 bits/char; mixing the orders as separate experts gives most of the rest; the word chain adds about 0.016; the `sym2` and `word` weight selectors about 0.004; averaged weights about 0.004; the match models, other chains and the skip expert a few thousandths each.

## Long-range memory

A 300-character passage from the validation text is read once, followed by N characters of other text, then the same passage again. The table gives the cost of the passage the second time, in bits per character. Both models read in adaptive mode, so they can remember what they read.

| Distance N | Charlie7: first → second time | Kneser–Ney 8: first → second time |
|---:|---|---|
| 256 | 1.682 → **0.244** | 1.737 → 1.328 |
| 4,096 | 1.682 → **0.251** | 1.737 → 1.327 |
| 65,536 | 1.682 → **0.217** | 1.737 → 1.285 |
| 1,000,000 | 1.682 → **0.161** | 1.737 → 1.321 |

The second time, Charlie7 pays 7–10 times less than the first time, even a million characters later, while Kneser–Ney pays only about 25% less; most of the remaining cost is the first few characters, before a match of at least 5 characters exists. Distance makes no difference because the match experts index everything read, without a window.

For comparison, a transformer with a 256-character context window, like the nanoGPT model above, cannot see a passage that ended more than 256 characters earlier: this is a property of the architecture, not a measurement. Larger transformers have longer windows, and the cost of attention grows with the window; Charlie7's lookup costs the same at any distance.

## Lossless compression

Compression is the most direct test of a predictive model: the compressed size is the model's cross-entropy on the file, paid in real bytes, with the decoder proving that nothing was lost. Charlie7 compresses with the default preset, starting from nothing and learning as it reads. Every Charlie7 result was decompressed and compared byte for byte.

**Tiny Shakespeare** (English, 1,115,394 bytes):

| Compressor | bits per byte |
|---|---:|
| **Charlie7 2.0** | **2.029** |
| PPMd, order 6, 256 MB (the text method of 7-Zip) | 2.087 |
| bzip2 -9 | 2.356 |
| brotli -q 11 | 2.593 |
| xz -9e | 2.614 |
| zstd -19 | 2.642 |
| gzip -9 | 3.112 |

**ottoman_wikipedia.txt** (Turkish Wikipedia markup, the 2024 Charlie7 data, 2,577,669 bytes):

| Compressor | bits per byte |
|---|---:|
| **Charlie7 2.0** | **1.560** |
| PPMd, order 6, 256 MB | 1.678 |
| brotli -q 11 | 1.941 |
| xz -9e | 1.962 |
| zstd -19 | 2.024 |
| bzip2 -9 | 2.025 |
| gzip -9 | 2.566 |

Charlie7 is 3% smaller than PPMd on English and 7% smaller on Turkish, and 20–40% smaller than the everyday compressors. The price is speed: about 30 KB/s each way (37 s for Shakespeare, about 90 s for the Turkish file), where gzip and zstd run at many MB/s. Specialized context-mixing compressors such as PAQ8 and cmix compress text much further still; they show how far statistical modelling can go, and they are where Charlie7 can learn next.

## Generation

| Settings | characters/s | 20-character windows found verbatim in training text | 40-character windows |
|---|---:|---:|---:|
| temperature 0.8 | 18,656 | 1.4% | 0% |
| temperature 0.8, `maxCopy: 24` | 28,017 | 0.8% | 0% |
| real held-out Shakespeare, for scale | – | 0.2% | 0% |

The generated text is not a collage of quotations: no 40-character span of 3,000 generated characters appears anywhere in the training text. Sample (seed 1, temperature 0.8), not cherry-picked:

```
DUKE OF YORK:
Ah, what should and spurn at our partly know'st well know you in free considerived:
Let me embrace of carver.

TYBALT:
Nay, and practise rheum, which seem crown'd for words unknown meNA:
I am the trade, where is the this action of confess royal present bear come! Juliet's heirs,
Did you love down.
I had rather be their heads or their charge me.

MENENIUS:
Do their sovereign, bring him up his letters of this cover and a coward, it as a father
```

At this loss, both Charlie7 and the baby GPT produce text with the shape of a play (names, verse lines, archaic words) but little meaning. The loss numbers above are the honest comparison; samples are only an illustration.

## What is not measured here

* **Larger corpora.** Every result is on 1–3 MB of text. Whether count-based models keep pace with transformers on gigabytes of varied text is the real open question, and it is not answered here (see [THEORY.md](THEORY.md#8-what-this-does-and-does-not-show)).
* **Other machines.** Speeds are from one cloud CPU core; your numbers will differ. Probabilities and compressed bytes are identical everywhere (see [THEORY.md](THEORY.md#6-compression)).
* **Word-level tasks** such as question answering. Charlie7 is a character model.

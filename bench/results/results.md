# Charlie7 2.0.0 benchmark results

Run 2026-12-17 on Intel(R) Xeon(R) Processor (4 cores), Node v22.23.5.

## Language modelling: Tiny Shakespeare validation

| Model | bits/char | nats/char |
|---|---:|---:|
| Uniform guess (65 symbols) | 6.0444 | 4.1897 |
| Markov chain, order 3, add-0.1 | 2.5752 | 1.7850 |
| Charlie7 v0 idea (2024): distance vote, 100 chars | 4.7376 | 3.2839 |
| Kneser–Ney order 8 (Charlie7 preset "kn"), static | 2.1610 | 1.4979 |
| Kneser–Ney order 8 (Charlie7 preset "kn"), adaptive | 2.0102 | 1.3933 |
| Charlie7 2.0, preset "small", static | 2.1416 | 1.4844 |
| Charlie7 2.0, preset "small", adaptive | 1.9842 | 1.3753 |
| Charlie7 2.0 (default), static | 2.1185 | 1.4684 |
| Charlie7 2.0 (default), adaptive | 1.9576 | 1.3569 |
| nanoGPT "baby GPT" transformer (published, not run here) | 2.1203 | 1.4697 |

## Long-range recall (300-character passage, bits/char on its second appearance)

| Distance | Charlie7 first → second | Kneser–Ney 8 first → second | Transformer, context 256 |
|---:|---|---|---|
| 256 | 1.682 → **0.244** | 1.737 → 1.328 | out of reach (context window is 256 characters) |
| 4,096 | 1.682 → **0.251** | 1.737 → 1.327 | out of reach (context window is 256 characters) |
| 65,536 | 1.682 → **0.217** | 1.737 → 1.285 | out of reach (context window is 256 characters) |
| 1,000,000 | 1.682 → **0.161** | 1.737 → 1.321 | out of reach (context window is 256 characters) |

## Compression: Tiny Shakespeare (English plays) (1,115,394 bytes, bits per byte)

| Compressor | bits/byte |
|---|---:|
| **Charlie7 2.0** | 2.029 |
| PPMd (order 6, 256 MB) | 2.087 |
| bzip2 -9 | 2.356 |
| brotli -q 11 | 2.593 |
| xz -9e | 2.614 |
| zstd -19 | 2.642 |
| gzip -9 | 3.112 |

Round trip verified: true. Charlie7 time: 36.7 s to compress, 37 s to decompress.

## Compression: ottoman_wikipedia.txt (Turkish wiki markup) (2,577,669 bytes, bits per byte)

| Compressor | bits/byte |
|---|---:|
| **Charlie7 2.0** | 1.560 |
| PPMd (order 6, 256 MB) | 1.678 |
| brotli -q 11 | 1.941 |
| xz -9e | 1.962 |
| zstd -19 | 2.024 |
| bzip2 -9 | 2.025 |
| gzip -9 | 2.566 |

Round trip verified: true. Charlie7 time: 94.9 s to compress, 88 s to decompress.

## Generation

| Settings | tokens/s | verbatim 20-char windows | verbatim 40-char windows |
|---|---:|---:|---:|
| temperature 0.8 | 18656 | 1.4% | 0% |
| temperature 0.8, maxCopy 24 | 28017 | 0.8% | 0% |
| held-out real Shakespeare (for scale) | – | 0.2% | 0% |

Sample (seed 1, temperature 0.8):

```
raciden, where
should live in a happy man
so that it fair justice;
For then I'll have a broken of the hallour in your brother's life,--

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
Tha
```


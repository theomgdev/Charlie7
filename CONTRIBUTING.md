# Contributing to Charlie7

Thank you for wanting to help. Charlie7 exists to show how far language modelling can go with statistics and algorithms alone, so the most valuable contributions are ideas that make the model better, faster or easier to understand, backed by numbers.

Türkçe: issue ve PR'ları Türkçe de açabilirsin.

## The one rule

**No neural networks.** No embeddings learned by gradient descent, no backpropagation, no transformers, no imported pretrained models. Everything else from statistics, information theory, compression and algorithms is welcome: new context types, better smoothing, better mixing, data structures, tokenization, sampling.

## Before you open a pull request

1. `npm test` passes (Node 18 or newer, no dependencies to install).
2. If you changed the model, run the benchmarks and put the before/after numbers in the pull request:
   ```bash
   node bench/run.js --only lm      # language modelling, about 1 minute
   node bench/run.js                # everything, about 6 minutes
   ```
3. Tune only on the development split (train on the first 81% of Tiny Shakespeare, score 81–90%). Never pick settings by looking at the validation score: it is what everyone compares against.
4. Keep the probability path to `+ − × ÷` and integer operations. Compressed files must decode identically on every JavaScript engine; `Math.exp`, `Math.log` or `Math.pow` in that path would break this.
5. Report static and adaptive results separately.

## Reporting bugs and ideas

Open an [issue](https://github.com/theomgdev/Charlie7/issues) with what you did, what you expected and what happened. For model ideas, a short explanation of why it should help is enough to start a discussion; a dev-split number is even better.

## Code style

* Plain modern JavaScript (ES modules), no build step, no dependencies. The same files run in Node and in the browser.
* Typed arrays for anything that grows with the text.
* Comments explain *why*; the math lives in [THEORY.md](THEORY.md).

## Project layout

See the table in the [README](README.md#repository).

## Code of conduct

This project follows the [Contributor Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).

When you change anything under `web/`, bump the `?v=` number on the two lines in `index.html` that load `web/style.css` and `web/app.js`, so visitors don't get a cached copy.

# How Charlie7 works

Charlie7 is a sequence model in which every number is a count, a ratio of counts or a mixture weight with a closed-form update. There are no embeddings, no hidden layers, no gradient descent and no backpropagation. This page states the model exactly, so that each claim in the [benchmarks](BENCHMARKS.md) can be traced back to a formula.

Türkçe özet: [README_TR.md](README_TR.md#nasıl-çalışır).

## 1. The task

Given a stream of symbols $x_1, x_2, \dots$ (characters or bytes), predict a full distribution $P(x_t \mid x_{<t})$. The quality measure is the cross-entropy on text the model has not seen,

$$H = -\frac{1}{n}\sum_{t} \log_2 P(x_t \mid x_{<t}) \quad \text{bits per symbol},$$

which is also, to within a few bytes, the size of that text after arithmetic coding with the model (section 6). Transformers trained with a cross-entropy loss are measured with the same number; nanoGPT reports it in nats ($\text{nats} = \text{bits} \times \ln 2$).

Charlie7 is trained in a single prequential pass: for each position it first predicts $x_t$, then updates its counts and weights with the true $x_t$. Generation samples from $P$ and feeds the sample back in.

## 2. Experts

Each expert $k$ gives a complete distribution $p_k(\cdot)$. The default model has 18 experts.

### 2.1 Interpolated modified Kneser–Ney, one expert per order (kn0 … kn8)

For context $h$ of length $o$ (the last $o$ symbols), with counts $c(h, x)$, total $c(h) = \sum_x c(h,x)$, and $N_i(h)$ the number of symbols seen exactly $i$ times after $h$ ($N_{3+}$ for three or more):

$$p_{o}(x \mid h) = \frac{\max\bigl(c(h,x) - D_o(c(h,x)),\,0\bigr)}{c(h)} + \gamma(h)\, p_{o-1}(x \mid h'),\qquad \gamma(h) = \frac{D_{o,1}N_1(h) + D_{o,2}N_2(h) + D_{o,3}N_{3+}(h)}{c(h)}$$

where $h'$ drops the oldest symbol, and $p_{-1}$ is uniform over the vocabulary. If $h$ was never seen, $p_o = p_{o-1}$.

* **Discounts** follow Chen & Goodman (1999): from the count-of-counts $n_1..n_4$ of each order, $Y = n_1/(n_1 + 2n_2)$ and $D_1 = 1-2Y\,n_2/n_1$, $D_2 = 2-3Y\,n_3/n_2$, $D_3 = 3-4Y\,n_4/n_3$. They are re-estimated every 4,096 symbols. Charlie7 multiplies $D_1$ by 1.3 (`knD1`), a value chosen on the development split; it helps because character contexts are far more repetitive than the word contexts the original estimates were derived for.
* **Continuation counts.** Lower orders do not count raw occurrences. A symbol is counted in the order-$(o-1)$ table only when it is new in the order-$o$ context (update exclusion), which is the online form of Kneser–Ney's "how many different contexts did $x$ follow" statistic.

Each order is kept as a separate expert. $p_8$ is the usual Kneser–Ney model; the lower orders let the mixer choose a shorter context when the long one is unreliable.

### 2.2 Match experts (match5, match10, match16, match32): unbounded context

For a minimum length $L$, the expert hashes the last $L$ symbols and looks up the most recent earlier position where the same $L$ symbols occurred, *at any distance* in everything read so far. If found, it predicts that the text continues as it did there, and it keeps following the match as long as the prediction comes true. With current match length $\ell$ and predicted symbol $y$:

$$p_{\text{match}}(x) = q(\ell)\,[x = y] + \bigl(1-q(\ell)\bigr)\, p_8(x)$$

$q(\ell)$ is the measured hit rate of matches of length $\ell$ so far (32 length buckets, counts start at ½). This is the part of the model that has no context window: a passage seen once, a million characters ago, is predicted almost for free the second time ([benchmarks](BENCHMARKS.md#long-range-memory)). The match tables grow with the text (up to $2^{24}$ entries each), and history is kept in full.

### 2.3 Chain experts: hierarchical Pitman–Yor over abstract contexts

A chain is a sequence of increasingly specific contexts $u_1 \subset u_2 \subset \dots$ that are not plain "last $n$ characters". Each level is a Pitman–Yor-style predictive rule with discount $d = 0.75$ and concentration $\theta = 0.5$, built on the level below:

$$P_l(x) = \frac{\max(c_l(x) - d, 0) + (\theta + d\,t_l)\,P_{l-1}(x)}{c_l + \theta}, \qquad P_0 = p_8$$

with $t_l$ the number of distinct symbols seen in that context (the one-table-per-symbol approximation of the Chinese restaurant process). The chains are:

| Chain | Contexts (generic → specific) |
|---|---|
| `word` | current partial word · previous word + partial word · two previous words + partial word |
| `sparse` | symbols 2–3 back · symbols 2–4 back (skipping the last one) |
| `line` | column on the line + line signature · same + last symbol |
| `fold` | the last 3…6 symbols, lower-cased |

### 2.4 Skip expert: the original 2024 idea

Charlie7 v0 predicted the next token by letting every earlier token vote for what followed it at that distance in training. That idea is kept as one expert: for the last $D = 8$ symbols, with $C_d(a, x)$ the number of times $x$ followed symbol $a$ at distance $d$,

$$p_{\text{skip}}(x) = \frac{\sum_{d=1}^{D} C_d(x_{t-d}, x) + \beta\, p_8(x)}{\sum_{d=1}^{D} C_d(x_{t-d}) + \beta},\qquad \beta = 4.$$

On its own, an unweighted vote is a weak model (4.74 bits/char on Shakespeare, see benchmarks); the mixer gives it weight only where it helps.

## 3. Mixing: Soft-Bayes with fixed share

The experts are combined linearly, $P(x) = \sum_k w_k p_k(x)$, with weights on the probability simplex. After observing $x$, every weight set that took part is updated with **Soft-Bayes** (Orseau, Lattimore & Legg, 2017) and **fixed share** (Herbster & Warmuth, 1998):

$$w_k \leftarrow (1-\alpha)\, w_k\Bigl(1 + \eta\Bigl(\frac{p_k(x)}{P(x)} - 1\Bigr)\Bigr) + \frac{\alpha}{K}, \qquad \eta = 0.15.$$

Soft-Bayes is an exponentiated-gradient-like rule for log loss that stays on the simplex without normalization and has a regret bound against the best fixed mixture, $O(\sqrt{TK\log K})$, without assuming bounded probabilities. Fixed share ($\alpha = 10^{-4}$) keeps every expert's weight above a floor, so the mixer can switch quickly when the text changes (the bound then holds against the best *sequence* of mixtures with few switches).

**Context-selected weight sets.** One weight vector is not enough: after a 30-symbol match the match expert should dominate, at the start of a word the word chain matters more. So there are 5 selectors, each choosing one weight vector from a small table using a cheap feature of the current context:

| Selector | Feature | Sets |
|---|---|---|
| `order` | longest seen Kneser–Ney order, and whether its context was deterministic so far | 18 |
| `match` | coarse length of the longest current match × class of the last symbol | 32 |
| `sym1` | the last symbol | vocab |
| `sym2` | the last symbol × class of the one before | 4 × vocab |
| `word` | length of the current word × depth of the word chain | 32 |

Each selector gives a mixture $P_s$; a second Soft-Bayes layer mixes the five, with its own weight vector chosen by (`order`, deterministic). Both layers are updated after every symbol.

**Averaged weights for frozen use.** During training the weights keep moving. When the model is frozen (static evaluation, generation), Charlie7 uses a running average of each weight set, $\bar w \leftarrow \bar w + r(w - \bar w)$ with $r = \max(3\cdot10^{-4}, 1/\text{visits})$: a plain mean for rarely used sets and an exponential average for frequent ones (Polyak averaging). This gives about 0.004 bits/char on held-out text over the last online weights.

## 4. Static and adaptive use

* **Static:** counts and weights are frozen after training. This is the setting a trained transformer is evaluated in, and the one compared to nanoGPT.
* **Adaptive:** the model keeps learning while it reads the test text (dynamic evaluation, Krause et al. 2018). It is cheap here because learning is the same pass as predicting, and it is how the compressor works. Adaptive numbers are always reported separately, never mixed with static ones.

## 5. Generation

Generation samples from the frozen distribution with the usual controls: temperature, top-k, top-p (nucleus), min-p and a seed (xoshiro128** generator, so a seed gives the same text on every machine). One extra control exists because the model can quote: `maxCopy` removes the match prediction from the distribution once the current verbatim run from the training text reaches that length, which forces the text to diverge.

## 6. Compression

A model that assigns probability $p$ to the next byte can store it in $-\log_2 p$ bits. `compress()` turns the byte-level distribution into integer frequencies ($f_i = 1 + \lfloor p_i (2^{16} - 256)\rfloor$, so no byte is impossible) and drives a 32-bit arithmetic coder (Witten, Neal & Cleary 1987). The decoder runs the same model and sees the same frequencies.

This only works if both sides compute bit-identical probabilities. Charlie7's probability path uses only addition, subtraction, multiplication and division of IEEE-754 doubles (no `exp`, `log` or `pow`), and integer hashing. IEEE-754 requires those operations to be correctly rounded, so the result is the same in Node, Chrome, Firefox and Safari. The container stores the model options, the length and a CRC-32 of the original data, so damage is detected.

## 7. Cost

| | Default preset, Tiny Shakespeare (1 M characters) |
|---|---|
| Training | one pass, about 13 s on one core (~76,000 characters/s) |
| Static evaluation | ~100,000 characters/s |
| Memory | about 210 MB of count tables and history (`small` preset: 86 MB) |
| Generation | about 18,000 characters/s |
| Parameters trained by gradient descent | 0 |

The count tables grow with the text; there is no fixed parameter budget. Memory is the main cost, and the `small` preset trades 0.023 bits/char for 40% of it and three times the speed.

## 8. What this does and does not show

* It shows that for character-level modelling of a 1 MB corpus, a carefully built count-based model matches a small trained transformer on the standard metric, trains in seconds on a CPU, and has a memory with no fixed window.
* It does not show that the same holds at the scale of modern large language models. Transformers learn representations (similar words behave similarly) that counts only approximate through the chain contexts; on large, diverse corpora that matters, and the best statistical compressors (PAQ, cmix) close the gap with far heavier machinery. That is the open question this project is about.

## References

* S. F. Chen, J. Goodman. *An empirical study of smoothing techniques for language modeling.* Computer Speech & Language, 1999.
* R. Kneser, H. Ney. *Improved backing-off for M-gram language modeling.* ICASSP 1995.
* Y. W. Teh. *A hierarchical Bayesian language model based on Pitman–Yor processes.* ACL 2006.
* L. Orseau, T. Lattimore, S. Legg. *Soft-Bayes: Prod for mixtures of experts with log-loss.* ALT 2017.
* M. Herbster, M. K. Warmuth. *Tracking the best expert.* Machine Learning, 1998.
* J. G. Cleary, I. H. Witten. *Data compression using adaptive coding and partial string matching (PPM).* IEEE Trans. Communications, 1984.
* M. Mahoney. *Adaptive weighing of context models for lossless data compression* (PAQ). 2005.
* I. H. Witten, R. M. Neal, J. G. Cleary. *Arithmetic coding for data compression.* CACM, 1987.
* B. Krause, E. Kahembwe, I. Murray, S. Renals. *Dynamic evaluation of neural sequence models.* ICML 2018.
* A. Karpathy. *nanoGPT*, shakespeare_char example. github.com/karpathy/nanoGPT.

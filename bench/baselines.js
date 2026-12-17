/**
 * Simple reference models for the benchmarks. Each exposes
 *   train(ids)               learn from a Uint16Array of symbol ids
 *   bits(ids, context)       total bits to code ids (static, no learning)
 */

/** Every symbol equally likely. */
export class Uniform {
  constructor(V) { this.V = V; }
  train() {}
  bits(ids) { return ids.length * Math.log2(this.V); }
}

/**
 * The textbook Markov chain: an order-n character model with add-alpha
 * (Lidstone) smoothing. No back-off, no interpolation.
 */
export class MarkovAddAlpha {
  constructor(V, order, alpha) { this.V = V; this.n = order; this.alpha = alpha; this.ctx = new Map(); }
  _key(ids, i) {
    let k = 0;
    for (let j = 1; j <= this.n; j++) k = k * 131 + (i - j >= 0 ? ids[i - j] + 1 : 0);
    return k;
  }
  train(ids) {
    for (let i = 0; i < ids.length; i++) {
      const k = this._key(ids, i);
      let e = this.ctx.get(k);
      if (!e) { e = { t: 0, c: new Map() }; this.ctx.set(k, e); }
      e.t++;
      e.c.set(ids[i], (e.c.get(ids[i]) || 0) + 1);
    }
  }
  bits(ids, context = new Uint16Array(0)) {
    const all = new Uint16Array(context.length + ids.length);
    all.set(context); all.set(ids, context.length);
    let b = 0;
    for (let i = context.length; i < all.length; i++) {
      const e = this.ctx.get(this._key(all, i));
      const c = e ? e.c.get(all[i]) || 0 : 0;
      const t = e ? e.t : 0;
      b -= Math.log2((c + this.alpha) / (t + this.alpha * this.V));
    }
    return b;
  }
}

/**
 * The 2024 Charlie7 v0 idea made into a probability model: every one of the
 * last D symbols votes for what followed it at that distance in training;
 * votes are summed and normalized, with add-alpha smoothing. Same rule as
 * legacy/v0.cjs at token length 1 (characters), minus its preprocessing.
 */
export class V0DistanceVote {
  constructor(V, D, alpha = 0.05) {
    this.V = V; this.D = D; this.alpha = alpha;
    this.c = new Float64Array(V * D * V);
    this.tot = new Float64Array(V * D);
  }
  train(ids) {
    const { V, D, c, tot } = this;
    for (let i = 0; i < ids.length; i++) {
      for (let d = 1; d <= D && i - d >= 0; d++) {
        const row = ids[i - d] * D + (d - 1);
        c[row * V + ids[i]]++;
        tot[row]++;
      }
    }
  }
  bits(ids, context = new Uint16Array(0)) {
    const { V, D, c, tot, alpha } = this;
    const all = new Uint16Array(context.length + ids.length);
    all.set(context); all.set(ids, context.length);
    let b = 0;
    for (let i = context.length; i < all.length; i++) {
      let num = alpha / V, den = alpha;
      for (let d = 1; d <= D && i - d >= 0; d++) {
        const row = all[i - d] * D + (d - 1);
        if (tot[row] === 0) continue;
        num += c[row * V + all[i]] / tot[row];
        den += 1;
      }
      // each distance votes with its normalized counts; alpha is the weight
      // of a uniform vote that keeps unseen symbols possible
      b -= Math.log2(num / den);
    }
    return b;
  }
}

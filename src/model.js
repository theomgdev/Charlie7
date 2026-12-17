/**
 * Charlie7 core model: a hierarchical Bayesian, context-mixing sequence model.
 *
 * No neural network, no embeddings, no backpropagation. Every number in here
 * is a count, a ratio of counts, or a mixture weight updated by a closed-form
 * multiplicative rule. The probability path uses only + − × ÷ (plus integer
 * hashing), so the same input gives bit-identical probabilities on every
 * JavaScript engine. That is what lets the arithmetic coder in compress.js
 * round-trip across Node, Chrome, Firefox and Safari.
 *
 * Experts (each one a full probability distribution over the next symbol):
 *   KN[o], o = 0..N   interpolated modified Kneser–Ney, one expert per order
 *   MATCH[j]          long-range copy models: the longest earlier occurrence
 *                     of the last L_j symbols, at any distance (unbounded context)
 *   CHAIN[j]          hierarchical Pitman–Yor chains over abstract contexts:
 *                     whole previous words, skip-grams, line structure
 *   SKIP              Charlie7 v0's distance-voting idea, made probabilistic
 *
 * Mixing: Soft-Bayes (Orseau, Lattimore & Legg, 2017) with fixed share
 * (Herbster & Warmuth, 1998) in several context-selected weight sets, combined
 * by a second Soft-Bayes layer. A Polyak (running) average of the weights is
 * kept for frozen use, which generalizes better than the last online weights.
 */

import { ContextTable } from './table.js';
import { mix, mix2 } from './hash.js';

export const MODEL_DEFAULTS = Object.freeze({
  order: 8,
  knD1: 1.3,
  knD2: 1,
  knD3: 1,
  knTheta: 0,
  matchMinLens: [5, 10, 16, 32],
  chains: ['word', 'sparse', 'line', 'fold'],
  chainD: 0.75,
  chainTheta: 0.5,
  skip: true,
  skipDistances: 8,
  skipBeta: 4.0,
  selectors: ['order', 'match', 'sym1', 'sym2', 'word'],
  eta1: 0.15,
  share1: 1e-4,
  eta2: 0.15,
  share2: 1e-3,
  avgRate: 3e-4,
  mixer: true,
  countLimit: 0,
});

/** Number of context levels of each chain type, generic → specific. */
export const CHAIN_LEVELS = Object.freeze({ word: 3, fold: 4, sparse: 2, line: 2 });

const RING = 256;
const RMASK = RING - 1;
const MAXLEN = 65535;
const NONE = 0xffff;

function lenBucket(len) {
  if (len < 16) return len;
  if (len < 32) return 16 + ((len - 16) >> 2);
  if (len < 64) return 20 + ((len - 32) >> 3);
  if (len < 512) return 24 + Math.min(6, (len - 64) >> 6);
  return 31;
}

function coarseLen(len) {
  if (len === 0) return 0;
  if (len < 8) return 1;
  if (len < 12) return 2;
  if (len < 16) return 3;
  if (len < 24) return 4;
  if (len < 32) return 5;
  if (len < 64) return 6;
  return 7;
}

export class Model {
  /**
   * @param {number} vocabSize number of distinct symbols (ids 0..vocabSize-1, at most 65535)
   * @param {{classes?: Uint8Array, fold?: Uint32Array}} meta per-symbol class
   *   (0 word char, 1 space, 2 newline, 3 other) and case-folded id
   * @param {object} opts see MODEL_DEFAULTS
   */
  constructor(vocabSize, meta = {}, opts = {}) {
    if (!(vocabSize >= 2 && vocabSize <= 65535)) throw new RangeError('vocabSize must be in 2..65535');
    const o = { ...MODEL_DEFAULTS, ...opts };
    this.opts = o;
    this.A = vocabSize;
    this.N = o.order;
    this.cls = meta.classes || new Uint8Array(vocabSize);
    this.fold = meta.fold || Uint32Array.from({ length: vocabSize }, (_, i) => i);

    // Kneser–Ney tables, one per order 0..N
    this.kn = [];
    for (let k = 0; k <= this.N; k++) this.kn.push(new ContextTable(k === 0 ? 2 : 12, 1 << 12));
    this.D1 = new Float64Array(this.N + 1).fill(0.6);
    this.D2 = new Float64Array(this.N + 1).fill(1.0);
    this.D3 = new Float64Array(this.N + 1).fill(1.4);
    this.discountClock = 0;

    // learned history and long-range match models
    this.hist = new Uint16Array(1 << 16);
    this.histLen = 0;
    this.match = o.matchMinLens.map((L) => ({
      L,
      bits: 16,
      tab: new Int32Array(1 << 16),
      ptr: 0,
      len: 0,
      hits: new Float64Array(32).fill(0.5),
      tries: new Float64Array(32).fill(1),
    }));

    // abstract-context chains
    this.chains = o.chains.map((name) => {
      const levels = CHAIN_LEVELS[name];
      if (!levels) throw new Error(`unknown chain "${name}"`);
      return {
        name,
        tabs: Array.from({ length: levels }, () => new ContextTable(12, 1 << 12)),
        ctx: new Uint32Array(levels),
        slot: new Int32Array(levels),
      };
    });

    // Charlie7 v0 distance vote, dense (only for small vocabularies)
    this.useSkip = o.skip && vocabSize <= 1024;
    if (this.useSkip) {
      this.skipCnt = new Uint32Array(o.skipDistances * vocabSize * vocabSize);
      this.skipTot = new Uint32Array(o.skipDistances * vocabSize);
    }

    // expert layout
    this.nKN = this.N + 1;
    this.iMatch = this.nKN;
    this.iChain = this.iMatch + this.match.length;
    this.iSkip = this.iChain + this.chains.length;
    this.K = this.iSkip + (this.useSkip ? 1 : 0);
    this.p = new Float64Array(this.K);

    // mixer
    const small = vocabSize <= 1024;
    const SEL = {
      order: 2 * (this.N + 1),
      match: 8 * 4,
      sym1: small ? vocabSize : 4,
      sym2: small ? vocabSize * 4 : 16,
      word: 8 * 4,
    };
    this.selNames = o.selectors.slice();
    for (const n of this.selNames) if (!SEL[n]) throw new Error(`unknown selector "${n}"`);
    this.selSizes = this.selNames.map((n) => SEL[n]);
    this.S = this.selSizes.length;
    this.mw = this.selSizes.map((n) => new Float64Array(n * this.K).fill(1 / this.K));
    this.v2sets = 2 * (this.N + 1);
    this.v = new Float64Array(this.v2sets * this.S).fill(1 / this.S);
    this.avgW = this.mw.map((w) => Float64Array.from(w));
    this.avgV = Float64Array.from(this.v);
    this.visits = this.selSizes.map((n) => new Float64Array(n));
    this.vVisits = new Float64Array(this.v2sets);
    this.frozen = false; // when true, predictions use the averaged weights
    this.sel = new Int32Array(this.S);
    this.vsel = 0;
    this.pm = new Float64Array(this.S);
    this.steps = 0;

    // current-stream state
    this.ring = new Uint32Array(RING);
    this.pos = 0;
    this.h = new Uint32Array(this.N + 1);
    this.slot = new Int32Array(this.N + 1);
    this.gam = new Float64Array(this.N + 1);
    this.invT = new Float64Array(this.N + 1);
    this.hiOrder = 0;
    this.wh = 0; this.w1 = 0; this.w2 = 0; this.wlen = 0;
    this.col = 0; this.lineSig = 0;
    this.prepared = false;

    this.dense = [];
    for (let k = 0; k <= this.N; k++) this.dense.push(new Float64Array(vocabSize));
    this.tmp = new Float64Array(vocabSize);
    this.eff = new Float64Array(this.K);
    this.lastP = 0;
    this.seen = 0;
  }

  /** Names of the experts, in mixer order. */
  expertNames() {
    const n = [];
    for (let k = 0; k <= this.N; k++) n.push(`kn${k}`);
    for (const m of this.match) n.push(`match${m.L}`);
    for (const c of this.chains) n.push(`chain:${c.name}`);
    if (this.useSkip) n.push('skip');
    return n;
  }

  /** Symbol i positions back in the current stream (1 = last). */
  back(i) {
    return this.ring[(this.pos - i) & RMASK];
  }

  /** Forget the current stream context (keeps all learned statistics). */
  resetContext() {
    this.pos = 0;
    this.ring.fill(0);
    this.wh = this.w1 = this.w2 = this.wlen = 0;
    this.col = 0; this.lineSig = 0;
    for (const m of this.match) { m.len = 0; m.ptr = 0; }
    this.prepared = false;
  }

  _updateDiscounts() {
    const o = this.opts;
    for (let k = 0; k <= this.N; k++) {
      const c = this.kn[k].coc;
      const n1 = c[1], n2 = c[2], n3 = c[3], n4 = c[4];
      if (n1 < 1 || n2 < 1 || n3 < 1) continue;
      const Y = n1 / (n1 + 2 * n2);
      this.D1[k] = Math.min(0.99, Math.max(0.05, o.knD1 * (1 - 2 * Y * n2 / n1)));
      this.D2[k] = Math.min(1.99, Math.max(0.1, o.knD2 * (2 - 3 * Y * n3 / n2)));
      this.D3[k] = Math.min(2.99, Math.max(0.15, o.knD3 * (n4 > 0 ? 3 - 4 * Y * n4 / n3 : 1.5)));
    }
  }

  _disc(k, c) {
    return c === 1 ? this.D1[k] : c === 2 ? this.D2[k] : this.D3[k];
  }

  /** Compute hashes, table slots and mixer selectors for the next symbol. */
  prepare() {
    const N = this.N, pos = this.pos, theta = this.opts.knTheta;
    let h = 0x2545f491, hi = 0;
    for (let k = 0; k <= N; k++) {
      if (k > pos) {
        for (let j = k; j <= N; j++) { this.slot[j] = -1; this.gam[j] = 1; this.invT[j] = 0; }
        break;
      }
      if (k > 0) h = mix(h, this.back(k));
      this.h[k] = h;
      const t = this.kn[k];
      const s = t.find(h);
      if (s >= 0 && t.total[s] > 0) {
        const T = t.total[s] + theta;
        this.slot[k] = s;
        this.invT[k] = 1 / T;
        this.gam[k] = (theta + this.D1[k] * t.n1[s] + this.D2[k] * t.n2[s] + this.D3[k] * t.n3[s]) / T;
        hi = k;
      } else {
        this.slot[k] = -1; this.gam[k] = 1; this.invT[k] = 0;
      }
    }
    this.hiOrder = hi;

    for (const c of this.chains) {
      const ctx = c.ctx;
      switch (c.name) {
        case 'word':
          ctx[0] = mix(0x1101, this.wh);
          ctx[1] = mix2(0x1102, this.w1, this.wh);
          ctx[2] = mix(mix2(0x1103, this.w2, this.w1), this.wh);
          break;
        case 'fold': {
          let fh = 0x2201;
          for (let k = 1; k <= 6; k++) {
            fh = mix(fh, k <= pos ? this.fold[this.back(k)] : NONE);
            if (k >= 3) ctx[k - 3] = fh;
          }
          break;
        }
        case 'sparse': {
          const s2 = pos >= 2 ? this.back(2) : NONE, s3 = pos >= 3 ? this.back(3) : NONE, s4 = pos >= 4 ? this.back(4) : NONE;
          ctx[0] = mix2(0x3301, s2, s3);
          ctx[1] = mix(mix2(0x3302, s2, s3), s4);
          break;
        }
        case 'line': {
          const col = Math.min(this.col, 31);
          ctx[0] = mix2(0x4401, col, this.lineSig);
          ctx[1] = mix(mix2(0x4402, col, this.lineSig), pos > 0 ? this.back(1) : NONE);
          break;
        }
      }
      for (let l = 0; l < ctx.length; l++) c.slot[l] = c.tabs[l].find(ctx[l]);
    }

    // mixer selectors
    const ht = this.kn[hi], hs = this.slot[hi];
    const det = hs >= 0 && ht.n1[hs] + ht.n2[hs] + ht.n3[hs] === 1 ? 1 : 0;
    let best = 0;
    for (const m of this.match) if (m.len > best) best = m.len;
    const c1 = pos > 0 ? this.cls[this.back(1)] : 2;
    const c2 = pos > 1 ? this.cls[this.back(2)] : 2;
    const small = this.A <= 1024;
    for (let i = 0; i < this.S; i++) {
      let v = 0;
      switch (this.selNames[i]) {
        case 'order': v = hi * 2 + det; break;
        case 'match': v = coarseLen(best) * 4 + c1; break;
        case 'sym1': v = small ? (pos > 0 ? this.back(1) : 0) : c1; break;
        case 'sym2': v = small ? (pos > 0 ? this.back(1) : 0) * 4 + c2 : c1 * 4 + c2; break;
        case 'word': {
          let depth = 0;
          const wc = this.chains.find((c) => c.name === 'word');
          if (wc) for (let l = 0; l < wc.slot.length; l++) if (wc.slot[l] >= 0) depth = l + 1;
          v = Math.min(this.wlen, 7) * 4 + depth;
          break;
        }
      }
      this.sel[i] = v;
    }
    this.vsel = (hi * 2 + det) * this.S;
    this.prepared = true;
  }

  _matchQ(m) {
    const b = lenBucket(m.len);
    return m.hits[b] / m.tries[b];
  }

  /** Fill this.p with every expert's probability of x; return the mixed probability. */
  probOf(x) {
    if (!this.prepared) this.prepare();
    const N = this.N, p = this.p;
    let prev = 1 / this.A;
    for (let k = 0; k <= N; k++) {
      const s = this.slot[k];
      if (s >= 0) {
        const c = this.kn[k].count(s, x);
        prev = (c > 0 ? (c - this._disc(k, c)) * this.invT[k] : 0) + this.gam[k] * prev;
      }
      p[k] = prev;
    }
    const B = prev;
    if (!this.opts.mixer) { this.lastP = B; return B; }

    for (let j = 0; j < this.match.length; j++) {
      const m = this.match[j];
      if (m.len > 0) {
        const q = this._matchQ(m);
        p[this.iMatch + j] = (this.hist[m.ptr] === x ? q : 0) + (1 - q) * B;
      } else p[this.iMatch + j] = B;
    }

    const cd = this.opts.chainD, ct = this.opts.chainTheta;
    for (let j = 0; j < this.chains.length; j++) {
      const c = this.chains[j];
      let q = B;
      for (let l = 0; l < c.tabs.length; l++) {
        const s = c.slot[l];
        if (s < 0) continue;
        const t = c.tabs[l];
        const T = t.total[s];
        if (T === 0) continue;
        const cnt = t.count(s, x);
        const u = t.n1[s] + t.n2[s] + t.n3[s];
        q = ((cnt > cd ? cnt - cd : 0) + (ct + cd * u) * q) / (T + ct);
      }
      p[this.iChain + j] = q;
    }

    if (this.useSkip) {
      const A = this.A, D = Math.min(this.opts.skipDistances, this.pos);
      let V = 0, T = 0;
      for (let d = 1; d <= D; d++) {
        const row = (d - 1) * A + this.back(d);
        V += this.skipCnt[row * A + x];
        T += this.skipTot[row];
      }
      const sb = this.opts.skipBeta;
      p[this.iSkip] = (V + sb * B) / (T + sb);
    }

    const K = this.K, W = this.frozen ? this.avgW : this.mw, V = this.frozen ? this.avgV : this.v;
    let P = 0;
    for (let s = 0; s < this.S; s++) {
      const w = W[s], off = this.sel[s] * K;
      let a = 0;
      for (let k = 0; k < K; k++) a += w[off + k] * p[k];
      this.pm[s] = a;
      P += V[this.vsel + s] * a;
    }
    this.lastP = P;
    return P;
  }

  /** Soft-Bayes + fixed-share update of both mixer layers (after probOf). */
  _learnMixer() {
    if (!this.opts.mixer) return;
    const K = this.K, p = this.p, S = this.S;
    const eta1 = this.opts.eta1, keep1 = 1 - this.opts.share1, base1 = this.opts.share1 / K;
    const ar = this.opts.avgRate;
    this.steps++;
    for (let s = 0; s < S; s++) {
      const w = this.mw[s], a = this.avgW[s], off = this.sel[s] * K;
      const inv = 1 / this.pm[s];
      // per-set Polyak average: plain mean at first, then an exponential average
      const r = Math.max(ar, 1 / ++this.visits[s][this.sel[s]]);
      for (let k = 0; k < K; k++) {
        const i = off + k;
        const nw = keep1 * w[i] * (1 + eta1 * (p[k] * inv - 1)) + base1;
        w[i] = nw;
        a[i] += r * (nw - a[i]);
      }
    }
    const eta2 = this.opts.eta2, keep2 = 1 - this.opts.share2, base2 = this.opts.share2 / S;
    const inv = 1 / this.lastP, vs = this.vsel;
    const r = Math.max(ar, 1 / ++this.vVisits[vs / S]);
    for (let s = 0; s < S; s++) {
      const nv = keep2 * this.v[vs + s] * (1 + eta2 * (this.pm[s] * inv - 1)) + base2;
      this.v[vs + s] = nv;
      this.avgV[vs + s] += r * (nv - this.avgV[vs + s]);
    }
  }

  _growMatchTable(m) {
    const bits = m.bits + 1;
    m.bits = bits;
    m.tab = new Int32Array(1 << bits);
    const L = m.L, hist = this.hist;
    for (let end = L; end <= this.histLen; end++) {
      let hh = 0x3c6ef372 ^ L;
      for (let i = 1; i <= L; i++) hh = mix(hh, hist[end - i]);
      m.tab[hh >>> (32 - bits)] = end;
    }
  }

  /**
   * Consume symbol x. With learn = true the model updates its statistics
   * (call probOf(x) first, as in prequential training or adaptive use);
   * with learn = false it only advances the context (frozen use).
   */
  advance(x, learn) {
    if (!this.prepared) this.prepare();
    const N = this.N, A = this.A;
    if (learn) {
      if (this.frozen) throw new Error('model is frozen; unfreeze it before learning');
      this._learnMixer();
      const lim = this.opts.countLimit;
      // KN counts with update exclusion: lower orders hold continuation counts
      for (let k = Math.min(N, this.pos); k >= 0; k--) {
        const t = this.kn[k];
        const s = t.slot(this.h[k]);
        const before = t.inc(s, x);
        if (lim && t.total[s] > lim) t.halve(s);
        if (before > 0) break;
      }
      if (++this.discountClock >= 4096) { this.discountClock = 0; this._updateDiscounts(); }
      for (const m of this.match) {
        if (m.len > 0) {
          const b = lenBucket(m.len);
          m.tries[b] += 1;
          if (this.hist[m.ptr] === x) m.hits[b] += 1;
        }
      }
      for (const c of this.chains) {
        for (let l = 0; l < c.tabs.length; l++) {
          const t = c.tabs[l];
          const s = t.slot(c.ctx[l]);
          t.inc(s, x);
          if (lim && t.total[s] > lim) t.halve(s);
        }
      }
      if (this.useSkip) {
        const D = Math.min(this.opts.skipDistances, this.pos);
        for (let d = 1; d <= D; d++) {
          const row = (d - 1) * A + this.back(d);
          this.skipCnt[row * A + x]++;
          this.skipTot[row]++;
        }
      }
      this.seen++;
    }

    // follow active matches
    const limit = learn ? this.histLen + 1 : this.histLen;
    for (const m of this.match) {
      if (m.len > 0) {
        if (this.hist[m.ptr] === x && m.ptr + 1 < limit) {
          m.ptr++;
          if (m.len < MAXLEN) m.len++;
        } else m.len = 0;
      }
    }

    this.ring[this.pos & RMASK] = x;
    this.pos++;
    if (learn) {
      if (this.histLen >= this.hist.length) {
        const nh = new Uint16Array(this.hist.length * 2);
        nh.set(this.hist);
        this.hist = nh;
      }
      this.hist[this.histLen++] = x;
    }

    const cx = this.cls[x];
    if (cx === 0) { this.wh = mix(this.wh || 0x7f4a7c15, this.fold[x]); this.wlen++; }
    else { if (this.wh) { this.w2 = this.w1; this.w1 = this.wh; this.wh = 0; } this.wlen = 0; }
    if (cx === 2) { this.col = 0; this.lineSig = 0; }
    else { if (this.col < 4) this.lineSig = mix(this.lineSig, x); this.col++; }

    for (const m of this.match) {
      const L = m.L;
      if (this.pos < L) continue;
      if (learn && this.histLen > (1 << m.bits) && m.bits < 24) this._growMatchTable(m);
      let hh = 0x3c6ef372 ^ L;
      for (let i = 1; i <= L; i++) hh = mix(hh, this.back(i));
      const idx = hh >>> (32 - m.bits);
      if (m.len === 0) {
        const cand = m.tab[idx];
        if (cand > 0 && cand < this.histLen) {
          let k = 0;
          const maxk = Math.min(cand, this.pos, 400);
          while (k < maxk && this.hist[cand - 1 - k] === this.back(k + 1)) k++;
          if (k >= L) { m.ptr = cand; m.len = k; }
        }
      }
      if (learn) m.tab[idx] = this.histLen;
    }
    this.prepared = false;
  }

  /**
   * Full next-symbol distribution written into out (Float64Array of length A),
   * renormalized to sum to 1.
   */
  distribution(out) {
    if (!this.prepared) this.prepare();
    const A = this.A, N = this.N, K = this.K;
    let prevArr = null;
    for (let k = 0; k <= N; k++) {
      const cur = this.dense[k];
      if (prevArr === null) cur.fill(1 / A); else cur.set(prevArr);
      const s = this.slot[k];
      if (s >= 0) {
        const g = this.gam[k], it = this.invT[k];
        for (let i = 0; i < A; i++) cur[i] *= g;
        const t = this.kn[k];
        for (let ent = t.head[s]; ent >= 0; ent = t.eNext[ent]) {
          const c = t.eCnt[ent];
          if (c > 0) cur[t.eSym[ent]] += (c - this._disc(k, c)) * it;
        }
      }
      prevArr = cur;
    }
    if (!this.opts.mixer) { out.set(this.dense[N]); return out; }

    const e = this.eff, W = this.frozen ? this.avgW : this.mw, V = this.frozen ? this.avgV : this.v;
    e.fill(0);
    for (let s = 0; s < this.S; s++) {
      const w = W[s], off = this.sel[s] * K, vs = V[this.vsel + s];
      for (let k = 0; k < K; k++) e[k] += vs * w[off + k];
    }

    let bCoef = 0;
    out.fill(0);
    for (let j = 0; j < this.match.length; j++) {
      const m = this.match[j], ew = e[this.iMatch + j];
      if (m.len > 0) {
        const q = this._matchQ(m);
        out[this.hist[m.ptr]] += ew * q;
        bCoef += ew * (1 - q);
      } else bCoef += ew;
    }

    const cd = this.opts.chainD, ct = this.opts.chainTheta, tmp = this.tmp;
    for (let j = 0; j < this.chains.length; j++) {
      const c = this.chains[j], ew = e[this.iChain + j];
      let mult = 1, any = false;
      for (let l = 0; l < c.tabs.length; l++) {
        const s = c.slot[l];
        if (s < 0) continue;
        const t = c.tabs[l];
        if (t.total[s] === 0) continue;
        if (!any) { tmp.fill(0); any = true; }
        const u = t.n1[s] + t.n2[s] + t.n3[s];
        const inv = 1 / (t.total[s] + ct);
        const g = (ct + cd * u) * inv;
        mult *= g;
        for (let i = 0; i < A; i++) tmp[i] *= g;
        for (let ent = t.head[s]; ent >= 0; ent = t.eNext[ent]) {
          const cnt = t.eCnt[ent];
          if (cnt > cd) tmp[t.eSym[ent]] += (cnt - cd) * inv;
        }
      }
      bCoef += ew * mult;
      if (any) for (let i = 0; i < A; i++) out[i] += ew * tmp[i];
    }

    if (this.useSkip) {
      const D = Math.min(this.opts.skipDistances, this.pos), ew = e[this.iSkip], sb = this.opts.skipBeta;
      let T = 0;
      for (let d = 1; d <= D; d++) T += this.skipTot[(d - 1) * A + this.back(d)];
      const inv = 1 / (T + sb);
      bCoef += ew * sb * inv;
      for (let d = 1; d <= D; d++) {
        const r = (d - 1) * A + this.back(d);
        if (this.skipTot[r] === 0) continue;
        const row = r * A, f = ew * inv;
        for (let i = 0; i < A; i++) out[i] += f * this.skipCnt[row + i];
      }
    }

    for (let k = 0; k <= N; k++) {
      const c = e[k] + (k === N ? bCoef : 0);
      if (c === 0) continue;
      const d = this.dense[k];
      for (let i = 0; i < A; i++) out[i] += c * d[i];
    }
    let sum = 0;
    for (let i = 0; i < A; i++) sum += out[i];
    const inv = 1 / sum;
    for (let i = 0; i < A; i++) out[i] *= inv;
    return out;
  }

  /** Everything needed to rebuild this model: { meta, arrays } for serialize.pack. */
  exportState() {
    const arrays = {};
    const putTable = (prefix, t) => {
      const j = t.toJSON();
      for (const k of ['keys', 'head', 'total', 'n1', 'n2', 'n3', 'eSym', 'eCnt', 'eNext', 'coc']) arrays[`${prefix}.${k}`] = j[k];
      return { slotBits: j.slotBits, used: j.used, entries: j.entries };
    };
    const tables = { kn: this.kn.map((t, k) => putTable(`kn${k}`, t)), chains: [] };
    this.chains.forEach((c, j) => { tables.chains.push(c.tabs.map((t, l) => putTable(`ch${j}.${l}`, t))); });
    arrays.hist = this.hist.subarray(0, this.histLen);
    this.match.forEach((m, j) => { arrays[`m${j}.hits`] = m.hits; arrays[`m${j}.tries`] = m.tries; });
    if (this.useSkip) { arrays.skipCnt = this.skipCnt; arrays.skipTot = this.skipTot; }
    this.mw.forEach((w, s) => { arrays[`mw${s}`] = w; arrays[`aw${s}`] = this.avgW[s]; arrays[`vis${s}`] = this.visits[s]; });
    arrays.v = this.v; arrays.avgV = this.avgV; arrays.vVisits = this.vVisits;
    arrays.D1 = this.D1; arrays.D2 = this.D2; arrays.D3 = this.D3;
    const meta = {
      A: this.A, opts: this.opts, tables, histLen: this.histLen, steps: this.steps, seen: this.seen,
      discountClock: this.discountClock, matchBits: this.match.map((m) => m.bits),
    };
    return { meta, arrays };
  }

  /** Rebuild a model from exportState() output (and the tokenizer's meta). */
  static importState({ meta, arrays }, tokMeta) {
    const m = new Model(meta.A, tokMeta, meta.opts);
    const getTable = (prefix, info) => ContextTable.fromJSON({
      ...info,
      keys: arrays[`${prefix}.keys`], head: arrays[`${prefix}.head`], total: arrays[`${prefix}.total`],
      n1: arrays[`${prefix}.n1`], n2: arrays[`${prefix}.n2`], n3: arrays[`${prefix}.n3`],
      eSym: arrays[`${prefix}.eSym`], eCnt: arrays[`${prefix}.eCnt`], eNext: arrays[`${prefix}.eNext`], coc: arrays[`${prefix}.coc`],
    });
    m.kn = meta.tables.kn.map((info, k) => getTable(`kn${k}`, info));
    meta.tables.chains.forEach((levels, j) => { m.chains[j].tabs = levels.map((info, l) => getTable(`ch${j}.${l}`, info)); });
    const h = arrays.hist;
    m.hist = new Uint16Array(Math.max(1 << 16, h.length * 2));
    m.hist.set(h);
    m.histLen = meta.histLen;
    m.match.forEach((mm, j) => {
      mm.hits = arrays[`m${j}.hits`]; mm.tries = arrays[`m${j}.tries`];
      mm.bits = meta.matchBits[j] - 1;
      m._growMatchTable(mm);
    });
    if (m.useSkip) { m.skipCnt = arrays.skipCnt; m.skipTot = arrays.skipTot; }
    m.mw = m.mw.map((_, s) => arrays[`mw${s}`]);
    m.avgW = m.avgW.map((_, s) => arrays[`aw${s}`]);
    m.visits = m.visits.map((_, s) => arrays[`vis${s}`]);
    m.v = arrays.v; m.avgV = arrays.avgV; m.vVisits = arrays.vVisits;
    m.D1 = arrays.D1; m.D2 = arrays.D2; m.D3 = arrays.D3;
    m.steps = meta.steps; m.seen = meta.seen; m.discountClock = meta.discountClock;
    return m;
  }

  /** Approximate memory used by learned statistics, in bytes. */
  bytes() {
    let b = this.hist.byteLength;
    for (const t of this.kn) b += t.bytes();
    for (const c of this.chains) for (const t of c.tabs) b += t.bytes();
    for (const m of this.match) b += m.tab.byteLength;
    if (this.useSkip) b += this.skipCnt.byteLength + this.skipTot.byteLength;
    return b;
  }
}

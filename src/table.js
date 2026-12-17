/**
 * ContextTable — a compact count store for (context, symbol) pairs.
 *
 * Contexts are identified by a 32-bit hash. Each context slot keeps:
 *   total  – sum of symbol counts in that context
 *   n1,n2,n3 – how many distinct symbols have count 1, 2, and >= 3
 *              (needed for modified Kneser–Ney discounting)
 *   head   – first entry of a singly linked list of (symbol, count)
 *
 * Everything lives in typed arrays, so a table with millions of entries
 * costs tens of megabytes, not gigabytes of JS objects, and can be
 * snapshotted to a binary file byte for byte.
 */

const EMPTY = 0;

export class ContextTable {
  constructor(slotBits = 12, entryCap = 1 << 12) {
    this._initSlots(slotBits);
    this.entryCap = entryCap;
    this.eSym = new Uint16Array(entryCap);
    this.eCnt = new Uint32Array(entryCap);
    this.eNext = new Int32Array(entryCap);
    this.entries = 0;
    // global count-of-counts over all (context, symbol) pairs: index k = #pairs with count k (k = 1..4)
    this.coc = new Float64Array(5);
  }

  _initSlots(bits) {
    this.slotBits = bits;
    const cap = 1 << bits;
    this.mask = cap - 1;
    this.keys = new Uint32Array(cap);
    this.head = new Int32Array(cap).fill(-1);
    this.total = new Uint32Array(cap);
    this.n1 = new Uint16Array(cap);
    this.n2 = new Uint16Array(cap);
    this.n3 = new Uint16Array(cap);
    this.used = 0;
  }

  static key(h) {
    // 0 marks an empty slot, so remap it.
    h >>>= 0;
    return h === EMPTY ? 1 : h;
  }

  /** Slot index for context hash h, or -1 if the context was never seen. */
  find(h) {
    const k = ContextTable.key(h);
    const mask = this.mask;
    let i = (Math.imul(k, 0x9e3779b1) >>> (32 - this.slotBits)) & mask;
    const keys = this.keys;
    for (;;) {
      const s = keys[i];
      if (s === k) return i;
      if (s === EMPTY) return -1;
      i = (i + 1) & mask;
    }
  }

  /** Slot index for context hash h, inserting it if needed. */
  slot(h) {
    if ((this.used + 1) * 4 > (this.mask + 1) * 3) this._growSlots();
    const k = ContextTable.key(h);
    const mask = this.mask;
    let i = (Math.imul(k, 0x9e3779b1) >>> (32 - this.slotBits)) & mask;
    const keys = this.keys;
    for (;;) {
      const s = keys[i];
      if (s === k) return i;
      if (s === EMPTY) {
        keys[i] = k;
        this.used++;
        return i;
      }
      i = (i + 1) & mask;
    }
  }

  _growSlots() {
    const old = this;
    const oKeys = old.keys, oHead = old.head, oTot = old.total, o1 = old.n1, o2 = old.n2, o3 = old.n3;
    this._initSlots(this.slotBits + 1);
    for (let j = 0; j < oKeys.length; j++) {
      const k = oKeys[j];
      if (k === EMPTY) continue;
      let i = (Math.imul(k, 0x9e3779b1) >>> (32 - this.slotBits)) & this.mask;
      while (this.keys[i] !== EMPTY) i = (i + 1) & this.mask;
      this.keys[i] = k;
      this.head[i] = oHead[j];
      this.total[i] = oTot[j];
      this.n1[i] = o1[j];
      this.n2[i] = o2[j];
      this.n3[i] = o3[j];
      this.used++;
    }
  }

  _growEntries() {
    const cap = this.entryCap * 2;
    const s = new Uint16Array(cap); s.set(this.eSym); this.eSym = s;
    const c = new Uint32Array(cap); c.set(this.eCnt); this.eCnt = c;
    const n = new Int32Array(cap); n.set(this.eNext); this.eNext = n;
    this.entryCap = cap;
  }

  /** Count of symbol x in slot i (i may be -1). */
  count(i, x) {
    if (i < 0) return 0;
    const sym = this.eSym, nxt = this.eNext;
    for (let e = this.head[i]; e >= 0; e = nxt[e]) if (sym[e] === x) return this.eCnt[e];
    return 0;
  }

  /**
   * Increment symbol x in context slot i by one.
   * Returns the count x had *before* the increment (0 = new pair).
   */
  inc(i, x) {
    const sym = this.eSym, nxt = this.eNext;
    let prev = -1;
    for (let e = this.head[i]; e >= 0; prev = e, e = nxt[e]) {
      if (sym[e] === x) {
        const c = this.eCnt[e];
        this.eCnt[e] = c + 1;
        this.total[i]++;
        if (c === 0) this.n1[i]++;
        else if (c === 1) { this.n1[i]--; this.n2[i]++; }
        else if (c === 2) { this.n2[i]--; this.n3[i]++; }
        if (c >= 1 && c <= 4) this.coc[c]--;
        if (c + 1 <= 4) this.coc[c + 1]++;
        // move-to-front keeps frequent symbols cheap to find
        if (prev >= 0) {
          nxt[prev] = nxt[e];
          nxt[e] = this.head[i];
          this.head[i] = e;
        }
        return c;
      }
    }
    if (this.entries >= this.entryCap) this._growEntries();
    const e = this.entries++;
    this.eSym[e] = x;
    this.eCnt[e] = 1;
    this.eNext[e] = this.head[i];
    this.head[i] = e;
    this.total[i]++;
    this.n1[i]++;
    this.coc[1]++;
    return 0;
  }

  /**
   * Decrement symbol x in slot i (the exact inverse of inc). Entries that reach
   * zero stay linked with count 0 so a later inc reuses them.
   * Returns the count after the decrement, or -1 if x was not present.
   */
  dec(i, x) {
    const sym = this.eSym, nxt = this.eNext;
    for (let e = this.head[i]; e >= 0; e = nxt[e]) {
      if (sym[e] === x) {
        const c = this.eCnt[e];
        if (c === 0) return -1;
        this.eCnt[e] = c - 1;
        this.total[i]--;
        if (c === 1) this.n1[i]--;
        else if (c === 2) { this.n2[i]--; this.n1[i]++; }
        else if (c === 3) { this.n3[i]--; this.n2[i]++; }
        if (c <= 4) this.coc[c]--;
        if (c - 1 >= 1 && c - 1 <= 4) this.coc[c - 1]++;
        return c - 1;
      }
    }
    return -1;
  }

  /** Halve all counts of one context (keeps statistics adaptive). */
  halve(i) {
    let t = 0, a = 0, b = 0, c3 = 0;
    const nxt = this.eNext;
    for (let e = this.head[i]; e >= 0; e = nxt[e]) {
      const old = this.eCnt[e];
      const c = (old + 1) >>> 1;
      if (old >= 1 && old <= 4) this.coc[old]--;
      if (c >= 1 && c <= 4) this.coc[c]++;
      this.eCnt[e] = c;
      t += c;
      if (c === 1) a++; else if (c === 2) b++; else if (c > 2) c3++;
    }
    this.total[i] = t; this.n1[i] = a; this.n2[i] = b; this.n3[i] = c3;
  }

  /** Iterate (symbol, count) pairs of a slot. */
  forEach(i, fn) {
    if (i < 0) return;
    const nxt = this.eNext;
    for (let e = this.head[i]; e >= 0; e = nxt[e]) fn(this.eSym[e], this.eCnt[e]);
  }

  /** Approximate memory footprint in bytes. */
  bytes() {
    return this.keys.length * 18 + this.entryCap * 10;
  }

  /** Plain object of typed arrays, for snapshots. */
  toJSON() {
    return {
      slotBits: this.slotBits, used: this.used, entries: this.entries,
      keys: this.keys, head: this.head, total: this.total, n1: this.n1, n2: this.n2, n3: this.n3,
      eSym: this.eSym.subarray(0, this.entries), eCnt: this.eCnt.subarray(0, this.entries),
      eNext: this.eNext.subarray(0, this.entries), coc: this.coc,
    };
  }

  static fromJSON(o) {
    const t = new ContextTable(2, Math.max(16, o.entries + (o.entries >> 2)));
    t.slotBits = o.slotBits; t.mask = (1 << o.slotBits) - 1;
    t.keys = o.keys; t.head = o.head; t.total = o.total; t.n1 = o.n1; t.n2 = o.n2; t.n3 = o.n3;
    t.used = o.used;
    t.eSym.set(o.eSym); t.eCnt.set(o.eCnt); t.eNext.set(o.eNext);
    t.entries = o.entries; t.coc = Float64Array.from(o.coc);
    return t;
  }
}

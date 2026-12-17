/** Seeded pseudo-random numbers (xoshiro128**), identical on every engine. */
export class Rng {
  constructor(seed = 0x9e3779b9) {
    let s = seed >>> 0 || 1;
    const next = () => { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) ^ 0x297a2d39; s ^= s >>> 12; return s >>> 0; };
    this.a = next(); this.b = next(); this.c = next(); this.d = next();
    if ((this.a | this.b | this.c | this.d) === 0) this.a = 1;
  }

  /** Uniform 32-bit unsigned integer. */
  u32() {
    const r = Math.imul(Math.imul(this.b, 5) << 7 | Math.imul(this.b, 5) >>> 25, 9) >>> 0;
    const t = this.b << 9;
    this.c ^= this.a; this.d ^= this.b; this.b ^= this.c; this.a ^= this.d;
    this.c ^= t; this.d = this.d << 11 | this.d >>> 21;
    return r;
  }

  /** Uniform float in [0, 1). */
  next() {
    return this.u32() / 4294967296;
  }
}

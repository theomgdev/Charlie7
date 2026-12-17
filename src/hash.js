/** Small, fast 32-bit hashing helpers (integer-only, identical on every JS engine). */

export function mix(h, v) {
  h = Math.imul((h ^ (v + 0x6d2b79f5)) | 0, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca77);
  h ^= h >>> 13;
  return h >>> 0;
}

export function mix2(a, b, c) {
  return mix(mix(a, b), c);
}

/** Ready-made option sets. "default" is the benchmarked configuration. */
export const PRESETS = Object.freeze({
  default: {},
  small: { order: 6, matchMinLens: [6, 16], chains: ['word'], selectors: ['order', 'match', 'word'], skip: false },
  large: { order: 10, matchMinLens: [5, 8, 12, 16, 24, 32] },
  kn: { mixer: false, matchMinLens: [], chains: [], skip: false, selectors: ['order'] },
});

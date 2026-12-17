/**
 * Tokenizers turn text into small integer symbols and back.
 *
 *  - CharTokenizer: one symbol per Unicode code point, vocabulary built from
 *    the training text (sorted, so it matches the usual char-level LM setup).
 *    Unknown characters map to a reserved symbol.
 *  - ByteTokenizer: one symbol per UTF-8 byte (vocabulary 256). Universal,
 *    and the unit used by compression benchmarks (bits per byte).
 */

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

function classOfChar(ch) {
  if (ch === '\n' || ch === '\r') return 2;
  if (ch === ' ' || ch === '\t') return 1;
  if (/[\p{L}\p{N}_'’]/u.test(ch)) return 0;
  return 3;
}

export class CharTokenizer {
  /** @param {string[]} chars vocabulary, index = symbol id. */
  constructor(chars) {
    this.type = 'char';
    this.chars = chars;
    this.unk = chars.indexOf('\uFFFD');
    if (this.unk < 0) { this.chars = [...chars, '\uFFFD']; this.unk = this.chars.length - 1; }
    this.index = new Map(this.chars.map((c, i) => [c, i]));
    this.size = this.chars.length;
    this.classes = Uint8Array.from(this.chars, classOfChar);
    this.fold = Uint32Array.from(this.chars, (c, i) => {
      const l = c.toLocaleLowerCase('tr') === c ? c.toLowerCase() : c.toLowerCase();
      const j = this.index.get(l);
      return j === undefined ? i : j;
    });
  }

  static fromText(text, extra = '') {
    const set = new Set();
    for (const ch of text) set.add(ch);
    for (const ch of extra) set.add(ch);
    return new CharTokenizer([...set].sort());
  }

  encode(text) {
    const out = [];
    for (const ch of text) {
      const id = this.index.get(ch);
      out.push(id === undefined ? this.unk : id);
    }
    return Uint16Array.from(out);
  }

  decode(ids) {
    let s = '';
    for (const id of ids) s += this.chars[id] ?? '\uFFFD';
    return s;
  }

  token(id) { return this.chars[id] ?? '\uFFFD'; }

  toJSON() { return { type: 'char', chars: this.chars }; }
}

export class ByteTokenizer {
  constructor() {
    this.type = 'byte';
    this.size = 256;
    this.classes = new Uint8Array(256);
    for (let b = 0; b < 256; b++) {
      this.classes[b] = b >= 0x80 ? 0 : classOfChar(String.fromCharCode(b));
    }
    this.fold = Uint32Array.from({ length: 256 }, (_, b) => (b >= 65 && b <= 90 ? b + 32 : b));
  }

  encode(text) {
    return typeof text === 'string' ? Uint16Array.from(enc.encode(text)) : Uint16Array.from(text);
  }

  decode(ids) { return dec.decode(Uint8Array.from(ids)); }

  token(id) { return id < 128 ? String.fromCharCode(id) : `\\x${id.toString(16).padStart(2, '0')}`; }

  toJSON() { return { type: 'byte' }; }
}

export function tokenizerFromJSON(o) {
  if (o.type === 'byte') return new ByteTokenizer();
  return new CharTokenizer(o.chars);
}

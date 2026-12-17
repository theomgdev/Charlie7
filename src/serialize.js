/**
 * Tiny binary container: a JSON header plus named typed arrays.
 * Layout: "C7M1" | u32 headerLength | header JSON (utf-8) | padding to 8 | array bytes...
 */
const TYPES = { Uint8Array, Uint16Array, Uint32Array, Int32Array, Float64Array, Float32Array };
const MAGIC = [0x43, 0x37, 0x4d, 0x31];

export function pack(meta, arrays) {
  const entries = [];
  let offset = 0;
  for (const [name, arr] of Object.entries(arrays)) {
    const type = arr.constructor.name;
    if (!TYPES[type]) throw new TypeError(`cannot pack ${type}`);
    entries.push({ name, type, length: arr.length, offset });
    offset += Math.ceil(arr.byteLength / 8) * 8;
  }
  const header = new TextEncoder().encode(JSON.stringify({ meta, arrays: entries }));
  const start = Math.ceil((8 + header.length) / 8) * 8;
  const out = new Uint8Array(start + offset);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  for (const e of entries) {
    const arr = arrays[e.name];
    out.set(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), start + e.offset);
  }
  return out;
}

export function unpack(bytes) {
  // normalize (Node Buffers are Uint8Array subclasses whose slice() is a view)
  bytes = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) throw new Error('not a Charlie7 model file');
  const hl = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hl)));
  const start = Math.ceil((8 + hl) / 8) * 8;
  const arrays = {};
  for (const e of header.arrays) {
    const T = TYPES[e.type];
    const byteLen = e.length * T.BYTES_PER_ELEMENT;
    const copy = bytes.slice(start + e.offset, start + e.offset + byteLen);
    arrays[e.name] = new T(copy.buffer, 0, e.length);
  }
  return { meta: header.meta, arrays };
}

"""Sizes from widely used compressors, for bench/run.js.

Usage: python3 bench/external.py FILE   -> prints JSON {name: bytes}
Optional packages (pip install zstandard brotli pyppmd) add more rows;
missing ones are skipped.
"""
import bz2, gzip, json, lzma, sys

data = open(sys.argv[1], 'rb').read()
out = {
    'gzip -9': len(gzip.compress(data, 9)),
    'bzip2 -9': len(bz2.compress(data, 9)),
    'xz -9e': len(lzma.compress(data, preset=9 | lzma.PRESET_EXTREME)),
}
try:
    import zstandard
    out['zstd -19'] = len(zstandard.ZstdCompressor(level=19).compress(data))
except ImportError:
    pass
try:
    import brotli
    out['brotli -q 11'] = len(brotli.compress(data, quality=11, lgwin=24))
except ImportError:
    pass
try:
    import pyppmd
    out['PPMd (order 6, 256 MB)'] = len(pyppmd.compress(data, max_order=6, mem_size=256 << 20))
except ImportError:
    pass
print(json.dumps(out))

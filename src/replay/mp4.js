/**
 * A minimal MP4 writer.
 */

// so motion blur is real rather than guessed. H.264 comes from the browser's own encoder; the MP4 container is written here.
const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

const u16 = n => [(n >> 8) & 255, n & 255];

const str = s => [...s].map(c => c.charCodeAt(0));

const cat = a => {
  let n = 0;
  for (const x of a) n += x.length;
  const o = new Uint8Array(n);
  n = 0;
  for (const x of a) {
    o.set(x, n);
    n += x.length;
  }

  return o;
};

const atom = (t, ...p) => {
  const b = cat(p);
  return cat([u32(b.length + 8), str(t), b]);
};

const fullAtom = (t, v, f, ...p) => atom(t, [v, (f >> 16) & 255, (f >> 8) & 255, f & 255], ...p);

const ZERO4 = n => new Uint8Array(n);

const IDENTITY_MATRIX = [...u32(65536), ...ZERO4(12), ...u32(65536), ...ZERO4(12), ...u32(0x40000000)];

export function muxMp4(ch, avcC, w, h, fps) {
  const ts = 90000;
  const d = ts / fps;
  const dur = ch.length * d;
  const data = cat(ch.map(c => c.d));
  const ftyp = atom('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));

  const table = off => {
    let o = off;
    return ch.map(c => {
      const q = o;
      o += c.d.length;
      return q;
    });
  };

  const moov = off =>
    atom(
      'moov',
      fullAtom(
        'mvhd',
        0,
        0,
        ZERO4(8),
        u32(ts),
        u32(dur),
        u32(65536),
        u16(256),
        ZERO4(10),
        IDENTITY_MATRIX,
        ZERO4(24),
        u32(2),
      ),
      atom(
        'trak',
        fullAtom(
          'tkhd',
          0,
          3,
          ZERO4(8),
          u32(1),
          ZERO4(4),
          u32(dur),
          ZERO4(16),
          IDENTITY_MATRIX,
          u32(w << 16),
          u32(h << 16),
        ),
        atom(
          'mdia',
          fullAtom('mdhd', 0, 0, ZERO4(8), u32(ts), u32(dur), u16(0x55c4), ZERO4(2)),
          fullAtom('hdlr', 0, 0, ZERO4(4), str('vide'), ZERO4(12), str('CarBlitz\0')),
          atom(
            'minf',
            fullAtom('vmhd', 0, 1, ZERO4(8)),
            atom('dinf', fullAtom('dref', 0, 0, u32(1), fullAtom('url ', 0, 1))),
            atom(
              'stbl',
              fullAtom(
                'stsd',
                0,
                0,
                u32(1),
                atom(
                  'avc1',
                  ZERO4(6),
                  u16(1),
                  ZERO4(16),
                  u16(w),
                  u16(h),
                  u32(0x480000),
                  u32(0x480000),
                  ZERO4(4),
                  u16(1),
                  ZERO4(32),
                  u16(24),
                  [255, 255],
                  atom('avcC', avcC),
                  atom('colr', str('nclx'), u16(1), u16(1), u16(1), [0]),
                ),
              ),
              fullAtom('stts', 0, 0, u32(1), u32(ch.length), u32(d)),
              fullAtom(
                'stss',
                0,
                0,
                u32(ch.filter(c => c.k).length),
                ...ch.flatMap((c, i) => (c.k ? [u32(i + 1)] : [])),
              ),
              fullAtom('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)),
              fullAtom('stsz', 0, 0, u32(0), u32(ch.length), ...ch.map(c => u32(c.d.length))),
              fullAtom('stco', 0, 0, u32(ch.length), ...table(off).map(u32)),
            ),
          ),
        ),
      ),
    );

  const n = moov(0).length;
  return new Blob(
    [
      ftyp,
      moov(ftyp.length + n + 8),
      u32(data.length + 8) && new Uint8Array([...u32(data.length + 8), ...str('mdat')]),
      data,
    ],
    { type: 'video/mp4' },
  );
}

// Minimal ZIP writer shared by the browser and the tests. Files are stored, not compressed
// (JPEG/WebP don't shrink anyway).
// shortcut: no ZIP64, so total size must stay under 4 GB; fine for slide posts.
(function (root) {
  const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });

  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // files: [{ name, data: Uint8Array }] -> Uint8Array
  function zip(files) {
    const enc = new TextEncoder();
    const entries = files.map((f) => ({ name: enc.encode(f.name), data: f.data, crc: crc32(f.data) }));
    const size = entries.reduce((s, e) => s + 30 + 46 + 2 * e.name.length + e.data.length, 22);
    const out = new Uint8Array(size);
    const v = new DataView(out.buffer);
    let p = 0;
    const u16 = (x) => { v.setUint16(p, x, true); p += 2; };
    const u32 = (x) => { v.setUint32(p, x, true); p += 4; };
    const header = (sig, e, central) => {
      u32(sig);
      if (central) u16(20);      // version made by
      u16(20);                   // version needed
      u16(0x0800);               // UTF-8 names
      u16(0); u32(0);            // stored, no date
      u32(e.crc); u32(e.data.length); u32(e.data.length);
      u16(e.name.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(e.offset); }
      out.set(e.name, p); p += e.name.length;
    };
    for (const e of entries) {
      e.offset = p;
      header(0x04034b50, e, false);
      out.set(e.data, p); p += e.data.length;
    }
    const cenStart = p;
    for (const e of entries) header(0x02014b50, e, true);
    const cenSize = p - cenStart;
    u32(0x06054b50); u16(0); u16(0); u16(entries.length); u16(entries.length);
    u32(cenSize); u32(cenStart); u16(0);
    return out;
  }

  if (typeof module !== 'undefined') module.exports = { zip, crc32 };
  else Object.assign(root, { zip, crc32 });
})(this);

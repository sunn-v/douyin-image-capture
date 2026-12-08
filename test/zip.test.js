const test = require('node:test');
const assert = require('node:assert');
const { zip, crc32 } = require('../public/zip');

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('zip lists every file with its data at the right offset', () => {
  const files = [{ name: 'a.jpeg', data: Buffer.from('hello') }, { name: 'ảnh_2.webp', data: Buffer.alloc(1000, 7) }];
  const z = Buffer.from(zip(files));
  const end = z.length - 22;
  assert.equal(z.readUInt32LE(end), 0x06054b50);
  assert.equal(z.readUInt16LE(end + 10), 2);
  let p = z.readUInt32LE(end + 16);
  for (const f of files) {
    assert.equal(z.readUInt32LE(p), 0x02014b50);
    const nlen = z.readUInt16LE(p + 28);
    assert.equal(z.toString('utf8', p + 46, p + 46 + nlen), f.name);
    const off = z.readUInt32LE(p + 42);
    const data = z.subarray(off + 30 + z.readUInt16LE(off + 26), off + 30 + z.readUInt16LE(off + 26) + z.readUInt32LE(off + 18));
    assert.ok(data.equals(f.data));
    assert.equal(z.readUInt32LE(off + 14), crc32(f.data));
    p += 46 + nlen;
  }
});

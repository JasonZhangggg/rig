// The PDF inside a zip: MSI keeps its older boards' manuals as a zip holding the PDF (E7B48v1.0.zip). Rig takes the
// biggest PDF in it, stored or deflated, and nothing else. No zip64, no encryption: a manual's zip needs neither.

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export const isZip = (head: Uint8Array) => head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;

interface Entry { name: string; method: number; packed: number; size: number; at: number }

function entries(zip: Uint8Array): Entry[] | null {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end record is in the last 22 bytes plus a comment of at most 65535.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) if (v.getUint32(i, true) === EOCD) { end = i; break; }
  if (end < 0) return null;
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out: Entry[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > zip.length || v.getUint32(at, true) !== CENTRAL) return null;
    const flags = v.getUint16(at + 8, true);
    const method = v.getUint16(at + 10, true);
    const packed = v.getUint32(at + 20, true);
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true), extraLen = v.getUint16(at + 30, true), commentLen = v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (flags & 1 || packed === 0xffffffff || size === 0xffffffff || local === 0xffffffff) continue;
    if (local + 30 > zip.length || v.getUint32(local, true) !== LOCAL) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (start + packed > zip.length) continue;
    out.push({ name, method, packed, size, at: start });
  }
  return out;
}

async function inflate(data: Uint8Array, max: number): Promise<Uint8Array | null> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let have = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      have += value.length;
      if (have > max) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } catch { return null; }
  const out = new Uint8Array(have);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** The biggest PDF in a zip, at most `max` bytes and starting with %PDF, or null. */
export async function pdfInZip(zip: Uint8Array, max: number): Promise<Uint8Array | null> {
  const pdfs = (entries(zip) ?? [])
    .filter((e) => /\.pdf$/i.test(e.name) && !/(^|\/)__MACOSX\//.test(e.name) && (e.method === 0 || e.method === 8) && e.size <= max)
    .sort((a, b) => b.size - a.size);
  for (const e of pdfs) {
    const data = zip.subarray(e.at, e.at + e.packed);
    const pdf = e.method === 0 ? data : await inflate(data, max);
    if (pdf && pdf[0] === 0x25 && pdf[1] === 0x50 && pdf[2] === 0x44 && pdf[3] === 0x46) return pdf;
  }
  return null;
}

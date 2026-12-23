/* A zip with its files stored (not compressed), as the update tests need: enough for readZip to take apart. */
export function zip(files: Record<string, Uint8Array>) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const parts: number[] = [], central: number[] = []; let count = 0;
  const u16 = (a: number[], x: number) => a.push(x & 255, x >> 8 & 255), u32 = (a: number[], x: number) => { u16(a, x & 0xffff); u16(a, x >>> 16); };
  for (const [name, data] of Object.entries(files)) {
    const nb = [...new TextEncoder().encode(name)], off = parts.length, c = crc(data);
    u32(parts, 0x04034b50); u16(parts, 20); u16(parts, 0); u16(parts, 0); u32(parts, 0); u32(parts, c); u32(parts, data.length); u32(parts, data.length); u16(parts, nb.length); u16(parts, 0); parts.push(...nb, ...data);
    u32(central, 0x02014b50); u16(central, 20); u16(central, 20); u16(central, 0); u16(central, 0); u32(central, 0); u32(central, c); u32(central, data.length); u32(central, data.length); u16(central, nb.length); u16(central, 0); u16(central, 0); u16(central, 0); u16(central, 0); u32(central, 0); u32(central, off); central.push(...nb);
    count++;
  }
  const end: number[] = []; u32(end, 0x06054b50); u16(end, 0); u16(end, 0); u16(end, count); u16(end, count); u32(end, central.length); u32(end, parts.length); u16(end, 0);
  return new Uint8Array([...parts, ...central, ...end]);
}

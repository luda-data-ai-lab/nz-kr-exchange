export function silentWave(seconds: number) {
  const bytes = seconds * 32_000;
  const buffer = Buffer.alloc(44 + bytes);
  Buffer.from("524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000", "hex").copy(buffer);
  buffer.writeUInt32LE(bytes + 36, 4);
  buffer.writeUInt32LE(bytes, 40);
  return buffer;
}

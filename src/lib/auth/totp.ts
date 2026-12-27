import { createHmac, timingSafeEqual } from "node:crypto";

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", Buffer.from(secret, "hex")).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 15;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export function verifyTotp(secret: string, code: string, now: number, lastStep: number | null) {
  if (!/^[0-9]{6}$/.test(code) || !/^[a-f0-9]{40,128}$/i.test(secret) || secret.length % 2) return null;
  const step = Math.floor(now / 30_000);
  for (const candidate of [step, step - 1, step + 1]) {
    if (candidate >= 0 && (lastStep === null || candidate > lastStep) &&
        timingSafeEqual(Buffer.from(code), Buffer.from(totpCode(secret, candidate)))) return candidate;
  }
  return null;
}

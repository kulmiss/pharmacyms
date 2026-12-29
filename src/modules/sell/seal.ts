"use client";
// The locks of the counter (see modules/sales/box.ts). They need https: that is a rule of the browser.
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
function base64(b: Uint8Array) {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
}
export const canSeal = () => !!globalThis.crypto?.subtle;

/** Locks data, so only the server can open it. lock = the public key of the server. */
export async function seal(data: unknown, lock: string) {
  const { subtle } = crypto;
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const server = await subtle.importKey("raw", bytes(lock), curve, false, []);
  const mine = await subtle.generateKey(curve, true, ["deriveBits"]);
  const secret = await subtle.deriveBits({ name: "ECDH", public: server }, mine.privateKey, 256);
  const base = await subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  const key = await subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: new TextEncoder().encode("pharmacyms-box") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const text = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  const pub = new Uint8Array(await subtle.exportKey("raw", mine.publicKey));
  const out = new Uint8Array(pub.length + iv.length + text.byteLength);
  out.set(pub);
  out.set(iv, pub.length);
  out.set(new Uint8Array(text), pub.length + iv.length);
  return base64(out);
}

/** Is this the PIN? check comes from the server: "rounds.salt.result". */
export async function pinFits(pin: string, check: string) {
  const [rounds, salt, result] = check.split(".");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: bytes(salt), iterations: Number(rounds) },
    key,
    256,
  );
  return base64(new Uint8Array(bits)) === result;
}

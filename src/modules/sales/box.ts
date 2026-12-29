// Things that a computer at the counter locks, and that only the server can open: the PIN of a manager, and the file
// with waiting sales. The computer has only the lock (public key), never the key to open it.
import { createCipheriv, createDecipheriv, createECDH, createHash, hkdfSync, pbkdf2, randomBytes } from "crypto";
import { promisify } from "util";
import { signKey } from "./registers";

const CURVE = "prime256v1";
const PUB = 65; // bytes of a public key
function serverKey() {
  const e = createECDH(CURVE);
  e.setPrivateKey(createHash("sha256").update(`${signKey()}|counter-box`).digest());
  return e;
}
export const lockKey = () => serverKey().getPublicKey("base64");

const aesKey = (secret: Buffer) => Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), "pharmacyms-box", 32));

/** null = it was not locked for this server, or somebody changed it. */
export function openBox<T>(text: string): T | null {
  try {
    const b = Buffer.from(text, "base64");
    const secret = serverKey().computeSecret(b.subarray(0, PUB));
    const d = createDecipheriv("aes-256-gcm", aesKey(secret), b.subarray(PUB, PUB + 12));
    d.setAuthTag(b.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(PUB + 12, -16)), d.final()]).toString("utf8")) as T;
  } catch {
    return null;
  }
}

/** The same as seal() on the computer. For tests. */
export function sealBox(data: unknown, lock = lockKey()) {
  const e = createECDH(CURVE);
  const pub = e.generateKeys();
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", aesKey(e.computeSecret(Buffer.from(lock, "base64"))), iv);
  const text = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
  return Buffer.concat([pub, iv, text, c.getAuthTag()]).toString("base64");
}

const ROUNDS = 600_000;
/** "rounds.salt.result": slow on purpose. The computer counts the same with the PIN that is typed. */
export async function makePinCheck(pin: string) {
  const salt = randomBytes(16);
  const key = await promisify(pbkdf2)(pin, salt, ROUNDS, 32, "sha256");
  return [ROUNDS, salt.toString("base64"), key.toString("base64")].join(".");
}
/** Changes with each new PIN, and says nothing about it (only a part of the salt). */
export const pinMark = (check: string | null) => check?.split(".")[1].slice(0, 10) ?? "";

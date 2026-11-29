// GitHub Actions secret uchun libsodium bilan mos "sealed box" shifrlash (crypto_box_seal).
import nacl from "./vendor/nacl-fast.cjs";
import blake from "./vendor/blake2b.cjs";
import { b64bytes, bytesB64 } from "./gh-core.mjs";

export function sealSecret(publicKeyB64, value) {
  const pk = b64bytes(publicKeyB64);
  if (pk.length !== 32) throw new Error("Repo public key uzunligi noto'g'ri");
  const eph = nacl.box.keyPair();
  const nonceInput = new Uint8Array(64);
  nonceInput.set(eph.publicKey, 0);
  nonceInput.set(pk, 32);
  const nonce = blake.blake2b(nonceInput, undefined, 24);
  const boxed = nacl.box(new TextEncoder().encode(String(value)), nonce, pk, eph.secretKey);
  const out = new Uint8Array(32 + boxed.length);
  out.set(eph.publicKey, 0);
  out.set(boxed, 32);
  return bytesB64(out);
}

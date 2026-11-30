import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  type KeyObject,
  randomBytes,
} from "node:crypto";

// The text of a direct message from a sender whose messenger is not linked
// (#587; link-on-code design 7) is kept for the operator only. The server holds only
// the operator's public key (LINK_TEXT_PUBLIC_KEY) and seals each text to it: a
// fresh X25519 key agreement per text, HKDF-SHA256 over the shared secret, and
// AES-256-GCM with the context bound as additional data, so a ciphertext copied
// to another row does not open. Only the matching private key, held by the
// operator outside the deployment, opens it; TOKEN_ENCRYPTION_KEY cannot.
//
// Keys are the raw 32 bytes in standard base64 (44 characters). The key ID is a
// short fingerprint of the public key. A sealed text is
// lt1.{key id}.{ephemeral public key}.{iv}.{ciphertext and tag}, each part in
// base64url.

const FORMAT = "lt1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const INFO = Buffer.from("find-me-a-time/link-text/v1");
// The fixed DER prefixes of an X25519 SubjectPublicKeyInfo and PKCS #8 key.
const SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
const BASE64_KEY = /^[A-Za-z0-9+/]{43}=$/;

export const LINK_TEXT_PUBLIC_KEY = "LINK_TEXT_PUBLIC_KEY";
export const LINK_TEXT_PRIVATE_KEY = "LINK_TEXT_PRIVATE_KEY";

export type LinkTextPublicKey = { readonly id: string; readonly key: KeyObject; readonly raw: Buffer };
export type LinkTextPrivateKey = { readonly id: string; readonly key: KeyObject };

export class LinkTextKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LinkTextKeyError";
  }
}

export class LinkTextOpenError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "LinkTextOpenError";
  }
}

function rawKey(encoded: string, name: string) {
  const text = encoded.trim();
  const raw = Buffer.from(text, "base64");

  if (!BASE64_KEY.test(text) || raw.length !== KEY_BYTES || raw.toString("base64") !== text) {
    throw new LinkTextKeyError(`${name} must be a base64-encoded 32-byte X25519 key.`);
  }

  return raw;
}

function keyId(rawPublic: Buffer) {
  return createHash("sha256").update("find-me-a-time/link-text-key/v1\u0000").update(rawPublic).digest("hex").slice(0, 16);
}

function publicFromRaw(raw: Buffer) {
  return createPublicKey({ format: "der", key: Buffer.concat([SPKI_PREFIX, raw]), type: "spki" });
}

function rawPublicOf(key: KeyObject) {
  return key.export({ format: "der", type: "spki" }).subarray(SPKI_PREFIX.length);
}

export function parseLinkTextPublicKey(encoded: string): LinkTextPublicKey {
  const raw = rawKey(encoded, LINK_TEXT_PUBLIC_KEY);
  const key = publicFromRaw(raw);
  // A low-order point (all zeros, say) parses but agrees on no secret: one trial
  // agreement rejects it here, so sealing never throws on a bad key.
  try {
    const shared = diffieHellman({ privateKey: generateKeyPairSync("x25519").privateKey, publicKey: key });
    if (shared.every((byte) => byte === 0)) throw new Error("all-zero agreement");
  } catch {
    throw new LinkTextKeyError(`${LINK_TEXT_PUBLIC_KEY} is not a usable X25519 public key.`);
  }
  return { id: keyId(raw), key, raw };
}

// The public key from the environment, or null when none is configured. A value
// that is set but malformed throws LinkTextKeyError.
export function linkTextPublicKeyFromEnvironment(env: Readonly<Record<string, string | undefined>>) {
  const value = env[LINK_TEXT_PUBLIC_KEY];
  return value === undefined || value.trim() === "" ? null : parseLinkTextPublicKey(value);
}

export function parseLinkTextPrivateKey(encoded: string): LinkTextPrivateKey {
  const raw = rawKey(encoded, LINK_TEXT_PRIVATE_KEY);
  const key = createPrivateKey({ format: "der", key: Buffer.concat([PKCS8_PREFIX, raw]), type: "pkcs8" });
  return { id: keyId(rawPublicOf(createPublicKey(key))), key };
}

// A new operator key pair, each as the base64 value its variable takes.
export function generateLinkTextKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("x25519");
  const rawPrivate = privateKey.export({ format: "der", type: "pkcs8" }).subarray(PKCS8_PREFIX.length);
  const rawPublic = rawPublicOf(publicKey);
  return { keyId: keyId(rawPublic), privateKey: rawPrivate.toString("base64"), publicKey: rawPublic.toString("base64") };
}

function contentKey(shared: Buffer, ephemeral: Buffer, recipient: Buffer) {
  if (shared.equals(Buffer.alloc(KEY_BYTES))) throw new LinkTextOpenError("The key agreement produced no secret.");
  return Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephemeral, recipient]), INFO, KEY_BYTES));
}

function additionalData(id: string, context: string) {
  return Buffer.from(`${FORMAT}\u0000${id}\u0000${context}`);
}

export function sealLinkText(recipient: LinkTextPublicKey, text: string, context: string) {
  const ephemeral = generateKeyPairSync("x25519");
  const ephemeralRaw = rawPublicOf(ephemeral.publicKey);
  const key = contentKey(diffieHellman({ privateKey: ephemeral.privateKey, publicKey: recipient.key }), ephemeralRaw, recipient.raw);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(additionalData(recipient.id, context));
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return [FORMAT, recipient.id, ephemeralRaw.toString("base64url"), iv.toString("base64url"), body.toString("base64url")].join(".");
}

export function openLinkText(recipient: LinkTextPrivateKey, sealed: string, context: string) {
  const [format, id, ephemeral, iv, body, ...rest] = sealed.split(".");

  if (format !== FORMAT || !id || !ephemeral || !iv || !body || rest.length > 0) {
    throw new LinkTextOpenError("The sealed text uses an unsupported format.");
  }

  if (id !== recipient.id) throw new LinkTextOpenError("The text was sealed to another key.");

  try {
    const ephemeralRaw = Buffer.from(ephemeral, "base64url");
    const sealedBody = Buffer.from(body, "base64url");
    if (sealedBody.length < TAG_BYTES) throw new LinkTextOpenError("The sealed text is too short.");
    const recipientRaw = rawPublicOf(createPublicKey(recipient.key));
    const shared = diffieHellman({ privateKey: recipient.key, publicKey: publicFromRaw(ephemeralRaw) });
    const decipher = createDecipheriv("aes-256-gcm", contentKey(shared, ephemeralRaw, recipientRaw), Buffer.from(iv, "base64url"), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(additionalData(id, context));
    decipher.setAuthTag(sealedBody.subarray(sealedBody.length - TAG_BYTES));
    return Buffer.concat([decipher.update(sealedBody.subarray(0, sealedBody.length - TAG_BYTES)), decipher.final()]).toString("utf8");
  } catch (error) {
    throw new LinkTextOpenError("The sealed text could not be opened.", { cause: error });
  }
}

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  generateLinkTextKeyPair,
  LinkTextKeyError,
  linkTextPublicKeyFromEnvironment,
  LinkTextOpenError,
  openLinkText,
  parseLinkTextPrivateKey,
  parseLinkTextPublicKey,
  sealLinkText,
} from "./link-text-seal";
import { parseTokenKey } from "./token-encryption";

const text = "Link my Find Me a Time account: FMAT-12";
const context = "unlinked_sender_text:5d0c3c5e-0000-4000-8000-000000000001";

function pair() {
  const generated = generateLinkTextKeyPair();
  return { ...generated, open: parseLinkTextPrivateKey(generated.privateKey), seal: parseLinkTextPublicKey(generated.publicKey) };
}

describe("link text sealing", () => {
  it("round-trips a text to the operator's key under the same context", () => {
    const keys = pair();
    const sealed = sealLinkText(keys.seal, text, context);

    expect(keys.seal.id).toBe(keys.keyId);
    expect(keys.open.id).toBe(keys.keyId);
    expect(sealed.startsWith(`lt1.${keys.keyId}.`)).toBe(true);
    expect(sealed).not.toContain("FMAT");
    expect(openLinkText(keys.open, sealed, context)).toBe(text);
  });

  it("seals the same text differently every time", () => {
    const keys = pair();
    expect(sealLinkText(keys.seal, text, context)).not.toBe(sealLinkText(keys.seal, text, context));
  });

  it("does not open with another private key, even under the sealed key ID", () => {
    const keys = pair();
    const sealed = sealLinkText(keys.seal, text, context);
    const other = pair();

    expect(() => openLinkText(other.open, sealed, context)).toThrow(LinkTextOpenError);
    expect(() => openLinkText(other.open, sealed.replace(keys.keyId, other.keyId), context)).toThrow(LinkTextOpenError);
  });

  it("does not open under another context or when altered", () => {
    const keys = pair();
    const sealed = sealLinkText(keys.seal, text, context);
    const parts = sealed.split(".");
    const body = Buffer.from(parts[4]!, "base64url");
    body[0] = body[0]! ^ 1;

    expect(() => openLinkText(keys.open, sealed, "unlinked_sender_text:another")).toThrow(LinkTextOpenError);
    expect(() => openLinkText(keys.open, [...parts.slice(0, 4), body.toString("base64url")].join("."), context)).toThrow(LinkTextOpenError);
    expect(() => openLinkText(keys.open, `lt2.${parts.slice(1).join(".")}`, context)).toThrow(/unsupported format/);
    expect(() => openLinkText(keys.open, `${sealed}.extra`, context)).toThrow(/unsupported format/);
  });

  it("rejects a low-order public key and a truncated tag (review of #587)", () => {
    expect(() => parseLinkTextPublicKey(Buffer.alloc(32).toString("base64"))).toThrow(LinkTextKeyError);
    const keys = pair();
    const parts = sealLinkText(keys.seal, text, context).split(".");
    const body = Buffer.from(parts[4]!, "base64url");
    const shortTag = body.subarray(0, body.length - 12).toString("base64url");
    expect(() => openLinkText(keys.open, [...parts.slice(0, 4), shortTag].join("."), context)).toThrow(LinkTextOpenError);
    expect(() => openLinkText(keys.open, [...parts.slice(0, 4), "AAAA"].join("."), context)).toThrow(LinkTextOpenError);
  });

  it("is not opened by the token key", () => {
    // The token key is a symmetric key of the same length; it is not an X25519
    // private key of this pair, so the ID does not match and nothing opens.
    const keys = pair();
    const sealed = sealLinkText(keys.seal, text, context);
    const tokenKey = parseTokenKey(randomBytes(32).toString("base64"));

    expect(() => openLinkText(parseLinkTextPrivateKey(tokenKey.key.toString("base64")), sealed, context)).toThrow(LinkTextOpenError);
  });

  it.each([
    ["empty", ""],
    ["too short", randomBytes(31).toString("base64")],
    ["too long", randomBytes(33).toString("base64")],
    ["base64url", "_".repeat(43) + "="],
    ["unpadded", randomBytes(32).toString("base64").slice(0, 43)],
    ["DER", Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), randomBytes(32)]).toString("base64")],
    ["a PEM line", "-----BEGIN PUBLIC KEY-----"],
  ])("rejects a malformed key (%s)", (_name, value) => {
    expect(() => parseLinkTextPublicKey(value)).toThrow(LinkTextKeyError);
    expect(() => parseLinkTextPrivateKey(value)).toThrow(LinkTextKeyError);
  });

  it("reads the public key from the environment, or nothing when it is unset", () => {
    const keys = pair();

    expect(linkTextPublicKeyFromEnvironment({})).toBeNull();
    expect(linkTextPublicKeyFromEnvironment({ LINK_TEXT_PUBLIC_KEY: "  " })).toBeNull();
    expect(linkTextPublicKeyFromEnvironment({ LINK_TEXT_PUBLIC_KEY: keys.publicKey })?.id).toBe(keys.keyId);
    expect(() => linkTextPublicKeyFromEnvironment({ LINK_TEXT_PUBLIC_KEY: "not-a-key" })).toThrow(LinkTextKeyError);
  });
});

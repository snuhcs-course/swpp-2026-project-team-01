import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateLinkTextKeyPair, parseLinkTextPrivateKey, parseLinkTextPublicKey, sealLinkText } from "./link-text-seal";
import { type AdminDependencies, AdminUsageError } from "./operator-shared";
import { runAdmin } from "./operator";
import {
  parseKeygenArguments,
  parseUnlinkedTextsArguments,
  printUnlinkedTexts,
  unlinkedTextsSql,
  visibleText,
} from "./unlinked-texts-admin";

// Argument validation, SQL building, printing and key generation for the kept
// unlinked senders' texts; the database path is in
// tests/integration/imessage-channel.test.ts.

const local = ["--operator", "ops", "--local"];
const directories: string[] = [];

function directory() {
  const path = mkdtempSync(join(tmpdir(), "fmat-unlinked-texts-"));
  directories.push(path);
  return path;
}

function capture(env: AdminDependencies["env"] = {}) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const deps: AdminDependencies = {
    env,
    interactive: false,
    prompt: async () => "",
    stderr: (line) => stderr.push(line),
    stdout: (line) => stdout.push(line),
  };
  return { deps, stderr, stdout };
}

afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { force: true, recursive: true });
});

describe("fmat-admin diagnostics unlinked-texts arguments", () => {
  it("parses a read with its filters", () => {
    expect(parseUnlinkedTextsArguments(["diagnostics", "unlinked-texts", ...local])).toEqual({
      keyFile: null,
      operator: "ops",
      outcome: null,
      shape: null,
      target: { kind: "local" },
    });
    expect(
      parseUnlinkedTextsArguments([
        "diagnostics",
        "unlinked-texts",
        "--key-file",
        "/keys/ops.key",
        "--shape",
        "unparsed",
        "--outcome",
        "link_refused",
        "--operator",
        "ops",
        "--project",
        "abcdefghijklmnopqrst",
      ]),
    ).toEqual({
      keyFile: "/keys/ops.key",
      operator: "ops",
      outcome: "link_refused",
      shape: "unparsed",
      target: { kind: "project", ref: "abcdefghijklmnopqrst" },
    });
  });

  it.each([
    [["diagnostics", "unlinked-texts", "--shape", "code'; drop", ...local], /--shape must be one of/],
    [["diagnostics", "unlinked-texts", "--outcome", "forwarded", ...local], /--outcome must be one of/],
    [["diagnostics", "unlinked-texts", "--samples", "3", ...local], /Unknown option/],
    [["diagnostics", "unlinked-texts", "--operator", "ops"], /exactly one environment/],
    [["diagnostics", "unlinked-texts", "--local"], /--operator is required/],
    [["diagnostics", "unlinked-texts", "extra", ...local], /one diagnostics command/],
  ])("refuses %j", (argv, message) => {
    expect(() => parseUnlinkedTextsArguments(argv)).toThrow(AdminUsageError);
    expect(() => parseUnlinkedTextsArguments(argv)).toThrow(message);
  });

  it("builds one read-only statement of unexpired rows", () => {
    expect(unlinkedTextsSql({ outcome: null, shape: null })).toBe(
      "select id, channel, link_code_shape, outcome, text_ciphertext, key_id, received_at from app.unlinked_sender_texts where expires_at > now() order by received_at",
    );
    expect(unlinkedTextsSql({ outcome: "ignored", shape: "prefix_only" })).toContain(
      "where expires_at > now() and link_code_shape = 'prefix_only' and outcome = 'ignored' order by",
    );
  });

  it("parses keygen and refuses it without --out", () => {
    expect(parseKeygenArguments(["unlinked-texts", "keygen", "--out", "ops.key"])).toEqual({ out: "ops.key" });
    expect(() => parseKeygenArguments(["unlinked-texts", "keygen"])).toThrow(/--out is required/);
    expect(() => parseKeygenArguments(["unlinked-texts", "rotate", "--out", "x"])).toThrow(/keygen/);
  });
});

describe("printing kept texts", () => {
  it("writes out what a person cannot see", () => {
    expect(visibleText("FMAT‑AB​C \\ ok")).toBe("FMAT\\u{2011}AB\\u{200B}C \\\\ ok");
    expect(visibleText("line\nnext")).toBe("line\\u{A}next");
  });

  it("prints each row opened, or why it could not be", () => {
    const pair = generateLinkTextKeyPair();
    const key = parseLinkTextPrivateKey(pair.privateKey);
    const id = "5d0c3c5e-0000-4000-8000-000000000001";
    const sealed = sealLinkText(parseLinkTextPublicKey(pair.publicKey), "Link my Find Me a Time account: FMAT-12", `unlinked_sender_text:${id}`);
    const lines: string[] = [];
    const base = { channel: "imessage", link_code_shape: "unparsed", outcome: "unlinked_reply", received_at: new Date("2026-11-30T01:02:03Z") };

    printUnlinkedTexts(
      [
        { ...base, id, key_id: pair.keyId, text_ciphertext: sealed },
        { ...base, id: "5d0c3c5e-0000-4000-8000-000000000002", key_id: pair.keyId, text_ciphertext: sealed, received_at: "2026-11-30T01:05:00+00:00" },
        { ...base, id, key_id: "0123456789abcdef", text_ciphertext: sealed },
      ],
      key,
      (line) => lines.push(line),
    );

    expect(lines).toEqual([
      '2026-11-30T01:02:03.000Z  imessage  unparsed  unlinked_reply  "Link my Find Me a Time account: FMAT-12"',
      "2026-11-30T01:05:00.000Z  imessage  unparsed  unlinked_reply  (could not be opened)",
      "2026-11-30T01:02:03.000Z  imessage  unparsed  unlinked_reply  (sealed to another key, 0123456789abcdef)",
      "3 kept unlinked sender texts.",
    ]);
  });
});

describe("fmat-admin unlinked-texts", () => {
  it("writes a new private key with mode 0600, prints the public key and refuses to overwrite", async () => {
    const out = join(directory(), "ops.key");
    const first = capture();

    expect(await runAdmin(["unlinked-texts", "keygen", "--out", out], first.deps)).toBe(0);
    const privateKey = readFileSync(out, "utf8").trim();
    expect(statSync(out).mode & 0o777).toBe(0o600);
    const line = first.stdout.find((entry) => entry.startsWith("LINK_TEXT_PUBLIC_KEY="))!;
    const publicKey = parseLinkTextPublicKey(line.slice("LINK_TEXT_PUBLIC_KEY=".length));
    expect(publicKey.id).toBe(parseLinkTextPrivateKey(privateKey).id);
    expect(first.stdout.join("\n")).not.toContain(privateKey);

    const second = capture();
    expect(await runAdmin(["unlinked-texts", "keygen", "--out", out], second.deps)).toBe(1);
    expect(second.stderr.join("\n")).toMatch(/already exists/);
    expect(readFileSync(out, "utf8").trim()).toBe(privateKey);
  });

  it("needs a readable private key before it reads anything", async () => {
    const missing = capture();
    expect(await runAdmin(["diagnostics", "unlinked-texts", ...local], missing.deps)).toBe(2);
    expect(missing.stderr[0]).toMatch(/needs --key-file or LINK_TEXT_PRIVATE_KEY/);

    const malformed = join(directory(), "bad.key");
    writeFileSync(malformed, "not a key\n");
    const bad = capture();
    expect(await runAdmin(["diagnostics", "unlinked-texts", "--key-file", malformed, ...local], bad.deps)).toBe(2);
    expect(bad.stderr[0]).toMatch(/32-byte X25519 key/);

    const absent = capture();
    expect(await runAdmin(["diagnostics", "unlinked-texts", "--key-file", join(directory(), "none.key"), ...local], absent.deps)).toBe(2);
    expect(absent.stderr[0]).toMatch(/could not be read \(ENOENT\)/);
  });

  it("lists the commands in the usage text", async () => {
    const help = capture();
    expect(await runAdmin(["--help"], help.deps)).toBe(0);
    expect(help.stdout.join("\n")).toContain("diagnostics unlinked-texts --operator <name>");
    expect(help.stdout.join("\n")).toContain("unlinked-texts keygen --out <private-key-file>");
  });
});

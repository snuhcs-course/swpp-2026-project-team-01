import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfig } from "./main.ts";

// The daemon's config.json (host-kakaotalk-mac-relay design 9): membership
// events are on unless the file turns them off (group-chat-scheduling
// design 2), as members' group text already is.

const folder = mkdtempSync(join(tmpdir(), "kakaotalk-mac-relay-config-"));

afterAll(() => rmSync(folder, { force: true, recursive: true }));

function configWith(fields: Record<string, unknown>) {
  const path = join(folder, `${Object.keys(fields).join("-") || "none"}.json`);
  writeFileSync(path, JSON.stringify({ inboundSecret: "in", origin: "https://findmeatime.com", outboxSecret: "out", ...fields }));
  // The mode is set after the write, so the process's umask cannot change it.
  chmodSync(path, 0o600);
  return loadConfig(path);
}

describe("config", () => {
  it("turns membership events and group text on unless the file sets them false", () => {
    expect(configWith({})).toMatchObject({ groupEvents: true, groupMessages: true });
    expect(configWith({ groupEvents: false, groupMessages: false })).toMatchObject({ groupEvents: false, groupMessages: false });
    expect(configWith({ groupEvents: true })).toMatchObject({ groupEvents: true });
  });

  it("refuses a config file others can read", () => {
    const path = join(folder, "open.json");
    writeFileSync(path, JSON.stringify({ inboundSecret: "in", origin: "https://findmeatime.com", outboxSecret: "out" }));
    chmodSync(path, 0o644);
    expect(() => loadConfig(path)).toThrow(/chmod 600/);
  });
});

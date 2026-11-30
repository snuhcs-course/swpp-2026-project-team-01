import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error The operator script is plain JavaScript with no declarations.
import { setUpSmsWebhooks } from "../../scripts/sms-webhooks.mjs";
import { type FakeSmsGate, startFakeSmsGate } from "./support/fake-sms-gate";

// npm run sms:webhooks against the SMS Gate stand-in (sms-channel task 3.0):
// it registers the seven events against the production webhook, a second run
// changes nothing, it reminds the operator to restart the phone's service, and
// it refuses another origin or a remote API before calling anything.

let gate: FakeSmsGate;

beforeAll(async () => {
  gate = await startFakeSmsGate();
});

afterAll(async () => {
  await gate.close();
});

const env = () => ({ SMSGATE_API_URL: gate.baseUrl, SMSGATE_PASSWORD: "stand-in-password", SMSGATE_USERNAME: "stand-in-user" });

describe("npm run sms:webhooks", () => {
  it("registers the seven events once and changes nothing on a second run", async () => {
    const lines: string[] = [];
    const first = await setUpSmsWebhooks({ env: env(), log: (line: string) => lines.push(line) });
    expect(first.registered).toEqual(["sms:received", "mms:downloaded", "sms:sent", "sms:delivered", "sms:failed", "system:ping", "app:started"]);
    expect(gate.webhooks.every((hook) => hook.url === "https://findmeatime.com/sms/webhook")).toBe(true);
    expect(lines.at(-1)).toContain("STOP SERVICE");
    expect(lines.join("\n")).not.toContain("stand-in-password");

    const second = await setUpSmsWebhooks({ env: env(), log: () => undefined });
    expect(second.registered).toEqual([]);
    expect(gate.webhooks).toHaveLength(7);
  });

  it("refuses another origin, a remote API and missing credentials before calling anything", async () => {
    const before = gate.webhooks.length;
    await expect(setUpSmsWebhooks({ argv: ["--origin", "https://preview.example.com"], env: env(), log: () => undefined })).rejects.toThrow(/Refusing/);
    await expect(setUpSmsWebhooks({ env: { ...env(), SMSGATE_API_URL: "https://example.com" }, log: () => undefined })).rejects.toThrow(/SMSGATE_API_URL/);
    await expect(setUpSmsWebhooks({ env: { SMSGATE_API_URL: gate.baseUrl }, log: () => undefined })).rejects.toThrow(/SMSGATE_USERNAME/);
    expect(gate.webhooks).toHaveLength(before);
  });
});

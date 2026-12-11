import { describe, expect, it } from "vitest";
import { inputHeader, namedAddresses, recipientsOf, withoutAddresses } from "./email-meeting-people";

// What reaches the model from an email meeting (host-email-cc task 4.1, D8):
// each message names its author by role and display name, and no participant
// address reaches the input, a signature or a quoted header included.

const people = [
  { address: "ada@example.test", label: "Host", name: "Ada Lovelace", present: true, role: "host" as const },
  { address: "jane.kim@example.test", label: "Attendee 1", name: "Jane Kim", present: true, role: "attendee" as const },
  { address: "sam@example.test", label: "Copied 1", name: null, present: false, role: "copied" as const },
];

describe("meeting inputs", () => {
  it("replaces every address with the person's label, or [email]", () => {
    const body = [
      "Tuesday works for me.",
      "",
      "Jane Kim | Example Inc.",
      "jane.kim@example.test | mailto:JANE.KIM@example.test",
      "",
      "On Mon, Ada Lovelace <ada@example.test> wrote:",
      "> Cc'ing my colleague bob@other.test",
    ].join("\n");
    const clean = withoutAddresses(body, people);
    expect(clean).not.toMatch(/@/);
    expect(clean).toContain("Attendee 1 | Attendee 1");
    expect(clean).toContain("Ada Lovelace <Host> wrote:");
    expect(clean).toContain("my colleague [email]");
  });

  it("names the author by label and display name, never by address", () => {
    expect(inputHeader(people[1]!)).toBe("From: Attendee 1 (Jane Kim)");
    expect(inputHeader(people[2]!)).toBe("From: Copied 1");
    expect(inputHeader({ label: "Attendee 2", name: "x@evil.test" })).toBe("From: Attendee 2 ([email])");
  });
});

describe("recipients", () => {
  it("writes to the host and attendees, and to present copied people in Cc", () => {
    const withCopied = [...people, { address: "mina@example.test", label: "Copied 2", name: "Mina", present: true, role: "copied" as const }];
    expect(recipientsOf(withCopied.map((person) => ({ ...person, addressHash: "", id: "", timezone: null })))).toEqual({
      cc: ["mina@example.test"],
      to: ["ada@example.test", "jane.kim@example.test"],
    });
  });

  it("reads To and Cc without the inbox", () => {
    expect(namedAddresses({ cc: ["Thyme <FindMeATime@agentmail.to>", "b@x.test"], to: ["A <a@x.test>", "b@x.test"] }, "findmeatime@agentmail.to")).toEqual({
      cc: [],
      to: [
        { address: "a@x.test", name: "A" },
        { address: "b@x.test", name: null },
      ],
    });
  });
});

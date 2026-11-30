import { describe, expect, it } from "vitest";
import { findLinkCode, linkCodeShape } from "./link-code";

const CODE = "FMAT-7K3QX9M2PD";

describe("reading a link code out of a message (#587)", () => {
  it("finds the code in the message the link card prepares", () => {
    expect(findLinkCode(`Link my Find Me a Time account: ${CODE}`)).toBe(CODE);
    expect(findLinkCode(CODE.toLowerCase())).toBe(CODE);
  });

  it("reads a code with invisible characters, look-alike dashes or full-width letters", () => {
    expect(findLinkCode("Link my Find Me a Time account: ⁨FMAT-7K3Q​X9M2PD⁩")).toBe(CODE);
    expect(findLinkCode("FMAT–7K3QX9M2PD")).toBe(CODE);
    expect(findLinkCode("FMAT−7K3QX9M2PD")).toBe(CODE);
    expect(findLinkCode("ＦＭＡＴ－７Ｋ３ＱＸ９Ｍ２ＰＤ")).toBe(CODE);
  });

  it("reads a code typed with a space, no dash, or O and I for 0 and 1", () => {
    expect(findLinkCode("FMAT 7K3QX9M2PD")).toBe(CODE);
    expect(findLinkCode("FMAT7K3QX9M2PD")).toBe(CODE);
    expect(findLinkCode("FMAT-7K3QX9M2PO")).toBe("FMAT-7K3QX9M2P0");
    expect(findLinkCode("FMAT-7K3QX9M2PI")).toBe("FMAT-7K3QX9M2P1");
  });

  it("ignores letters typed straight after the code (#587)", () => {
    expect(findLinkCode("Link my Find Me a Time account: FMAT-7K3QX9M2PDy")).toBe(CODE);
    expect(findLinkCode("FMAT-7K3QX9M2PDXYZ please")).toBe(CODE);
  });

  it("finds no code in other text, a short code, or a code inside a longer word", () => {
    expect(findLinkCode("Hi Thyme, can we meet tomorrow?")).toBeNull();
    expect(findLinkCode("FMAT-7K3QX9M2")).toBeNull();
    expect(findLinkCode("XFMAT-7K3QX9M2PD")).toBeNull();
    expect(findLinkCode("FMAT-7K3QX9M2PU")).toBeNull();
  });

  it("names the shape of a text without its content", () => {
    expect(linkCodeShape(`Link my Find Me a Time account: ${CODE}`)).toBe("code");
    expect(linkCodeShape("Link my Find Me a Time account: FMAT-12")).toBe("unparsed");
    expect(linkCodeShape("Link my Find Me a Time account:")).toBe("prefix_only");
    expect(linkCodeShape("hello")).toBe("none");
  });
});

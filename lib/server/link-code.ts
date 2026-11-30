// Reading a link code out of a message (#587). The strict pattern stays in
// redaction.ts; this reads codes as people actually send them.

// What a messenger, a keyboard or a copy can put inside a pasted code without
// the person seeing it: format and zero-width characters, a soft hyphen, an
// object placeholder, and dashes that only look like "-" (#587).
const INVISIBLE = /[\p{Cf}\u00AD\uFFFC]/gu;
const DASH_LOOKALIKE = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;
// "FMAT", then a dash, a space or nothing, then ten letters and digits. Anything
// typed straight after the ten, such as a stray letter, is ignored: the code is
// checked against its hash, so a wrong ten never links.
const LOOSE_LINK_CODE = /(?<![A-Z0-9])FMAT[-\s]?([0-9A-Z]{10})/gi;
const CODE_BODY = /^[0-9A-HJKMNP-TV-Z]{10}$/;

function codeText(text: string) {
  return text.normalize("NFKC").replace(INVISIBLE, "").replace(DASH_LOOKALIKE, "-");
}

// The first link code in a text, as FMAT- and ten upper-case characters, or null.
// The text is read as a person may have sent it: full-width or look-alike
// characters, invisible ones, a space or no dash after FMAT, and the Crockford
// misreadings O for 0 and I or L for 1, and letters typed after the code (#587).
export function findLinkCode(text: string) {
  for (const match of codeText(text).matchAll(LOOSE_LINK_CODE)) {
    const body = match[1]!.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
    if (CODE_BODY.test(body)) return `FMAT-${body}`;
  }
  return null;
}

// What a text carried toward a link code, without its content, so a message that
// did not link can be told apart (#587): a code, an FMAT that did not read as
// one, the linking sentence without a code, or nothing of the kind.
export type LinkCodeShape = "code" | "unparsed" | "prefix_only" | "none";

export function linkCodeShape(text: string): LinkCodeShape {
  if (findLinkCode(text)) return "code";
  const plain = codeText(text);
  if (/FMAT/i.test(plain)) return "unparsed";
  if (/find\s*me\s*a\s*time\s*account/i.test(plain)) return "prefix_only";
  return "none";
}

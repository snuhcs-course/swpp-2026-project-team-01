// What a guest means by a name or an email in the fixed messenger intake steps
// (guest-intake-in-words). The steps took the whole message; these read the
// phrasings a guest uses in Korean and English ("내 이름은 조유진", "I'm Ada",
// "제 이메일은 a@b.com 이에요"). A bare name stays as it was sent.

const GREETING = /^(?:안녕하세요|안녕하십니까|안녕|hello|hi|hey)[\s,.!~]*/i;

// "이름은 X", "내 이름은 X", "제 이름이 X", "이름: X".
const KOREAN_NAME_LABEL = /^(?:(?:내|제|저의|나의)\s*)?이름(?:은|이|\s*:)\s*(.*)$/;
// "저는 X", "전 X", "나는 X", "제가 X": a sentence that may be about anything, so the rest is checked.
const KOREAN_SELF = /^(?:(?:저는|나는)\s*|(?:전|난|제가|내가)\s+)(.+)$/;
const ENGLISH_NAME_LABEL = /^(?:my\s+name(?:'s|\s+is)|name\s+is)\s*(.*)$/i;
const ENGLISH_SELF = /^(?:i\s+am|i'm|im|this\s+is|it's|its|(?:you\s+can\s+)?call\s+me)\s+(.+)$/i;

// Endings of "X입니다" and "X이라고 해요". Only stripped when two or more
// characters of the name remain, so 김예요 stays a name.
const KOREAN_ENDINGS = [
  /이?라고\s*(?:해요|합니다|하는데요?|불러\s*주세요|불러\s*주시면\s*돼요)$/,
  /(?:입니다|이에요|이예요|예요)$/,
];

const LATIN_NAME = /^\p{Script=Latin}[\p{Script=Latin}\p{M} .'’-]*$/u;

function stripKoreanEnding(text: string) {
  for (const ending of KOREAN_ENDINGS) {
    const match = ending.exec(text);
    if (!match) continue;
    const stripped = text.slice(0, match.index).trim();
    if (stripped.replace(/\s/g, "").length >= 2) return { name: stripped, ended: true };
  }
  return { name: text, ended: false };
}

// The first sentence-like piece: "Ada Lovelace, nice to meet you" is Ada Lovelace.
function firstSegment(text: string) {
  return text.split(/[,;!?]|\.(?=\s|$)/)[0]!.trim();
}

function cleaned(text: string) {
  return text.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
}

function words(text: string) {
  return text.split(/\s+/).filter(Boolean).length;
}

// The name in a guest's message, or null when nothing in it reads as one. A
// message that states no intro phrase is returned as sent, so a bare name or
// an odd one keeps working; the caller still validates the length and `@`.
export function guestNameFromText(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  let text = trimmed.replace(GREETING, "").trim();
  if (!text) return null;
  const sentence = text.replace(/[.!~…\s]+$/u, "");

  let match = KOREAN_NAME_LABEL.exec(sentence) ?? ENGLISH_NAME_LABEL.exec(sentence);
  if (match) {
    const name = stripKoreanEnding(cleaned(firstSegment(match[1]!))).name;
    return name && words(name) <= 6 ? name : null;
  }

  match = KOREAN_SELF.exec(sentence);
  if (match) {
    const { name, ended } = stripKoreanEnding(cleaned(firstSegment(match[1]!)));
    const plain = /^[가-힣]{2,5}$/.test(name) || (LATIN_NAME.test(name) && words(name) <= 4);
    return name && (ended || plain) && words(name) <= 4 ? name : null;
  }

  match = ENGLISH_SELF.exec(sentence);
  if (match) {
    const name = cleaned(firstSegment(match[1]!));
    return LATIN_NAME.test(name) && words(name) <= 4 ? name : null;
  }

  // "조유진입니다", "조유진이라고 해요": the introduction is only the ending.
  const bare = stripKoreanEnding(cleaned(sentence));
  if (bare.ended) return bare.name;
  return text;
}

// An email address in a message, when it holds exactly one: "제 이메일은
// a@b.com 이에요" gives a@b.com. Two different addresses give null, so the
// guest is asked again instead of one being chosen for them.
export function emailFromText(text: string): string | null {
  const found = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g) ?? [];
  const distinct = [...new Set(found.map((address) => address.toLowerCase()))];
  return distinct.length === 1 ? found[0]! : null;
}

import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COPY } from "./copy";
import { KAKAOTALK_FRIEND_IMAGE, KakaoTalkFriendGuide } from "./kakaotalk-friend-guide";

const guide = COPY.en.kt.code.guide;

// Adding Thyme as a KakaoTalk friend by ID (host-kakaotalk-channel design 6).
describe("the KakaoTalk friend guide", () => {
  const html = renderToStaticMarkup(<KakaoTalkFriendGuide id="findmeatime" t={guide} />);

  it("numbers the four steps in order, with the ID to search for", () => {
    const steps = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((match) => match[1]!);
    expect(html).toContain(guide.title);
    expect(html).toContain("<ol");
    expect(steps).toHaveLength(4);
    expect(steps[0]).toContain(guide.add);
    expect(steps[0]).toContain("the Friends tab");
    expect(steps[0]).toContain("the ID tab");
    expect(steps[1]).toBe(guide.search("findmeatime"));
    expect(steps[2]).toBe(guide.profile);
    expect(steps[3]).toBe(guide.send);
  });

  it("shows the numbered picture with alt text and its size, so the page does not jump", () => {
    expect(html).toContain(`src="${KAKAOTALK_FRIEND_IMAGE.src}"`);
    expect(html).toContain(`alt="${guide.imageAlt.replaceAll("'", "&#x27;")}"`);
    expect(html).toContain(`width="${KAKAOTALK_FRIEND_IMAGE.width}"`);
    expect(html).toContain(`height="${KAKAOTALK_FRIEND_IMAGE.height}"`);
    expect(guide.imageAlt).toMatch(/1, the ID tab; 2, the search field.*3, the button.*Add Friend.*1:1 Chat/);
  });

  it("ships a small picture", () => {
    const file = join(__dirname, "../../../public", KAKAOTALK_FRIEND_IMAGE.src);
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThan(60_000);
  });
});

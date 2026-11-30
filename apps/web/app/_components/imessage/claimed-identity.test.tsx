import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CLAIMED_IDENTITY_COPY, ClaimedIdentityRow } from "./claimed-identity";

const RECORDED = "2026-11-30T03:00:00.000Z";
const noop = () => {};

function row(options: { readonly memberName?: string | null; readonly confirming?: boolean; readonly busy?: boolean; readonly failed?: boolean; readonly none?: boolean } = {}) {
  const identity = options.none ? null : { memberName: options.memberName === undefined ? "김민수" : options.memberName, recordedAt: RECORDED };
  return renderToStaticMarkup(
    <ClaimedIdentityRow
      busy={options.busy ?? false}
      confirming={options.confirming ?? false}
      failed={options.failed ?? false}
      identity={identity}
      onAsk={noop}
      onKeep={noop}
      onRemove={noop}
    />,
  );
}

// The KakaoTalk member a claim tied to the account, in Connected apps (group-chat-scheduling task 2.6).
describe("the claimed KakaoTalk member's row", () => {
  it("shows nothing while the account holds no claimed identity", () => {
    expect(row({ none: true })).toBe("");
  });

  it("names the member the claim page showed, says what they can do and when the claim recorded it, with one action", () => {
    const html = row();
    expect(html).toContain("김민수 on KakaoTalk");
    expect(html).toContain("Can open group meetings on your account by calling Thyme in a KakaoTalk group.");
    expect(html).toContain(`Added ${new Date(RECORDED).toLocaleDateString(undefined, { dateStyle: "medium" })}, when they`);
    expect(html).toContain("confirmed in their KakaoTalk group that the meeting you claimed for them was theirs.");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(">Remove 김민수</button>");
    expect(html).not.toContain("Keep it");
  });

  it("says it plainly without a name when none is stored", () => {
    const html = row({ memberName: null });
    expect(html).toContain("A KakaoTalk member");
    expect(html).toContain(">Remove this member</button>");
    expect(html).not.toContain("on KakaoTalk<");
  });

  it("asks before removing, saying what removing does and does not do", () => {
    const html = row({ confirming: true });
    expect(html).toContain(
      "Remove 김민수? Their next call in a KakaoTalk group posts a new claim link instead of opening a meeting on your account. Meetings already started stay as they are.",
    );
    expect(html).toContain(">Remove</button>");
    expect(html).toContain(">Keep it</button>");
    expect(html).not.toContain(">Remove 김민수</button>");
  });

  it("shows the removal under way and a removal that failed", () => {
    const busy = row({ busy: true, confirming: true });
    expect(busy).toContain("Removing...");
    expect(busy.match(/disabled=""/g)).toHaveLength(2);
    expect(row({ confirming: true, failed: true })).toContain(`role="alert">${CLAIMED_IDENTITY_COPY.failed}`);
  });
});

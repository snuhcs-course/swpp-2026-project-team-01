import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { copyGroupAccountId, GroupMeetingGuide } from "./group-meeting-guide";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: ReactNode; open: boolean }) => <div data-guide-open={open}>{children}</div>,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

describe("GroupMeetingGuide", () => {
  it("shows the approved KakaoTalk instructions and configured ID", () => {
    const html = renderToStaticMarkup(<GroupMeetingGuide accountId="findmeatime" />);
    expect(html).toContain("PLAN WITH A GROUP");
    expect(html).toContain("How to invite");
    expect(html).toContain("Invite Thyme to your group");
    expect(html).toContain('src="/thyme/group-guide-original.png"');
    expect(html).toContain("findmeatime");
    expect(html).toContain("Copy ID");
    expect(html).toContain("meeting’s purpose and your preferred date range");
    expect(html).toContain("max-w-[720px]");
    expect(html).toContain('data-guide-open="false"');
  });

  it("opens the existing guide when reached from the setup completion link", () => {
    const html = renderToStaticMarkup(<GroupMeetingGuide accountId="findmeatime" openInitially />);
    expect(html).toContain('data-guide-open="true"');
  });

  it("copies the configured ID and reports a clipboard failure", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copyGroupAccountId("findmeatime", { writeText })).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("findmeatime");
    writeText.mockRejectedValueOnce(new Error("denied"));
    expect(await copyGroupAccountId("findmeatime", { writeText })).toBe("failed");
  });
});

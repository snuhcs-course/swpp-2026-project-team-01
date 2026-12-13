import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FindCard } from "./host-requests";
import type { HostCardContext } from "./host-request-cards";

const context = { view: { state: "negotiating", requester: { name: "Guest" } } } as HostCardContext;
describe("host waiting guidance", () => {
  it("explains waiting and offers an explicit suggestion instead of a private search", () => {
    const html = renderToStaticMarkup(<FindCard context={context} onRequestChanges={() => {}} />);
    expect(html).toContain("Waiting for guest to choose a time");
    expect(html).toContain("Suggest a time");
    expect(html).not.toContain("Find times");
    expect(html).not.toContain("No proposal yet");
    expect(html).not.toContain("Your calendar");
  });
  it("does not suggest changes to a closed request", () => {
    const html = renderToStaticMarkup(<FindCard context={{ ...context, view: { ...context.view, state: "expired" } }} onRequestChanges={() => {}} />);
    expect(html).toContain("Expired");
    expect(html).not.toContain("Suggest a time");
  });
});

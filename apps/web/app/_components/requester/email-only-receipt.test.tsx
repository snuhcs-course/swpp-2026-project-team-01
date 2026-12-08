import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmailOnlyReceipt } from "./cards";

// The saved Email updates only choice (#652): a way back to the messenger
// choices sits under it wherever a messenger is offered.
describe("EmailOnlyReceipt", () => {
  it("offers the messenger choices again under the receipt", () => {
    const html = renderToStaticMarkup(<EmailOnlyReceipt onSwitch={() => {}} />);

    expect(html).toContain("Email updates only");
    expect(html).toContain("Get updates in a messenger instead");
    expect(html).toContain('data-notification-preference="email-only"');
  });

  it("shows the receipt alone where no messenger is offered", () => {
    const html = renderToStaticMarkup(<EmailOnlyReceipt />);

    expect(html).toContain("Email updates only");
    expect(html).not.toContain("messenger instead");
  });
});

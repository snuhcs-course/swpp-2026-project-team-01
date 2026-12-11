import { json } from "./chat-routes";
import { CalendarAccessError } from "./google-calendar";
import { computeSetupProposal } from "./setup";
import { composeNextWeekPreview } from "./setup-channel-tools";
import { eligibleHost, setupRouteDependenciesFromEnvironment, type SetupRouteDependencies } from "./setup-routes";
import { renderSlotPreviewPng } from "./slot-preview-image";

// The authenticated web counterpart of the preview KakaoTalk cannot display.
// The hash ties the image to the settings on the review, never a newer draft.
export function createSetupPreviewHandler(load: () => SetupRouteDependencies = setupRouteDependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const actor = await eligibleHost(request, deps);
    if (actor instanceof Response) return actor;
    const proposal = await computeSetupProposal(deps.db, actor.id);
    if (!proposal || proposal.proposalHash !== new URL(request.url).searchParams.get("proposalHash")) {
      return json({ error: "Settings changed. Reload the review to see the current open times." }, 409);
    }
    try {
      const { preview } = await composeNextWeekPreview(deps, deps.db, actor.id, proposal, new Date(), "auto");
      if (!preview) return json({ error: "Complete the missing settings to see open times." }, 400);
      const png = await renderSlotPreviewPng(preview);
      return new Response(new Uint8Array(png), {
        headers: { "cache-control": "private, no-store", "content-type": "image/png", "x-content-type-options": "nosniff" },
      });
    } catch (error) {
      if (error instanceof CalendarAccessError) return json({ error: "Google Calendar could not be read. No open times were inferred." }, 503);
      throw error;
    }
  };
}

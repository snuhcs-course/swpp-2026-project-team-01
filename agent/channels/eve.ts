import { eveChannel } from "eve/channels/eve";
import { appAuth, evalGroupChatAuth, evalHostReviewAuth, evalHostSetupAuth, evalRequesterAuth } from "../../lib/server/eve-auth";

// evalRequesterAuth, evalHostReviewAuth, evalHostSetupAuth and
// evalGroupChatAuth admit only requester, host-review, host setup and group
// chat evals run under `eve dev` with FMAT_EVAL_AUDIENCE set, and skip
// everything else; appAuth decides every other request and never skips.
export default eveChannel({
  auth: [evalRequesterAuth, evalHostReviewAuth, evalHostSetupAuth, evalGroupChatAuth, appAuth],
  uploadPolicy: "disabled",
});

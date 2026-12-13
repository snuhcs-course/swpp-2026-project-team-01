# Design

## Sequence

A never-configured host without accepted conversation input receives one fixed English introduction and language question. Calendar setup may prepare defaults and analyze in the background, but no calendar/hours question is queued until the conversation starts. Google returns while waiting queue no continuation. An unrecognized first reply receives only the language question, not a model turn. A supported language reply becomes the first real conversation input through the existing receipt-keyed admission path; this is the durable boundary, so no schema state is added. Existing conversations with accepted input and hosts with saved settings are not restarted.

## Language and model

Recognize English, Korean, 한국어 and common short polite variants. The first input's explicit choice takes priority over automatic script detection, including English “Korean”. Both the fixed replies and setup projection expose this language. The model receives a setup rule to honor the selected language, skip a repeat introduction and begin with the overview and next setup step.

## References and limits

Follow the existing eve-based linked receipt/admission pipeline from `vercel/eve` chat template revision `8c55ea7c132f`, adapted by `imessage-receipts.ts`. Linking codes remain outside the transcript. No model evaluation requiring a paid model is run. Tests must cover a scan finishing before choice and Google returning while waiting.

## Deferred analysis and verification

After the choice, the receipt records the chosen-language calendar step before forwarding the first input. The model's reply to that choice is suppressed because the service owns the first setup messages. The receipt then rechecks settled analysis and queues the one-time hours prompt; a concurrent model read holds that prompt until the calendar step is recorded. The binding's existing sent marker prevents duplicates. KakaoTalk claims the calendar row before the hours row. Existing setup-test fixtures contain a completed greeting; the new-entry regression opts into an empty conversation. STOP remains available before language selection.

All unit suites passed except one localhost-listen sandbox denial, which passed when rerun with port access. Additional routing tests cover unknown replies, accepted language input and STOP. The new integration regression could not start because Docker/Podman is unavailable locally; it remains for CI. No paid-model evaluation or real messenger delivery was run.

The follow-up regression covers the missing calendar step and duplicate hours question reported from KakaoTalk. Focused unit tests, typecheck and lint passed. The integration test was extended to check the calendar text, ordering and one hours row, but could not run locally because Docker/Podman is unavailable. The relay needs no update.

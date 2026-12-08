# Design

## Context

See [proposal.md](proposal.md). The application job in `lib/server/evaluation.ts` already limits ranking to 20 offered candidates, validates returned IDs, shares an 18-second deadline, and publishes only if request and settings revisions remain current. `lib/server/feasibility.ts` already ranks host weekly load and trip preferences ahead of requester time rules and guest-host preferences, then spreads times. The requester card reads the first three offered times from the published projection.

The base reference, `vercel/eve` eve-chat-template at `8c55ea7c132f`, has a separate agent definition and tool modules but no booking ranker. Keep this repository's existing application-job authority boundary rather than moving ranking into a conversation turn.

## Goals / Non-Goals

**Goals:** Use the optional ranking model for requests with time preferences, within the established deterministic hierarchy, without changing the candidate set or first-three UI contract.

**Non-Goals:** Learning from past selections, interpreting host assistant notes as scheduling policy, adding persisted preference fields, and changing the default two-week search.

## Decisions

### 1. Carry ephemeral preference ranks through feasibility

The pure feasibility engine will return a map from candidate ID to its existing numeric preference rank. The map is only for in-process ranking, never persisted in candidate JSON or projected to host or requester. This reuses the same `hostWeight + stated + guest` calculation that orders the candidates today. The alternative of reconstructing rank from candidate basis sentences would be brittle and could reveal private guest-host preference details through the host view.

### 2. Give the model compact, structured preference context

The ranker will receive candidate ID and time in both zones, the host's confirmed weekly windows, and the requester's structured time rules. In a requester evaluation, a guest-host's weekly windows may also inform ranking through the private evaluation input; the host-side ranking call does not receive them. Neither event titles nor attendees, locations, travel endpoints, host notes, or requester event details enter the prompt. The output remains an ID list. The model is asked to prefer times comfortably inside both parties' available or preferred windows, not to invent constraints or infer personal habits from the meeting purpose. The explicit rules remain authoritative. Passing raw conversation or assistant notes was rejected because those are untrusted free text and their changes do not share the settings revision used by evaluation.

### 3. Apply model order only inside each deterministic rank

Group offered candidates by the feasibility rank in their existing order, apply the model order inside each group, then apply the existing `spreadOrder` in each group. Unranked candidates keep their deterministic tie order, subject to the same spread; unresolved candidates stay outside the offered prefix. This ensures a model cannot reverse the host's or requester's explicit priorities. If the model returns an unknown or duplicate ID, keep the entire deterministic order. The existing model limit and evaluation deadline apply.

### 4. Preserve the established UI and fallback

The service persists the final order in the evaluation and projects the first three through the existing card/tool output. No new copy claims a reason that the model did not verify. A model failure or timeout before the shared evaluation deadline retains the deterministic order; expiry of the shared deadline still marks the evaluation incomplete and publishes nothing. No schema migration is needed.

## Risks / Trade-offs

- **A model may add little value where all candidates have distinct ranks** → Keep deterministic results; the value is ordering tied feasible times, not overriding explicit choices.
- **Additional prompt context may increase latency or cost** → Send only bounded structured rules and at most 20 candidate IDs, under the existing model allowance and evaluation deadline.
- **Private guest-host preferences could leak through an explanation** → Accept ID-only output and never persist or project the private rank map or a model-written reason.

## Migration Plan

Deploy the application change without a database migration. Reverting the application restores the prior ranking behavior; stored evaluations retain their published order and remain valid under their existing revisions.

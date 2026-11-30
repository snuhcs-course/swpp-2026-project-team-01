# Spec Delta

## ADDED Requirements

### Requirement: Agent-shared host booking alias

The host's agent-facing status and setup results SHALL give a ready host `https://findmeatime.com/agent/{handle}` as the booking URL to share. The host Dashboard SHALL continue to show `https://findmeatime.com/{handle}`. Both paths SHALL resolve to the same ready host and public booking experience; invalid, unknown, unready, or released handles SHALL not resolve to another host. An agent that requests Markdown from `/agent/{handle}` SHALL receive the same public requester document as `/{handle}/SKILL.md` without granting authority. A host conversation that names the agent-shared URL SHALL resolve the intended handle.

#### Scenario: Agent shares a ready host
- **WHEN** the host agent reads status or confirms setup for a ready host
- **THEN** the booking URL it receives is `/agent/{handle}` and the host's Dashboard still copies `/{handle}`

#### Scenario: Visitor opens agent-shared link
- **WHEN** a visitor opens `/agent/{handle}` for a ready host
- **THEN** the same public booking page as `/{handle}` appears while the agent-shared URL remains in the address bar

#### Scenario: Agent discovers instructions
- **WHEN** a client requests `/agent/{handle}` with `Accept: text/markdown`
- **THEN** it receives that host's public requester instructions without cookies or private data

#### Scenario: Host names agent-shared URL
- **WHEN** a host sends another host's `/agent/{handle}` URL in their linked conversation
- **THEN** the URL identifies that other host's handle

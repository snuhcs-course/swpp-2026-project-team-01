import { kakaotalkAccountIdIfConfigured, kakaotalkConfig } from "./kakaotalk";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { GROUP_GUIDE_PATH } from "../contracts/group-guide";

type Environment = Readonly<Record<string, string | undefined>>;

// A Dashboard invitation must lead to a room that can actually start a meeting.
export function dashboardGroupGuideAccountId(env: Environment = process.env) {
  if (!roomMeetingsEnabled(env) || kakaotalkConfig(env).activeRelay !== "mac") return "";
  return kakaotalkAccountIdIfConfigured(env);
}

export function dashboardGroupGuideUrl(origin: string, env: Environment = process.env) {
  return dashboardGroupGuideAccountId(env) ? `${origin.replace(/\/+$/, "")}${GROUP_GUIDE_PATH}` : null;
}

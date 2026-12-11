// A one-off probe for task 1.2 of the imessage-group-chats change: it shows
// what the Photon line sees in a group, then, only when told to with --yes,
// posts one test line in it or leaves it. It is run by hand on the owner's
// machine with the project's Photon credentials and is not part of any
// service. It stores nothing.
//
//   npx tsx --env-file=<file with PHOTON_PROJECT_ID and PHOTON_PROJECT_SECRET> scripts/photon-group-probe.ts <command>
//
//   watch                       print every message the line receives (groups and 1:1), until Ctrl-C
//   members <spaceId>           the group's name, the line's number in it and its member list
//   send <spaceId> <text> --yes post <text> in the group
//   leave <spaceId> --yes       make the line leave the group
//
// Numbers and Apple IDs are printed with all but their last four characters
// masked, so a member can be matched to the test log without showing them.
// `watch` reads the SDK's own event stream; the webhook keeps receiving as usual.
import { pathToFileURL } from "node:url";

const USAGE = `usage: scripts/photon-group-probe.ts watch
       scripts/photon-group-probe.ts members <spaceId>
       scripts/photon-group-probe.ts send <spaceId> <text> --yes
       scripts/photon-group-probe.ts leave <spaceId> --yes`;

export function mask(value: string | null | undefined) {
  if (!value) return "(none)";
  return value.length <= 4 ? "****" : `${"*".repeat(Math.min(value.length - 4, 8))}${value.slice(-4)}`;
}

type Fields = { readonly [key: string]: unknown };
const isRecord = (value: unknown): value is Fields => typeof value === "object" && value !== null;
const field = (value: unknown, key: string) => (isRecord(value) ? value[key] : undefined);
const text = (value: unknown) => (typeof value === "string" ? value : undefined);

// One line about a received message: what the group question needs, with the
// sender and any mentioned address masked and the text cut short.
export function describeMessage(space: unknown, message: unknown) {
  const content = field(message, "content");
  const type = text(field(content, "type")) ?? "unknown";
  const body = text(field(content, "text"));
  const members = field(content, "members");
  // The SDK puts iMessage mentions in the message's metadata, beside the
  // content (message.mentions); a webhook payload may nest them in content.
  const metadataMentions = field(message, "mentions");
  const mentions = Array.isArray(metadataMentions) && metadataMentions.length > 0 ? metadataMentions : field(content, "mentions");
  const parts = [
    new Date().toISOString(),
    `space=${text(field(space, "id")) ?? "?"}`,
    `type=${text(field(space, "type")) ?? "?"}`,
    `line=${text(field(space, "phone")) ?? "?"}`,
    `sender=${mask(text(field(field(message, "sender"), "id")))}`,
    `content=${type}`,
  ];
  if (body !== undefined) parts.push(`text=${JSON.stringify(body.slice(0, 40))}`);
  if (Array.isArray(members)) parts.push(`members=[${members.map((member) => mask(text(member))).join(", ")}]`);
  if (Array.isArray(mentions)) {
    parts.push(`mentions=[${mentions.map((mention) => `${mask(text(field(mention, "address")))}@${String(field(mention, "start") ?? "?")}`).join(", ")}]`);
  }
  return parts.join("  ");
}

async function open(env: NodeJS.ProcessEnv) {
  const projectId = env.PHOTON_PROJECT_ID;
  const projectSecret = env.PHOTON_PROJECT_SECRET;
  if (!projectId || !projectSecret) throw new Error("PHOTON_PROJECT_ID and PHOTON_PROJECT_SECRET must be set (pass --env-file).");
  const [{ Spectrum }, { imessage }] = await Promise.all([import("@spectrum-ts/core"), import("@spectrum-ts/imessage")]);
  const app = await Spectrum({ projectId, projectSecret, providers: [imessage.config()], telemetry: false });
  return { app, instance: imessage(app) };
}

export async function runProbe(argv: readonly string[], env: NodeJS.ProcessEnv, out: (line: string) => void) {
  const [command, spaceId, ...rest] = argv;
  const confirmed = rest.includes("--yes") || argv.includes("--yes");
  const args = rest.filter((arg) => arg !== "--yes");

  if (command === "watch") {
    const { app } = await open(env);
    out("watching; send the test texts now. Ctrl-C to stop.");
    for await (const [space, message] of app.messages) out(describeMessage(space, message));
    return 0;
  }

  if ((command === "members" || command === "send" || command === "leave") && spaceId && spaceId !== "--yes") {
    if (command === "send" && args.length === 0) {
      out(USAGE);
      return 2;
    }
    if (command !== "members" && !confirmed) {
      out(`${command} changes the group; add --yes to do it.`);
      return 2;
    }
    const { instance } = await open(env);
    const space = await instance.space.get(spaceId);
    const line = text(field(space, "phone"));

    if (command === "members") {
      let name: string | undefined;
      try {
        name = await space.getDisplayName();
      } catch (error) {
        name = `(unreadable: ${error instanceof Error ? error.message : String(error)})`;
      }
      const members = await space.getMembers();
      const ids = members.map((member) => member.id);
      out(`space=${space.id}  type=${text(field(space, "type")) ?? "?"}  name=${JSON.stringify(name ?? null)}  line=${line ?? "?"}`);
      out(`members (${ids.length}): ${ids.map(mask).join(", ")}`);
      out(`line listed among members: ${line ? ids.includes(line) : "unknown"}`);
      return 0;
    }

    try {
      if (command === "send") {
        const sent = await space.send(args.join(" "));
        out(`send accepted: message ${sent?.id ?? "(no id)"} from line ${line ?? "?"}`);
      } else {
        await space.leave();
        out("leave call returned without error; check the group's member list on a phone.");
      }
      return 0;
    } catch (error) {
      out(`${command} failed: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
      return 1;
    }
  }

  out(USAGE);
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runProbe(process.argv.slice(2), process.env, (line) => console.log(line));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

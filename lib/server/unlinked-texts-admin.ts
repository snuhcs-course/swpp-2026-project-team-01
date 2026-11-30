import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  generateLinkTextKeyPair,
  LINK_TEXT_PRIVATE_KEY,
  LINK_TEXT_PUBLIC_KEY,
  type LinkTextPrivateKey,
  openLinkText,
  parseLinkTextPrivateKey,
} from "./link-text-seal";
import {
  type AdminDependencies,
  AdminUsageError,
  type AdminTarget,
  boundedText,
  ENVIRONMENT_OPTIONS,
  environmentName,
  onlyOptions,
  parseTarget,
  type Row,
  runIn,
  sqlLiteral,
} from "./operator-shared";

// fmat-admin's kept unlinked senders' texts (#587; link-on-code design 7).
// `diagnostics unlinked-texts` reads the unexpired texts of direct messages from
// senders whose messenger is not linked, optionally by link code shape or
// outcome, and opens each locally with the operator's private key, which never
// leaves this machine; it changes nothing. `unlinked-texts keygen` makes the
// operator key pair: the private key goes to a new file only the operator can
// read, and the public key is printed for LINK_TEXT_PUBLIC_KEY.

export const UNLINKED_TEXTS_USAGE = `  npm run admin -- diagnostics unlinked-texts --operator <name> (--local | --project <ref>) [--key-file <path>] [--shape code|unparsed|prefix_only|none] [--outcome unlinked_reply|ignored|link_refused]
  npm run admin -- unlinked-texts keygen --out <private-key-file>`;

const SHAPES = ["code", "unparsed", "prefix_only", "none"] as const;
const OUTCOMES = ["unlinked_reply", "ignored", "link_refused"] as const;

export type UnlinkedTextsRequest = {
  readonly keyFile: string | null;
  readonly operator: string;
  readonly outcome: (typeof OUTCOMES)[number] | null;
  readonly shape: (typeof SHAPES)[number] | null;
  readonly target: AdminTarget;
};

const READ_OPTIONS = {
  "key-file": { type: "string" },
  local: { type: "boolean" },
  operator: { type: "string" },
  outcome: { type: "string" },
  project: { type: "string" },
  shape: { type: "string" },
} as const;

function parseOptions<Options extends NonNullable<Parameters<typeof parseArgs>[0]>["options"]>(argv: readonly string[], options: Options) {
  try {
    return parseArgs({ allowPositionals: true, args: [...argv], options, strict: true });
  } catch (error) {
    throw new AdminUsageError((error as Error).message);
  }
}

function oneOf<Value extends string>(value: string | undefined, name: string, allowed: readonly Value[]) {
  if (value === undefined) return null;
  if (!allowed.includes(value as Value)) throw new AdminUsageError(`--${name} must be one of ${allowed.join(", ")}.`);
  return value as Value;
}

export function parseUnlinkedTextsArguments(argv: readonly string[]): UnlinkedTextsRequest {
  const { positionals, values } = parseOptions(argv, READ_OPTIONS);

  if (positionals[0] !== "diagnostics" || positionals[1] !== "unlinked-texts" || positionals.length !== 2) {
    throw new AdminUsageError("Name one diagnostics command: snapshot, rejections, usage or unlinked-texts.");
  }

  const target = parseTarget(values);
  onlyOptions(values, [...ENVIRONMENT_OPTIONS, "key-file", "shape", "outcome"]);

  return {
    keyFile: values["key-file"] === undefined ? null : boundedText(values["key-file"], "key-file", 1000),
    operator: boundedText(values.operator, "operator", 100),
    outcome: oneOf(values.outcome, "outcome", OUTCOMES),
    shape: oneOf(values.shape, "shape", SHAPES),
    target,
  };
}

export function parseKeygenArguments(argv: readonly string[]) {
  const { positionals, values } = parseOptions(argv, { out: { type: "string" } } as const);

  if (positionals[0] !== "unlinked-texts" || positionals[1] !== "keygen" || positionals.length !== 2) {
    throw new AdminUsageError("Name one unlinked-texts command: keygen.");
  }

  return { out: boundedText(values.out, "out", 1000) };
}

// One read-only statement; the filters are fixed words checked above.
export function unlinkedTextsSql(request: Pick<UnlinkedTextsRequest, "outcome" | "shape">) {
  const filters = [
    "expires_at > now()",
    ...(request.shape ? [`link_code_shape = ${sqlLiteral(request.shape)}`] : []),
    ...(request.outcome ? [`outcome = ${sqlLiteral(request.outcome)}`] : []),
  ];
  return `select id, channel, link_code_shape, outcome, text_ciphertext, key_id, received_at from app.unlinked_sender_texts where ${filters.join(" and ")} order by received_at`;
}

// What a person cannot see in a text, written out: control, format and private
// characters, the soft hyphen, the object placeholder and the dashes that only
// look like "-", each as \u{...}, so the operator sees what the code reader saw.
export function visibleText(text: string) {
  return text.replace(/[\p{C}­￼‐-―−﹘﹣－\\]/gu, (character) =>
    character === "\\" ? "\\\\" : `\\u{${character.codePointAt(0)!.toString(16).toUpperCase()}}`,
  );
}

function receivedAt(value: unknown) {
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

// One line per kept text: when it arrived, the channel, its shape, the outcome
// and the text, or why it could not be opened.
export function printUnlinkedTexts(rows: readonly Row[], key: LinkTextPrivateKey, out: (line: string) => void) {
  for (const row of rows) {
    let text: string;

    if (row.key_id !== key.id) {
      text = `(sealed to another key, ${String(row.key_id)})`;
    } else {
      try {
        text = `"${visibleText(openLinkText(key, String(row.text_ciphertext), `unlinked_sender_text:${String(row.id)}`))}"`;
      } catch {
        text = "(could not be opened)";
      }
    }

    out(`${receivedAt(row.received_at)}  ${String(row.channel)}  ${String(row.link_code_shape)}  ${String(row.outcome)}  ${text}`);
  }

  out(rows.length === 0 ? "No kept unlinked sender texts." : `${rows.length} kept unlinked sender text${rows.length === 1 ? "" : "s"}.`);
}

function privateKey(request: UnlinkedTextsRequest, env: AdminDependencies["env"]) {
  let encoded: string | undefined;

  if (request.keyFile !== null) {
    try {
      encoded = readFileSync(request.keyFile, "utf8");
    } catch (error) {
      throw new AdminUsageError(`--key-file could not be read (${(error as NodeJS.ErrnoException).code ?? "error"}).`);
    }
  } else {
    encoded = env[LINK_TEXT_PRIVATE_KEY];
  }

  if (!encoded?.trim()) throw new AdminUsageError(`diagnostics unlinked-texts needs --key-file or ${LINK_TEXT_PRIVATE_KEY}.`);

  try {
    return parseLinkTextPrivateKey(encoded);
  } catch (error) {
    throw new AdminUsageError((error as Error).message);
  }
}

// Runs `diagnostics unlinked-texts`: 0 done, 1 failed, 2 usage error.
export async function runUnlinkedTextsAdmin(argv: readonly string[], deps: AdminDependencies, usage: string): Promise<number> {
  let request: UnlinkedTextsRequest;
  let key: LinkTextPrivateKey;

  try {
    request = parseUnlinkedTextsArguments(argv);
    key = privateKey(request, deps.env);
  } catch (error) {
    deps.stderr(`fmat-admin: ${(error as Error).message}`);
    deps.stderr(usage);
    return 2;
  }

  let rows: Row[];

  try {
    rows = await runIn(request.target, unlinkedTextsSql(request), deps);
  } catch (error) {
    deps.stderr(`fmat-admin: ${(error as Error).message}`);
    return 1;
  }

  deps.stdout(`Environment: ${environmentName(request.target)}`);
  deps.stdout(`Key: ${key.id}`);
  printUnlinkedTexts(rows, key, deps.stdout);
  return 0;
}

// Runs `unlinked-texts keygen`: writes the private key to a new file with mode 0600
// and prints the public key. 0 done, 1 failed, 2 usage error.
export function runUnlinkedTextsKeygen(argv: readonly string[], deps: AdminDependencies, usage: string): number {
  let out: string;

  try {
    ({ out } = parseKeygenArguments(argv));
  } catch (error) {
    deps.stderr(`fmat-admin: ${(error as Error).message}`);
    deps.stderr(usage);
    return 2;
  }

  const pair = generateLinkTextKeyPair();

  try {
    writeFileSync(out, `${pair.privateKey}\n`, { flag: "wx", mode: 0o600 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    deps.stderr(`fmat-admin: ${code === "EEXIST" ? `${out} already exists; nothing was written.` : `could not write ${out} (${code ?? "error"}).`}`);
    return 1;
  }

  deps.stdout(`Private key written to ${out} (mode 0600). Keep it off the deployment and out of Git.`);
  deps.stdout(`Key: ${pair.keyId}`);
  deps.stdout(`${LINK_TEXT_PUBLIC_KEY}=${pair.publicKey}`);
  return 0;
}

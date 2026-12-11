import { createHash } from "node:crypto";
import { type LanguageModel, type LanguageModelMiddleware, wrapLanguageModel } from "ai";
import { database, type Database } from "./database";
import { findModelPrice } from "./model-price-lookup";
import type { NoteClassifierModel, NoteClassifierUsage } from "./note-classifier";

// The model limit middleware (design decision 6). Wrapping the agent's model with
// limitModel puts agent provider requests through it, including eve's retries
// and compaction calls. Calendar screenshot OCR reserves through the same
// allowance table with reserveCalendarOcr before its direct vision call.
// Per agent attempt, in order:
//   1. reject serialized input over 128 KiB, attachments and provider-executed
//      tools;
//   2. attribute the call: a conversation call by its prompt cache key (the
//      base64url SHA-256 of the eve session ID) in the session index, a ranking
//      call by the work item its caller passes;
//   3. reserve an upper bound of USD 0.60 durably against the work item, the
//      principal and the service (and, for an anonymous principal, the anonymous
//      allowance), after taking their locks and rechecking authority, so
//      concurrent calls cannot overspend. A request is anonymous,
//      drafts included, until its contact is confirmed or it holds a live
//      Google identity grant: until then it gets the anonymous cap (USD 3 per
//      24 hours), and its spend counts toward the anonymous allowance;
//   4. call the provider with output clamped (4,096 tokens, 2,048 for ranking),
//      storage off and the standard tier, under a 30-second idle deadline for a
//      stream or a 120-second total deadline for a non-streamed call;
//   5. when the provider reports usage (a generated result's, or a stream's
//      finish part), settle the reservation to the actual cost at the model's
//      published prices.
// A denial throws ModelLimitError before any provider request. Only reported
// usage settles a reservation, so a failed, aborted or usage-less attempt stays
// charged at the full upper bound. Calendar OCR is limited to five attempts per
// request; other model work is limited by the USD windows. The note classifier
// (calendar-note-review design 2) reserves through limitNoteClassifier before
// each batch call: at most ten calls per host in 24 hours, reserved at USD 0.10
// (its 4,000 output tokens and a 50-entry batch stay below that) and settled to
// the usage OpenAI reports; a denied call leaves its batch unsure.

// USD per million tokens on the standard tier, which every call selects. One home
// for the models in use and the ones FMAT_ASSISTANT_MODEL and FMAT_RANKING_MODEL
// may select (model-choice.ts): `gpt-5.6-terra` serves the agent (agent/agent.ts)
// and the ranking call (lib/server/evaluation.ts) by default. A model absent here
// cannot be settled, so its reservations stay at the upper bound.
// Sources: OpenAI's model page, https://developers.openai.com/api/docs/models/gpt-5.6-terra,
// and pricing page, https://developers.openai.com/api/docs/pricing, both read on
// 2026-11-01: input $2.00, cached input $0.20, output $12.00. The pages price a
// prompt over 272K input tokens at twice the input and 1.5 times the output; the
// 128 KiB input cap keeps every call below that. Claude: Anthropic's model table
// as of 2026-11-03 (Opus 5.5 $4 / $20, cache reads $0.20; Sonnet 5.5 $2 / $10,
// cache reads $0.10), with a 5-minute cache write at 1.25 times the input price.
// A price without cacheWriteUsd charges written cache tokens as input.
export type ModelPrice = {
  readonly cachedInputUsd: string;
  readonly cacheWriteUsd?: string;
  readonly inputUsd: string;
  readonly outputUsd: string;
};

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  "gpt-5.6-terra": { cachedInputUsd: "0.20", inputUsd: "2.00", outputUsd: "12.00" },
  "claude-opus-5-5": { cachedInputUsd: "0.20", cacheWriteUsd: "5.00", inputUsd: "4.00", outputUsd: "20.00" },
  "claude-sonnet-5-5": { cachedInputUsd: "0.10", cacheWriteUsd: "2.50", inputUsd: "2.00", outputUsd: "10.00" },
};

// The price of a model as its provider names it, OpenRouter's `vendor/model`
// IDs included (model-price-lookup.ts). OpenRouter's prices for the models above
// equal the vendor's (openrouter.ai/api/v1/models, read on 2026-11-29).
export function modelPrice(modelId: string): ModelPrice | undefined {
  return findModelPrice(modelId, MODEL_PRICES);
}

export const MODEL_LIMITS = {
  attemptReservationUsd: "0.60",
  calendarOcrAttempts: 5,
  noteClassifierAttempts: 10,
  noteClassifierReservationUsd: "0.10",
  conversationOutputTokens: 4096,
  // A non-streamed call has no chunks to be idle between, so it gets one total
  // deadline instead, long enough for a full reasoning response.
  generateTimeoutMs: 120_000,
  idleTimeoutMs: 30_000,
  maxInputBytes: 128 * 1024,
  principalWindowUsd: "30.00",
  // An anonymous principal's own allowance (a request, drafts included, whose
  // contact is unconfirmed and that holds no live Google identity), and every
  // anonymous principal's together (design decision 2), inside the service
  // window. Spend of intakes from before D13 still counts toward the latter.
  anonymousPrincipalWindowUsd: "3.00",
  anonymousWindowUsd: "50.00",
  // A KakaoTalk group chat's own allowance, and every group's together
  // (kakaotalk-group-conversations design 5): apart from the anonymous pool,
  // so groups never use up what unconfirmed guests depend on.
  groupPrincipalWindowUsd: "3.00",
  groupsWindowUsd: "20.00",
  rankingOutputTokens: 2048,
  serviceWindowUsd: "300.00",
} as const;

export type ModelLimits = {
  readonly [Key in keyof typeof MODEL_LIMITS]: (typeof MODEL_LIMITS)[Key] extends string ? string : number;
};

export type ModelLimitCode =
  | "anonymous_allowance"
  | "attachment"
  | "attempts_exhausted"
  | "authority_expired"
  | "deadline"
  | "input_too_large"
  | "principal_allowance"
  | "provider_tool"
  | "service_allowance"
  | "unattributed";

export class ModelLimitError extends Error {
  readonly code: ModelLimitCode;

  constructor(code: ModelLimitCode) {
    super(`Model call denied: ${code}.`);
    this.name = "ModelLimitError";
    this.code = code;
  }
}

export type Principal = {
  // kakaotalk_group: one KakaoTalk group chat (kakaotalk-group-conversations design 2).
  // email_meeting: one email meeting a host delegated (host-email-cc design 5),
  // whose model use counts against its host's allowance.
  readonly type: "host_account" | "requester_request" | "public_intake" | "kakaotalk_group" | "email_meeting";
  readonly id: string;
};

// A ranking check calls the wrapper directly with its work item.
export type RankingWork = {
  readonly id: string;
  readonly principal: Principal;
};

export type ModelLimitDependencies = {
  readonly db: Database;
  readonly limits?: Partial<ModelLimits>;
  readonly ranking?: RankingWork;
};

type Middleware = LanguageModelMiddleware;
type CallOptions = Parameters<NonNullable<Middleware["wrapGenerate"]>>[0]["params"];
type InnerModel = Parameters<NonNullable<Middleware["wrapGenerate"]>>[0]["model"];

type WorkKind = "conversation_input" | "ranking_check" | "calendar_ocr" | "note_classification";

type Attribution = {
  readonly principal: Principal;
  readonly sessionId: string | null;
  readonly work: { readonly kind: WorkKind; readonly id: string };
  // The upper bound to reserve, when it is not the attempt's default.
  readonly reservationUsd?: string;
};

// Lock keys, taken in this order: work item, principal, anonymous (requests,
// which may be anonymous), service.
export const SERVICE_ALLOWANCE_LOCK = "app.model_allowance:service";
export const ANONYMOUS_ALLOWANCE_LOCK = "app.model_allowance:anonymous";

export function sessionIdHash(sessionId: string) {
  return createHash("sha256").update(sessionId, "utf8").digest("base64url");
}

function checkInput(params: CallOptions, limits: ModelLimits) {
  for (const message of params.prompt) {
    if (message.role === "system") continue;

    for (const part of message.content) {
      if (part.type === "tool-call" && part.providerExecuted) {
        throw new ModelLimitError("provider_tool");
      }

      // A provider's own replayed content (Anthropic's custom parts after a
      // tool call) is no attachment; files stay refused.
      if (part.type === "tool-result" && part.output.type === "content") {
        if (part.output.value.some((item) => item.type !== "text" && item.type !== "custom")) {
          throw new ModelLimitError("attachment");
        }
      } else if (!(message.role === "assistant" && part.type === "custom") && !["text", "reasoning", "tool-call", "tool-result", "tool-approval-response"].includes(part.type)) {
        throw new ModelLimitError("attachment");
      }
    }
  }

  if (params.tools?.some((tool) => tool.type !== "function")) {
    throw new ModelLimitError("provider_tool");
  }

  const serialized = JSON.stringify({ prompt: params.prompt, responseFormat: params.responseFormat, tools: params.tools });

  if (Buffer.byteLength(serialized, "utf8") > limits.maxInputBytes) {
    throw new ModelLimitError("input_too_large");
  }
}

type SessionRow = {
  current_input_id: string | null;
  principal_id: string;
  principal_type: Principal["type"];
  session_id: string;
  state: string;
};

async function attribute(db: Database, params: CallOptions, ranking: RankingWork | undefined): Promise<Attribution> {
  if (ranking) {
    return { principal: ranking.principal, sessionId: null, work: { id: ranking.id, kind: "ranking_check" } };
  }

  const key = params.providerOptions?.openai?.promptCacheKey;

  if (typeof key !== "string" || !key) {
    throw new ModelLimitError("unattributed");
  }

  const [session] = await db<SessionRow[]>`
    select session_id, principal_type, principal_id, state, current_input_id
    from app.agent_sessions
    where session_id_hash = ${key}
  `;

  if (!session || session.state !== "active" || !session.current_input_id) {
    throw new ModelLimitError("unattributed");
  }

  return {
    principal: { id: session.principal_id, type: session.principal_type },
    sessionId: session.session_id,
    work: { id: session.current_input_id, kind: "conversation_input" },
  };
}

async function emailMeetingHost(db: Database, meetingId: string): Promise<Principal> {
  const [row] = await db<{ host_account_id: string }[]>`
    select host_account_id from app.email_meetings
    where id = ${meetingId} and state in ('offering', 'awaiting_host', 'booking', 'booked')
  `;
  if (!row) throw new ModelLimitError("authority_expired");
  return { id: row.host_account_id, type: "host_account" };
}

// Returns the new reservation's ID, for settling it.
async function reserve(db: Database, attribution: Attribution, limits: ModelLimits) {
  const { sessionId, work } = attribution;
  // An email meeting's turns count against its host's allowance (host-email-cc
  // design 8), and run only while the meeting is open.
  const principal = attribution.principal.type === "email_meeting" ? await emailMeetingHost(db, attribution.principal.id) : attribution.principal;

  return db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`app.model_allowance:work:${work.kind}:${work.id}`}, 0))`;
    await tx`select pg_advisory_xact_lock(hashtextextended(${`app.model_allowance:principal:${principal.type}:${principal.id}`}, 0))`;
    // Whether a request is anonymous is known only after its row is read, so it
    // takes the anonymous lock too; the service lock already orders every call.
    if (principal.type !== "host_account") await tx`select pg_advisory_xact_lock(hashtextextended(${ANONYMOUS_ALLOWANCE_LOCK}, 0))`;
    await tx`select pg_advisory_xact_lock(hashtextextended(${SERVICE_ALLOWANCE_LOCK}, 0))`;

    // Authority is rechecked after the locks: the host may have been suspended,
    // or the session retired or moved to another input, while this call waited.
    // The account row stays share-locked, so a suspension waits for this reservation.
    if (principal.type === "host_account") {
      const [host] = await tx<{ status: string }[]>`
        select status from app.host_accounts where id = ${principal.id} for share
      `;

      if (host?.status !== "active") {
        throw new ModelLimitError("authority_expired");
      }
    }

    // A requester's request must still be open: a closed request, an expired
    // draft or an intake from before D13 runs no more model work. The request
    // row stays share-locked, so a confirmation waits for this reservation.
    if (principal.type === "public_intake") throw new ModelLimitError("authority_expired");

    let anonymous = false;

    // A group chat runs model work only while the account is in it, under the
    // groups' own allowances (kakaotalk-group-conversations design 5).
    const group = principal.type === "kakaotalk_group";
    if (group) {
      const [row] = await tx<{ left: boolean }[]>`select left_at is not null as left from app.kakaotalk_groups where id = ${principal.id} for share`;
      if (!row || row.left) throw new ModelLimitError("authority_expired");
    }

    if (principal.type === "requester_request") {
      const [request] = await tx<{ confirmed: boolean; open: boolean }[]>`
        select (r.closed_at is null and r.expires_at > now()) or r.state = 'booked' as open,
               r.contact_confirmed_email is not null or exists (
                 select 1 from app.requester_grants g
                 where g.request_id = r.id and g.kind = 'identity' and g.revoked_at is null
               ) as confirmed
        from app.requests r where r.id = ${principal.id} for share
      `;

      if (!request?.open) throw new ModelLimitError("authority_expired");
      anonymous = !request.confirmed;
    }

    if (sessionId) {
      const [session] = await tx<{ current_input_id: string | null; state: string }[]>`
        select state, current_input_id from app.agent_sessions where session_id = ${sessionId}
      `;

      if (session?.state !== "active" || session.current_input_id !== work.id) {
        throw new ModelLimitError("authority_expired");
      }
    }

    if (work.kind === "calendar_ocr" || work.kind === "note_classification") {
      const [attempts] = await tx<{ count: number }[]>`
        select count(*)::int as count from app.model_reservations
        where work_kind = ${work.kind} and work_id = ${work.id}
          and (${principal.type} <> 'host_account' or created_at >= now() - interval '24 hours')
      `;

      if (attempts!.count >= (work.kind === "calendar_ocr" ? limits.calendarOcrAttempts : limits.noteClassifierAttempts)) {
        throw new ModelLimitError("attempts_exhausted");
      }
    }

    const amount = attribution.reservationUsd ?? limits.attemptReservationUsd;

    const principalCap = group ? limits.groupPrincipalWindowUsd : anonymous ? limits.anonymousPrincipalWindowUsd : limits.principalWindowUsd;
    const [usage] = await tx<
      { anonymous_over: boolean; groups_over: boolean; principal_over: boolean; service_over: boolean; window_start: Date }[]
    >`
      with w as (select date_bin('24 hours', statement_timestamp(), timestamptz '2026-01-01 00:00:00+00') as start)
      select
        w.start as window_start,
        (select coalesce(sum(amount_usd), 0) from app.model_reservations
          where principal_type = ${principal.type} and principal_id = ${principal.id} and window_start = w.start)
          + ${amount}::numeric > ${principalCap}::numeric as principal_over,
        ${anonymous}::boolean and (select coalesce(sum(amount_usd), 0) from app.model_reservations
          where (anonymous or principal_type = 'public_intake') and window_start = w.start)
          + ${amount}::numeric > ${limits.anonymousWindowUsd}::numeric as anonymous_over,
        (select coalesce(sum(amount_usd), 0) from app.model_reservations where window_start = w.start)
          + ${amount}::numeric > ${limits.serviceWindowUsd}::numeric as service_over,
        ${group}::boolean and (select coalesce(sum(amount_usd), 0) from app.model_reservations
          where principal_type = 'kakaotalk_group' and window_start = w.start)
          + ${amount}::numeric > ${limits.groupsWindowUsd}::numeric as groups_over
      from w
    `;

    if (usage!.principal_over) {
      throw new ModelLimitError("principal_allowance");
    }

    if (usage!.anonymous_over) {
      throw new ModelLimitError("anonymous_allowance");
    }

    // Every group's spend together counts as a service limit of its own.
    if (usage!.service_over || usage!.groups_over) {
      throw new ModelLimitError("service_allowance");
    }

    const [reservation] = await tx<{ id: string }[]>`
      insert into app.model_reservations
        (work_kind, work_id, principal_type, principal_id, session_id, amount_usd, window_start, anonymous)
      values
        (${work.kind}, ${work.id}, ${principal.type}, ${principal.id}, ${sessionId},
         ${amount}::numeric, ${usage!.window_start}, ${anonymous})
      returning id
    `;

    return reservation!.id;
  });
}

// A screenshot is an explicit request-scoped provider attempt. Reserve before
// sending bytes so retries, failed calls and concurrent uploads share the same
// principal, anonymous and service allowance as other model work.
export async function reserveCalendarOcr(db: Database, requestId: string) {
  await reserve(db, {
    principal: { type: "requester_request", id: requestId },
    sessionId: null,
    work: { kind: "calendar_ocr", id: requestId },
  }, MODEL_LIMITS);
}

export async function reserveHostCalendarOcr(db: Database, hostAccountId: string) {
  await reserve(db, {
    principal: { type: "host_account", id: hostAccountId },
    sessionId: null,
    work: { kind: "calendar_ocr", id: hostAccountId },
  }, MODEL_LIMITS);
}

// Reserves before each classifier batch call and settles it to the usage the
// provider reports. The host's allowance and the service window apply as to any
// model work; a denial throws ModelLimitError before the call, so the batch
// stays unsure and nothing is freed.
export function limitNoteClassifier(
  model: NoteClassifierModel,
  hostAccountId: string,
  load: () => Database = database,
  limits: ModelLimits = MODEL_LIMITS,
): NoteClassifierModel {
  return async (items, options) => {
    const db = load();
    const reservationId = await reserve(db, {
      principal: { type: "host_account", id: hostAccountId },
      reservationUsd: limits.noteClassifierReservationUsd,
      sessionId: null,
      work: { kind: "note_classification", id: hostAccountId },
    }, limits);
    let reported: NoteClassifierUsage | null = null;
    try {
      return await model(items, { ...options, onUsage: (usage) => { reported = usage; } });
    } finally {
      const usage = reported as NoteClassifierUsage | null;
      if (usage) {
        await settleTokens(db, reservationId, usage.modelId, { cached: usage.cachedInputTokens, input: usage.inputTokens, output: usage.outputTokens });
      }
    }
  };
}

type Usage = Awaited<ReturnType<InnerModel["doGenerate"]>>["usage"];
type StreamPart = Awaited<ReturnType<InnerModel["doStream"]>>["stream"] extends ReadableStream<infer Part> ? Part : never;

// Settles a reservation to the call's actual cost: uncached input, cached input
// and output (reasoning included) tokens at the model's prices, rounded up to a
// whole millionth of a dollar. Usage the provider did not report, or a model
// without a listed price, leaves the reservation at its upper bound, and so does
// a failed update: an uncounted call is never cheaper than a charged one.
async function settle(db: Database, reservationId: string, modelId: string, usage: Usage | undefined) {
  const input = usage?.inputTokens.total;
  const output = usage?.outputTokens.total;

  if (input === undefined || output === undefined) return;
  await settleTokens(db, reservationId, modelId, {
    cached: usage?.inputTokens.cacheRead ?? 0,
    cacheWrite: usage?.inputTokens.cacheWrite ?? 0,
    input,
    output,
  });
}

async function settleTokens(
  db: Database,
  reservationId: string,
  modelId: string,
  tokens: { input: number; cached: number; cacheWrite?: number; output: number },
) {
  const price = modelPrice(modelId);
  const { input, output } = tokens;

  if (!price || !Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) return;

  const cached = Math.min(Math.max(tokens.cached, 0), input);
  // Written cache tokens are charged at the write price where the model has one;
  // the rest of the uncached input at the input price.
  const written = price.cacheWriteUsd ? Math.min(Math.max(tokens.cacheWrite ?? 0, 0), input - cached) : 0;

  try {
    // Tokens times USD per million tokens is millionths of a dollar.
    await db`
      update app.model_reservations
      set amount_usd = greatest(
        ceil(${input - cached - written}::numeric * ${price.inputUsd}::numeric
           + ${written}::numeric * ${price.cacheWriteUsd ?? price.inputUsd}::numeric
           + ${cached}::numeric * ${price.cachedInputUsd}::numeric
           + ${output}::numeric * ${price.outputUsd}::numeric),
        1
      ) / 1000000
      where id = ${reservationId}
    `;
  } catch {
    // The reservation stays charged in full.
  }
}

// The caller's options with the enforced limits applied over anything it asked for.
function enforce(params: CallOptions, outputCap: number, abortSignal: AbortSignal): CallOptions {
  const providerOptions = params.providerOptions ?? {};

  return {
    ...params,
    abortSignal,
    maxOutputTokens: Math.min(params.maxOutputTokens ?? outputCap, outputCap),
    providerOptions: {
      ...providerOptions,
      openai: { ...providerOptions.openai, serviceTier: "default", store: false },
    },
  };
}

function deadline(ms: number, controller: AbortController) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new ModelLimitError("deadline");
      controller.abort(error);
      reject(error);
    }, ms);
  });

  return { clear: () => clearTimeout(timer), expired };
}

// Errors the stream when no next chunk arrives within the idle deadline.
function withIdleDeadline<T>(stream: ReadableStream<T>, ms: number, controller: AbortController) {
  const reader = stream.getReader();

  return new ReadableStream<T>({
    cancel(reason) {
      controller.abort(reason);
      return reader.cancel(reason);
    },
    async pull(output) {
      const wait = deadline(ms, controller);

      try {
        const next = await Promise.race([reader.read(), wait.expired]);

        if (next.done) {
          output.close();
        } else {
          output.enqueue(next.value);
        }
      } catch (error) {
        reader.cancel(error).catch(() => {});
        output.error(error);
      } finally {
        wait.clear();
      }
    },
  });
}

// Settles when the stream's finish part passes; a stream cut short never
// finishes, so its reservation stays.
function settleOnFinish(stream: ReadableStream<StreamPart>, onFinish: (usage: Usage) => Promise<void>) {
  return stream.pipeThrough(
    new TransformStream<StreamPart, StreamPart>({
      async transform(part, output) {
        if (part.type === "finish") await onFinish(part.usage);
        output.enqueue(part);
      },
    }),
  );
}

export function modelLimitMiddleware(load: () => ModelLimitDependencies): LanguageModelMiddleware {
  async function prepare(params: CallOptions) {
    const deps = load();
    const limits: ModelLimits = { ...MODEL_LIMITS, ...deps.limits };

    checkInput(params, limits);
    const attribution = await attribute(deps.db, params, deps.ranking);
    const reservationId = await reserve(deps.db, attribution, limits);

    const controller = new AbortController();
    const signal = params.abortSignal ? AbortSignal.any([params.abortSignal, controller.signal]) : controller.signal;
    const outputCap = deps.ranking ? limits.rankingOutputTokens : limits.conversationOutputTokens;

    return {
      controller,
      limits,
      params: enforce(params, outputCap, signal),
      settle: (modelId: string, usage: Usage | undefined) => settle(deps.db, reservationId, modelId, usage),
    };
  }

  return {
    specificationVersion: "v4",
    wrapGenerate: async ({ model, params }) => {
      const call = await prepare(params);
      const wait = deadline(call.limits.generateTimeoutMs, call.controller);

      try {
        const result = await Promise.race([(model as InnerModel).doGenerate(call.params), wait.expired]);
        await call.settle(model.modelId, result.usage);
        return result;
      } finally {
        wait.clear();
      }
    },
    wrapStream: async ({ model, params }) => {
      const call = await prepare(params);
      const wait = deadline(call.limits.idleTimeoutMs, call.controller);

      try {
        const result = await Promise.race([(model as InnerModel).doStream(call.params), wait.expired]);
        const guarded = withIdleDeadline(result.stream, call.limits.idleTimeoutMs, call.controller);
        return { ...result, stream: settleOnFinish(guarded, (usage) => call.settle(model.modelId, usage)) };
      } finally {
        wait.clear();
      }
    },
  };
}

// Wraps a model so every provider call passes the limits. The provider and model
// ID stay the wrapped model's, so eve still adds OpenAI's safety identifier and
// prompt cache key.
export function limitModel(
  model: LanguageModel,
  load: () => ModelLimitDependencies = () => ({ db: database() }),
) {
  // A Gateway model ID string would bypass the provider and its prompt cache key.
  if (typeof model === "string") {
    throw new Error("limitModel needs a provider model instance, not a Gateway model ID.");
  }

  return wrapLanguageModel({ middleware: modelLimitMiddleware(load), model });
}

import { createHash } from "node:crypto";
import { GOOGLE_CALENDAR_SCOPES } from "../contracts/google-scopes";
import type { CalendarRef } from "../contracts/setup";
import type { Queryable } from "./database";
import { deploymentEnvironment } from "./deployment";
import { markGoogleGrantInvalid, readGoogleGrant } from "./provider-grants";
import type { TokenKey } from "./token-encryption";

// The host's Google Calendar, read by domain code from the stored grant (never an
// agent tool), after OpenInstinct's google-workspace client: a user-scoped client,
// minimal `fields`, and provider failures mapped to a few categories. It exchanges
// the sealed refresh token for an access token, then reads calendarList.list and
// events.list with a timeout per request and a page cap. A list still unfinished
// at its cap is reported as unavailable, never returned truncated: a partial event
// list would read as free time. Tokens are never logged. The same client reads a
// requester's calendars from their own grant (requester-calendar.ts).

export type CalendarAccessCategory = "calendar_not_connected" | "calendar_access_revoked" | "calendar_unavailable";

const CALENDAR_ACCESS_MESSAGES: Readonly<Record<CalendarAccessCategory, string>> = {
  calendar_not_connected: "Google Calendar is not connected.",
  calendar_access_revoked: "Google Calendar access was revoked.",
  calendar_unavailable: "Google Calendar could not be read right now.",
};

export class CalendarAccessError extends Error {
  readonly category: CalendarAccessCategory;
  // Google refused a read for its rate limits (429, or 403 rateLimitExceeded).
  readonly rateLimited: boolean;

  constructor(category: CalendarAccessCategory, options?: { cause?: unknown; rateLimited?: boolean }) {
    super(CALENDAR_ACCESS_MESSAGES[category], options);
    this.name = "CalendarAccessError";
    this.category = category;
    this.rateLimited = options?.rateLimited === true;
  }
}

// How long a read Google refused for its rate limits waits before its one retry.
const RATE_LIMIT_BACKOFF_MS = 400;

export const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_CALENDAR_API_URL = "https://www.googleapis.com/calendar/v3";
export const GOOGLE_REQUEST_TIMEOUT_MS = 10_000;

const PAGE_SIZE = 250;
const MAX_EVENT_PAGES = 8;
const MAX_CALENDAR_PAGES = 10;

// Reading calendars and events needs both Calendar scopes.
const REQUIRED_SCOPES = GOOGLE_CALENDAR_SCOPES;

export type GoogleCalendarConfig = {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly tokenUrl: string;
  readonly apiBaseUrl: string;
  readonly timeoutMs: number;
  readonly fetch?: typeof fetch;
  // Given, access tokens are kept here between clients, by a hash of the
  // refresh token, so a page that reads a calendar several times in a row
  // does not ask Google for a new one each time. In memory only.
  readonly accessCache?: Map<string, { token: string; expiresAt: number }>;
};

type Environment = Readonly<Record<string, string | undefined>>;

// GOOGLE_OAUTH_TOKEN_URL and GOOGLE_CALENDAR_API_URL point tests and local runs at
// a fake Google; production always talks to Google itself. Missing client
// credentials surface as calendar_unavailable when the client is used.
export function googleCalendarConfigFromEnvironment(env: Environment = process.env): GoogleCalendarConfig {
  const overridable = deploymentEnvironment(env) !== "production";

  return {
    apiBaseUrl: (overridable && env.GOOGLE_CALENDAR_API_URL?.trim()) || GOOGLE_CALENDAR_API_URL,
    clientId: env.GOOGLE_CLIENT_ID?.trim() ?? "",
    clientSecret: env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
    timeoutMs: GOOGLE_REQUEST_TIMEOUT_MS,
    tokenUrl: (overridable && env.GOOGLE_OAUTH_TOKEN_URL?.trim()) || GOOGLE_OAUTH_TOKEN_URL,
  };
}

export type CalendarListEntry = CalendarRef & { readonly timeZone: string | null };

type EventTime = { readonly dateTime?: string; readonly date?: string; readonly timeZone?: string };

// One event as analysis reads it. Attendee addresses stay in memory: evidence
// stores only counts derived from them.
export type CalendarEvent = {
  readonly id: string;
  readonly calendarId: string;
  readonly status: string;
  readonly summary: string | null;
  readonly start: EventTime;
  readonly end: EventTime;
  readonly transparency: string | null;
  readonly location: string | null;
  readonly hasConferenceLink: boolean;
  readonly attendees: readonly { readonly email: string; readonly self: boolean; readonly responseStatus: string | null }[];
  readonly updated: string | null;
  readonly recurringEventId: string | null;
  readonly iCalUID: string | null;
  // The description as Google returns it (it may hold HTML), present only when
  // listEvents was asked for it: the note review's week shows it to the host
  // (calendar-note-review design 7). Analysis never asks, so no description
  // reaches evidence or a model.
  readonly description?: string | null;
};

export type HostCalendar = {
  listCalendars(options?: {
    readonly signal?: AbortSignal;
  }): Promise<{ calendars: CalendarListEntry[]; primaryTimeZone: string | null }>;
  // maxPages: fewer pages than the default, for a read that may be left out;
  // retryLimited: a read Google refuses for its rate limits is tried once more
  // after a short wait.
  listEvents(
    calendarId: string,
    range: { readonly start: Date; readonly end: Date },
    options?: { readonly signal?: AbortSignal; readonly withDescription?: boolean; readonly maxPages?: number; readonly retryLimited?: boolean },
  ): Promise<CalendarEvent[]>;
  // One calendar list entry's allowed conference solution types (design decision
  // 11: hangoutsMeet means Google Meet can be created with the event).
  conferenceSolutionTypes(calendarId: string, options?: { readonly signal?: AbortSignal }): Promise<string[]>;
  // events.insert with the caller's event ID (host-review-and-booking design 5):
  // conferenceDataVersion=1 and sendUpdates=all. The outcome is classified, never
  // thrown, except a revoked grant (calendar_access_revoked); a network failure,
  // a timeout or a 5xx is "uncertain", since Google may have created the event.
  insertEvent(calendarId: string, event: Record<string, unknown>, options?: { readonly signal?: AbortSignal }): Promise<EventWriteOutcome>;
  // events.get by ID, for reconciliation.
  getEvent(calendarId: string, eventId: string, options?: { readonly signal?: AbortSignal }): Promise<EventReadOutcome>;
  // events.delete with sendUpdates=all (post-booking-changes design 3): Google
  // sends attendees its cancellation. The outcome is classified, never thrown,
  // except a revoked grant (calendar_access_revoked).
  deleteEvent(calendarId: string, eventId: string, options?: { readonly signal?: AbortSignal }): Promise<EventDeleteOutcome>;
  // events.patch of a booked event's time, place and details for a change after
  // booking (post-booking-changes design 5), with sendUpdates=all and
  // conferenceDataVersion=1. Patching the same body again is harmless, so an
  // uncertain outcome is retried. Classified, never thrown, except a revoked
  // grant (calendar_access_revoked).
  patchEvent(calendarId: string, eventId: string, body: Record<string, unknown>, options?: { readonly signal?: AbortSignal }): Promise<EventReplaceOutcome>;
  // events.patch of the event's transparency only (calendar-note-review design 4),
  // with sendUpdates=none: the calendar.events scope allows it, and for an event
  // the host was invited to only the host's copy changes. The outcome is
  // classified, never thrown, except a revoked grant (calendar_access_revoked).
  patchTransparency(
    calendarId: string,
    eventId: string,
    transparency: "transparent" | "opaque",
    options?: { readonly signal?: AbortSignal },
  ): Promise<EventPatchOutcome>;
};

export type EventReplaceOutcome =
  | { readonly outcome: "patched"; readonly event: CreatedEvent }
  // 404 or 410: the event is gone.
  | { readonly outcome: "absent" }
  // 400 or 403 (not a rate limit): Google refused the change.
  | { readonly outcome: "rejected"; readonly httpStatus: number }
  | { readonly outcome: "uncertain"; readonly httpStatus: number | null };

export type EventDeleteOutcome =
  // 2xx, or 404 and 410: the event is gone.
  | { readonly outcome: "deleted" }
  // 400 or 403 (not a rate limit): Google refused the deletion.
  | { readonly outcome: "rejected"; readonly httpStatus: number }
  // A network failure, a timeout, a rate limit or a 5xx: deleting again is harmless.
  | { readonly outcome: "uncertain"; readonly httpStatus: number | null };

export type EventPatchOutcome =
  // Google's updated time after the change, the decision's new fingerprint.
  | { readonly outcome: "patched"; readonly updated: string | null }
  // 400, 403, 404, 410: Google refused the change, or the event is gone.
  | { readonly outcome: "rejected"; readonly httpStatus: number }
  // A network failure, a timeout, a rate limit or a 5xx: the change may or may
  // not have landed. Setting one field again is harmless, so it is retried.
  | { readonly outcome: "uncertain"; readonly httpStatus: number | null };

// What Google returned for a created or read event: the evidence a receipt and
// the confirmation are built from.
export type CreatedEvent = {
  readonly id: string;
  readonly status: string;
  readonly iCalUID: string | null;
  readonly htmlLink: string | null;
  readonly joinUrl: string | null;
  readonly organizerEmail: string | null;
  readonly organizerName: string | null;
  // The event's start instant as Google holds it, when it is a timed event.
  // A write that found an existing event compares it with what it meant to
  // write (group-close.ts).
  readonly startAt?: string | null;
};

export type EventWriteOutcome =
  | { readonly outcome: "created"; readonly event: CreatedEvent }
  // 409: an event with this ID already exists.
  | { readonly outcome: "duplicate" }
  // 400, 403, 404: Google refused the write.
  | { readonly outcome: "rejected"; readonly httpStatus: number }
  | { readonly outcome: "uncertain"; readonly httpStatus: number | null };

export type EventReadOutcome =
  | { readonly outcome: "found"; readonly event: CreatedEvent }
  | { readonly outcome: "absent" }
  | { readonly outcome: "uncertain"; readonly httpStatus: number | null };

export type GoogleCalendarDependencies = {
  readonly db: Queryable;
  readonly tokenKeys: readonly TokenKey[];
  readonly config: GoogleCalendarConfig;
};

type RawCalendarListEntry = {
  id?: string;
  summary?: string;
  summaryOverride?: string;
  accessRole?: string;
  primary?: boolean;
  timeZone?: string;
};

type RawWrittenEvent = {
  id?: string;
  status?: string;
  iCalUID?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  organizer?: { email?: string; displayName?: string };
  start?: { dateTime?: string };
};

function toCreatedEvent(raw: RawWrittenEvent, fallbackId: string): CreatedEvent {
  const video = raw.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === "video")?.uri;

  return {
    htmlLink: raw.htmlLink ?? null,
    iCalUID: raw.iCalUID ?? null,
    id: raw.id ?? fallbackId,
    joinUrl: raw.hangoutLink ?? video ?? null,
    organizerEmail: raw.organizer?.email ?? null,
    organizerName: raw.organizer?.displayName ?? null,
    startAt: raw.start?.dateTime ?? null,
    status: raw.status ?? "confirmed",
  };
}

type RawEvent = {
  id?: string;
  status?: string;
  summary?: string;
  start?: EventTime;
  end?: EventTime;
  transparency?: string;
  location?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  attendees?: { email?: string; self?: boolean; responseStatus?: string; resource?: boolean }[];
  updated?: string;
  recurringEventId?: string;
  iCalUID?: string;
  description?: string;
};

const CALENDAR_LIST_FIELDS = "nextPageToken,items(id,summary,summaryOverride,accessRole,primary,timeZone)";
const EVENT_FIELDS =
  "nextPageToken,items(id,status,summary,start,end,transparency,location,hangoutLink," +
  "conferenceData(entryPoints(entryPointType)),attendees(email,self,responseStatus,resource)," +
  "updated,recurringEventId,iCalUID)";
// The same fields with the description, for the note review's week only.
const EVENT_FIELDS_WITH_DESCRIPTION = `${EVENT_FIELDS.slice(0, -1)},description)`;

// A location that is a meeting URL is a conference link, not a place.
const MEETING_URL = /https?:\/\/|meet\.google\.com|zoom\.us|teams\.microsoft\.com|webex\.com/i;

function toEvent(calendarId: string, raw: RawEvent, withDescription = false): CalendarEvent | null {
  if (!raw.id || !raw.start || !raw.end) return null;

  const location = raw.location?.trim() || null;
  const hasConferenceLink =
    Boolean(raw.hangoutLink) ||
    Boolean(raw.conferenceData?.entryPoints?.some((entry) => entry.entryPointType === "video")) ||
    (location !== null && MEETING_URL.test(location));

  return {
    attendees: (raw.attendees ?? [])
      .filter((attendee) => attendee.email && !attendee.resource)
      .map((attendee) => ({
        email: attendee.email!,
        responseStatus: attendee.responseStatus ?? null,
        self: attendee.self === true,
      })),
    calendarId,
    end: raw.end,
    hasConferenceLink,
    iCalUID: raw.iCalUID ?? null,
    id: raw.id,
    location,
    recurringEventId: raw.recurringEventId ?? null,
    start: raw.start,
    status: raw.status ?? "confirmed",
    summary: raw.summary ?? null,
    transparency: raw.transparency ?? null,
    updated: raw.updated ?? null,
    ...(withDescription ? { description: raw.description ?? null } : {}),
  };
}

async function readGrantState(db: Queryable, hostAccountId: string) {
  const [row] = await db<{ granted_scopes: string[]; invalidated: boolean }[]>`
    select granted_scopes, invalidated_at is not null as invalidated
    from app.provider_grants
    where host_account_id = ${hostAccountId}
  `;
  return row ?? null;
}

// Opens the host's calendar from the stored grant. It refuses with
// calendar_not_connected when there is no usable grant: no refresh token, an
// invalidated one, or the reading scopes not granted. The access token is fetched
// on first use and reused until it expires.
export async function openHostCalendar(deps: GoogleCalendarDependencies, hostAccountId: string): Promise<HostCalendar> {
  const state = await readGrantState(deps.db, hostAccountId);

  if (!state || state.invalidated || !REQUIRED_SCOPES.every((scope) => state.granted_scopes.includes(scope))) {
    throw new CalendarAccessError("calendar_not_connected");
  }

  const grant = await readGoogleGrant(deps.db, deps.tokenKeys, hostAccountId);

  if (!grant?.refreshToken) {
    throw new CalendarAccessError("calendar_not_connected");
  }

  return createGoogleCalendarClient(deps.config, grant.refreshToken, () => markGoogleGrantInvalid(deps.db, hostAccountId));
}

// A Calendar client over one refresh token. onInvalidGrant runs when Google
// rejects the token (invalid_grant), before calendar_access_revoked is thrown, so
// the caller can record that its grant is no longer usable.
export function createGoogleCalendarClient(
  config: GoogleCalendarConfig,
  refreshToken: string,
  onInvalidGrant: () => Promise<unknown>,
): HostCalendar {
  const fetcher = config.fetch ?? fetch;
  const cacheKey = config.accessCache ? createHash("sha256").update(refreshToken, "utf8").digest("hex") : null;
  let access: { token: string; expiresAt: number } | null = (cacheKey && config.accessCache?.get(cacheKey)) || null;
  // One refresh at a time: reads sent together wait for the same token.
  let refreshing: Promise<string> | null = null;
  // Drops the access token Google refused, here and in the shared cache, but
  // not a newer one another read has stored meanwhile.
  const forget = (refused: string) => {
    if (access?.token === refused) access = null;
    if (cacheKey && config.accessCache?.get(cacheKey)?.token === refused) config.accessCache.delete(cacheKey);
  };

  async function send(url: string, init: RequestInit, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(config.timeoutMs);

    try {
      return await fetcher(url, { ...init, signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
    } catch (error) {
      throw new CalendarAccessError("calendar_unavailable", { cause: error });
    }
  }

  async function accessToken(signal?: AbortSignal) {
    access ??= (cacheKey && config.accessCache?.get(cacheKey)) || null;
    if (access && access.expiresAt > Date.now()) return access.token;
    refreshing ??= refresh(signal).finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function refresh(signal?: AbortSignal) {

    if (!config.clientId || !config.clientSecret) {
      throw new CalendarAccessError("calendar_unavailable");
    }

    const response = await send(
      config.tokenUrl,
      {
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
        method: "POST",
      },
      signal,
    );
    const body = (await response.json().catch(() => null)) as
      | { access_token?: string; error?: string; expires_in?: number }
      | null;

    if (response.ok && body?.access_token) {
      // Refreshed a minute early, so a token never expires mid-request.
      access = { expiresAt: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000, token: body.access_token };
      if (cacheKey && config.accessCache) {
        if (config.accessCache.size >= 500) config.accessCache.clear();
        config.accessCache.set(cacheKey, access);
      }
      return access.token;
    }

    if (body?.error === "invalid_grant") {
      await onInvalidGrant();
      throw new CalendarAccessError("calendar_access_revoked");
    }

    throw new CalendarAccessError("calendar_unavailable");
  }

  async function getJson<T>(path: string, params: Record<string, string>, signal?: AbortSignal, options: { readonly retryLimited?: boolean } = {}): Promise<T> {
    const url = `${config.apiBaseUrl}${path}?${new URLSearchParams(params)}`;
    let refreshed = false;
    let retried = false;

    for (;;) {
      const token = await accessToken(signal);
      const response = await send(url, { headers: { authorization: `Bearer ${token}` } }, signal);

      if (response.ok) {
        try {
          return (await response.json()) as T;
        } catch (error) {
          throw new CalendarAccessError("calendar_unavailable", { cause: error });
        }
      }

      // An access token Google stopped accepting is refreshed once; a revoked grant
      // is reported by that refresh (invalid_grant), which also invalidates it, so
      // calendar_access_revoked always means the grant is marked invalid.
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        forget(token);
        continue;
      }

      const rateLimited = response.status === 429 || (response.status === 403 && (await limitedReason(response)));
      if (rateLimited && options.retryLimited && !retried) {
        retried = true;
        await pause(RATE_LIMIT_BACKOFF_MS + Math.floor(Math.random() * 200), signal);
        continue;
      }

      throw new CalendarAccessError("calendar_unavailable", { rateLimited });
    }
  }

  // Whether a 403 is Google's rate limit rather than a refusal of access.
  async function limitedReason(response: Response) {
    const refused = (await response.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
    return (refused?.error?.errors ?? []).some((entry) => entry.reason === "rateLimitExceeded" || entry.reason === "userRateLimitExceeded");
  }

  function pause(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(new CalendarAccessError("calendar_unavailable", { cause: signal.reason }));
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new CalendarAccessError("calendar_unavailable", { cause: signal.reason }));
        },
        { once: true },
      );
    });
  }

  // A write or read whose answer decides a booking: Google's status is
  // classified by the caller, a refused access token is refreshed once, and a
  // network failure or a timeout is reported as no response (null).
  async function exchange(url: string, init: RequestInit, signal?: AbortSignal) {
    for (let attempt = 0; ; attempt += 1) {
      const token = await accessToken(signal);
      let response: Response;

      try {
        response = await send(
          url,
          { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } },
          signal,
        );
      } catch {
        return null;
      }

      if (response.status === 401 && attempt === 0) {
        forget(token);
        continue;
      }

      return response;
    }
  }

  async function body<T>(response: Response) {
    try {
      return (await response.json()) as T;
    } catch {
      return null;
    }
  }

  return {
    async insertEvent(calendarId, event, options) {
      const url = `${config.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events?${new URLSearchParams({
        conferenceDataVersion: "1",
        sendUpdates: "all",
      })}`;
      const response = await exchange(
        url,
        { body: JSON.stringify(event), headers: { "content-type": "application/json" }, method: "POST" },
        options?.signal,
      );

      if (!response) return { httpStatus: null, outcome: "uncertain" };
      if (response.status === 409) return { outcome: "duplicate" };
      if (response.status === 400 || response.status === 403 || response.status === 404) {
        return { httpStatus: response.status, outcome: "rejected" };
      }
      if (!response.ok) return { httpStatus: response.status, outcome: "uncertain" };

      const written = await body<RawWrittenEvent>(response);
      // A lost body after a 2xx: the event exists, but its evidence must be read.
      if (!written) return { httpStatus: response.status, outcome: "uncertain" };
      return { event: toCreatedEvent(written, String(event.id ?? "")), outcome: "created" };
    },

    async getEvent(calendarId, eventId, options) {
      const url = `${config.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
      const response = await exchange(url, { method: "GET" }, options?.signal);

      if (!response) return { httpStatus: null, outcome: "uncertain" };
      if (response.status === 404 || response.status === 410) return { outcome: "absent" };
      if (!response.ok) return { httpStatus: response.status, outcome: "uncertain" };

      const read = await body<RawWrittenEvent>(response);
      if (!read) return { httpStatus: response.status, outcome: "uncertain" };
      return { event: toCreatedEvent(read, eventId), outcome: "found" };
    },

    async patchEvent(calendarId, eventId, event, options) {
      const url = `${config.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?${new URLSearchParams({
        conferenceDataVersion: "1",
        sendUpdates: "all",
      })}`;
      const response = await exchange(
        url,
        { body: JSON.stringify(event), headers: { "content-type": "application/json" }, method: "PATCH" },
        options?.signal,
      );

      if (!response) return { httpStatus: null, outcome: "uncertain" };
      if (response.status === 404 || response.status === 410) return { outcome: "absent" };
      if (response.status === 403) {
        const refusal = await body<{ error?: { errors?: { reason?: string }[] } }>(response);
        const reason = refusal?.error?.errors?.[0]?.reason ?? "";
        return /rateLimitExceeded/i.test(reason) ? { httpStatus: 403, outcome: "uncertain" } : { httpStatus: 403, outcome: "rejected" };
      }
      if (response.status === 400) return { httpStatus: 400, outcome: "rejected" };
      if (!response.ok) return { httpStatus: response.status, outcome: "uncertain" };

      const written = await body<RawWrittenEvent>(response);
      if (!written) return { httpStatus: response.status, outcome: "uncertain" };
      return { event: toCreatedEvent(written, eventId), outcome: "patched" };
    },

    async deleteEvent(calendarId, eventId, options) {
      const url = `${config.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?${new URLSearchParams({
        sendUpdates: "all",
      })}`;
      const response = await exchange(url, { method: "DELETE" }, options?.signal);

      if (!response) return { httpStatus: null, outcome: "uncertain" };
      if (response.ok || response.status === 404 || response.status === 410) return { outcome: "deleted" };
      if (response.status === 403) {
        const refusal = await body<{ error?: { errors?: { reason?: string }[] } }>(response);
        const reason = refusal?.error?.errors?.[0]?.reason ?? "";
        return /rateLimitExceeded/i.test(reason) ? { httpStatus: 403, outcome: "uncertain" } : { httpStatus: 403, outcome: "rejected" };
      }
      if (response.status === 400) return { httpStatus: 400, outcome: "rejected" };
      return { httpStatus: response.status, outcome: "uncertain" };
    },

    async patchTransparency(calendarId, eventId, transparency, options) {
      const url = `${config.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?${new URLSearchParams({
        fields: "id,updated,transparency",
        sendUpdates: "none",
      })}`;
      const response = await exchange(
        url,
        { body: JSON.stringify({ transparency }), headers: { "content-type": "application/json" }, method: "PATCH" },
        options?.signal,
      );

      if (!response) return { httpStatus: null, outcome: "uncertain" };
      if (response.status === 403) {
        // Google reports its rate limits as 403 too; those pass and are retried.
        const refusal = await body<{ error?: { errors?: { reason?: string }[] } }>(response);
        const reason = refusal?.error?.errors?.[0]?.reason ?? "";
        return /rateLimitExceeded/i.test(reason) ? { httpStatus: 403, outcome: "uncertain" } : { httpStatus: 403, outcome: "rejected" };
      }
      if ([400, 404, 410].includes(response.status)) return { httpStatus: response.status, outcome: "rejected" };
      if (!response.ok) return { httpStatus: response.status, outcome: "uncertain" };

      const patched = await body<{ updated?: string }>(response);
      return { outcome: "patched", updated: typeof patched?.updated === "string" ? patched.updated : null };
    },

    async listCalendars(options) {
      const calendars: CalendarListEntry[] = [];
      let pageToken: string | undefined;

      for (let page = 0; page < MAX_CALENDAR_PAGES; page += 1) {
        const body = await getJson<{ items?: RawCalendarListEntry[]; nextPageToken?: string }>(
          "/users/me/calendarList",
          {
            fields: CALENDAR_LIST_FIELDS,
            maxResults: String(PAGE_SIZE),
            ...(pageToken ? { pageToken } : {}),
          },
          options?.signal,
        );

        for (const item of body.items ?? []) {
          if (!item.id || !item.accessRole) continue;
          calendars.push({
            accessRole: item.accessRole,
            id: item.id,
            summary: item.summaryOverride || item.summary || item.id,
            timeZone: item.timeZone ?? null,
            ...(item.primary ? { primary: true } : {}),
          });
        }

        pageToken = body.nextPageToken;
        if (!pageToken) break;
      }

      if (pageToken) throw new CalendarAccessError("calendar_unavailable");

      return { calendars, primaryTimeZone: calendars.find((calendar) => calendar.primary)?.timeZone ?? null };
    },

    async listEvents(calendarId, range, options) {
      const events: CalendarEvent[] = [];
      let pageToken: string | undefined;

      for (let page = 0; page < Math.min(options?.maxPages ?? MAX_EVENT_PAGES, MAX_EVENT_PAGES); page += 1) {
        const body = await getJson<{ items?: RawEvent[]; nextPageToken?: string }>(
          `/calendars/${encodeURIComponent(calendarId)}/events`,
          {
            fields: options?.withDescription ? EVENT_FIELDS_WITH_DESCRIPTION : EVENT_FIELDS,
            maxResults: String(PAGE_SIZE),
            orderBy: "startTime",
            singleEvents: "true",
            timeMax: range.end.toISOString(),
            timeMin: range.start.toISOString(),
            ...(pageToken ? { pageToken } : {}),
          },
          options?.signal,
          { retryLimited: options?.retryLimited },
        );

        for (const item of body.items ?? []) {
          const event = toEvent(calendarId, item, options?.withDescription);
          if (event) events.push(event);
        }

        pageToken = body.nextPageToken;
        if (!pageToken) break;
      }

      if (pageToken) throw new CalendarAccessError("calendar_unavailable");

      return events;
    },

    async conferenceSolutionTypes(calendarId, options) {
      const body = await getJson<{ conferenceProperties?: { allowedConferenceSolutionTypes?: string[] } }>(
        `/users/me/calendarList/${encodeURIComponent(calendarId)}`,
        { fields: "conferenceProperties(allowedConferenceSolutionTypes)" },
        options?.signal,
      );

      return body.conferenceProperties?.allowedConferenceSolutionTypes ?? [];
    },
  };
}

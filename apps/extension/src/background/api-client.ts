import {
  API_ROUTES,
  CLIENT_VERSION,
  type CreateProfileRequest,
  type CreateProfileResponse,
  HEADER_CLIENT_VERSION,
  HEADER_DEVICE_ID,
  HEADER_USER_ID,
  type HealthResponse,
  type MeResponse,
  type ProblemDetails,
  type ProfilesResponse,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  REQUEST_TIMEOUT_MS,
} from "@wn/shared";

export type ApiErrorKind = "offline" | "http" | "cursorExpired" | "notFound";

export class ApiError extends Error {
  constructor(
    public kind: ApiErrorKind,
    message: string,
    public status = 0,
    public problem?: ProblemDetails,
  ) {
    super(message);
  }
}

export interface ApiConfig {
  serverUrl: string;
  userId: string;
  deviceId: string;
}

/** The sync transport used by the engine; replaced by a fake in tests. */
export interface SyncApi {
  push(req: PushRequest): Promise<PushResponse>;
  /** Only notes of `profile`; the cursor stays user-global. */
  pull(since: number, limit: number, profile: string): Promise<PullResponse>;
}

export const baseUrl = (serverUrl: string): string => serverUrl.replace(/\/+$/, "");

async function parseProblem(res: Response): Promise<ProblemDetails | undefined> {
  try {
    return (await res.json()) as ProblemDetails;
  } catch {
    return undefined;
  }
}

async function request<T>(
  cfg: ApiConfig,
  path: string,
  init: RequestInit = {},
  auth = true,
): Promise<T> {
  // Only declare a JSON body when there is one: FastEndpoints tries to parse a JSON body on GETs
  // that carry Content-Type: application/json and answers 400 when it is empty.
  const headers: Record<string, string> =
    init.body != null ? { "Content-Type": "application/json" } : {};
  if (auth) {
    headers[HEADER_USER_ID] = cfg.userId;
    headers[HEADER_DEVICE_ID] = cfg.deviceId;
    headers[HEADER_CLIENT_VERSION] = CLIENT_VERSION;
  }
  let res: Response;
  try {
    res = await fetch(baseUrl(cfg.serverUrl) + path, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    throw new ApiError("offline", e instanceof Error ? e.message : "Network error");
  }
  if (res.ok) return (await res.json()) as T;
  const problem = await parseProblem(res);
  if (res.status === 410) throw new ApiError("cursorExpired", "Sync cursor expired", 410, problem);
  if (res.status === 404) throw new ApiError("notFound", "Not found", 404, problem);
  const reason = problem?.errors?.[0]?.reason ?? problem?.title;
  if (res.status >= 500)
    throw new ApiError("http", `Server error ${res.status}`, res.status, problem);
  throw new ApiError("http", reason ?? `Request failed (${res.status})`, res.status, problem);
}

export function createSyncApi(cfg: ApiConfig): SyncApi {
  return {
    push: (req) =>
      request<PushResponse>(cfg, API_ROUTES.syncPush, {
        method: "POST",
        body: JSON.stringify(req),
      }),
    pull: (since, limit, profile) =>
      request<PullResponse>(
        cfg,
        `${API_ROUTES.syncPull}?since=${since}&limit=${limit}&profile=${encodeURIComponent(profile)}`,
      ),
  };
}

/** GET /api/profiles: the user's profiles with note counts ("default" is always listed). */
export function listProfiles(cfg: ApiConfig): Promise<ProfilesResponse> {
  return request<ProfilesResponse>(cfg, API_ROUTES.profiles);
}

/** POST /api/profiles (idempotent); `name` must already be normalized. */
export function createProfile(cfg: ApiConfig, name: string): Promise<CreateProfileResponse> {
  const body: CreateProfileRequest = { name };
  return request<CreateProfileResponse>(cfg, API_ROUTES.profiles, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface TestResult {
  ok: boolean;
  latencyMs?: number;
  serverVersion?: string;
  userKnown?: boolean;
  error?: string;
}

/** "Test connection": health first (no header), then /api/me for the ID. */
export async function testConnection(cfg: ApiConfig): Promise<TestResult> {
  const t0 = performance.now();
  try {
    const health = await request<HealthResponse>(cfg, API_ROUTES.health, {}, false);
    const latencyMs = Math.round(performance.now() - t0);
    if (!health || typeof health.version !== "string") {
      return {
        ok: false,
        error: "The server answered, but it does not look like a Website Notes server.",
      };
    }
    let userKnown = false;
    try {
      await request<MeResponse>(cfg, API_ROUTES.me);
      userKnown = true;
    } catch (e) {
      if (!(e instanceof ApiError && e.kind === "notFound")) {
        if (e instanceof ApiError && e.status === 400) {
          return { ok: false, error: "The server rejected this ID." };
        }
        throw e;
      }
    }
    return { ok: true, latencyMs, serverVersion: health.version, userKnown };
  } catch (e) {
    if (e instanceof ApiError && e.kind === "offline") {
      return {
        ok: false,
        error: "Could not reach the server. Check the address and your connection.",
      };
    }
    if (e instanceof SyntaxError) {
      return {
        ok: false,
        error: "The server answered, but it does not look like a Website Notes server.",
      };
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

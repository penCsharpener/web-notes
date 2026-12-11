import { API_BASE, HEADER_USER_ID, type ProblemDetails } from "@wn/shared";

export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails | null;
  constructor(status: number, problem: ProblemDetails | null, message?: string) {
    super(message ?? problem?.title ?? `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }
  /** True when the server could not be reached at all. */
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export type QueryValue = string | number | boolean | null | undefined | readonly string[];
export type QueryParams = URLSearchParams | Record<string, QueryValue>;

function toSearch(params: QueryParams | undefined): string {
  if (!params) return "";
  let sp: URLSearchParams;
  if (params instanceof URLSearchParams) sp = params;
  else {
    sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === "") continue;
      if (Array.isArray(v)) for (const item of v) sp.append(k, item);
      else sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export interface GetOptions {
  userId: string;
  params?: QueryParams;
  signal?: AbortSignal;
  /** Test hook. Defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

function toUrl(path: string, params?: QueryParams): string {
  return `${path.startsWith("/") ? path : `${API_BASE}/${path}`}${toSearch(params)}`;
}

async function send<T>(url: string, init: RequestInit, fetchImpl?: typeof fetch): Promise<T> {
  const doFetch = fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(url, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, null, "Could not reach the server.");
  }
  if (!res.ok) {
    let problem: ProblemDetails | null = null;
    try {
      problem = (await res.json()) as ProblemDetails;
    } catch {
      /* body is not JSON (e.g. a proxy error page) */
    }
    throw new ApiError(res.status, problem);
  }
  return (await res.json()) as T;
}

/** GET <base>/<path> with the X-User-Id header. Throws ApiError (status 0 = network failure). */
export function apiGet<T>(path: string, opts: GetOptions): Promise<T> {
  return send<T>(
    toUrl(path, opts.params),
    {
      headers: { Accept: "application/json", [HEADER_USER_ID]: opts.userId },
      signal: opts.signal,
    },
    opts.fetchImpl,
  );
}

export type PostOptions = Omit<GetOptions, "params">;

/** POST a JSON body to <base>/<path> with the X-User-Id header. Same errors as apiGet. */
export function apiPost<T>(path: string, body: unknown, opts: PostOptions): Promise<T> {
  return send<T>(
    toUrl(path),
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        [HEADER_USER_ID]: opts.userId,
      },
      body: JSON.stringify(body),
      signal: opts.signal,
    },
    opts.fetchImpl,
  );
}

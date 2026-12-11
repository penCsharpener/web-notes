import { describe, expect, test } from "bun:test";
import { ApiError, apiGet, apiPost } from "./client";

const USER = "3f2b9c1e-7a4d-4e21-9b8f-5c0a1d2e3f4a";

function fakeFetch(res: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return res();
  }) as unknown as typeof fetch;
  return { impl, calls };
}

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected the request to fail");
}

describe("apiGet", () => {
  test("sends X-User-Id, relative /api URL and repeated query params", async () => {
    const { impl, calls } = fakeFetch(() => Response.json({ items: [] }));
    const params = new URLSearchParams();
    params.append("tags", "a");
    params.append("tags", "b");
    params.set("expiry", "all");
    await apiGet("/api/notes", { userId: USER, params, fetchImpl: impl });
    expect(calls[0]?.url).toBe("/api/notes?tags=a&tags=b&expiry=all");
    const headers = (calls[0]?.init.headers ?? {}) as Record<string, string>;
    expect(headers["X-User-Id"]).toBe(USER);
  });

  test("object params skip empty values and expand arrays", async () => {
    const { impl, calls } = fakeFetch(() => Response.json({}));
    await apiGet("/api/notes", {
      userId: USER,
      params: { q: "", page: 2, tags: ["x", "y"], todo: undefined, includeSubdomains: false },
      fetchImpl: impl,
    });
    expect(calls[0]?.url).toBe("/api/notes?page=2&tags=x&tags=y&includeSubdomains=false");
  });

  test("throws ApiError with the problem body on 404", async () => {
    const { impl } = fakeFetch(() =>
      Response.json({ status: 404, title: "Not Found" }, { status: 404 }),
    );
    const err = await failure(apiGet("/api/me", { userId: USER, fetchImpl: impl }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(404);
    expect(err.problem?.title).toBe("Not Found");
    expect(err.isNetwork).toBe(false);
  });

  test("non-JSON error bodies still give an ApiError", async () => {
    const { impl } = fakeFetch(() => new Response("<html>bad gateway</html>", { status: 502 }));
    const err = await failure(apiGet("/api/me", { userId: USER, fetchImpl: impl }));
    expect(err.status).toBe(502);
    expect(err.problem).toBeNull();
  });

  test("network failures become ApiError status 0", async () => {
    const { impl } = fakeFetch(() => {
      throw new TypeError("Failed to fetch");
    });
    const err = await failure(apiGet("/api/me", { userId: USER, fetchImpl: impl }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.isNetwork).toBe(true);
  });
});

describe("apiPost", () => {
  test("sends a JSON body with method, content type and X-User-Id", async () => {
    const { impl, calls } = fakeFetch(() => Response.json({ results: [] }));
    const res = await apiPost<{ results: unknown[] }>(
      "/api/sync/push",
      { deviceId: "reader-x", notes: [] },
      { userId: USER, fetchImpl: impl },
    );
    expect(res.results).toEqual([]);
    expect(calls[0]?.url).toBe("/api/sync/push");
    expect(calls[0]?.init.method).toBe("POST");
    const headers = (calls[0]?.init.headers ?? {}) as Record<string, string>;
    expect(headers["X-User-Id"]).toBe(USER);
    expect(headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ deviceId: "reader-x", notes: [] });
  });

  test("throws ApiError with the problem body on 400", async () => {
    const { impl } = fakeFetch(() =>
      Response.json({ status: 400, title: "Bad Request" }, { status: 400 }),
    );
    const err = await failure(apiPost("/api/sync/push", {}, { userId: USER, fetchImpl: impl }));
    expect(err.status).toBe(400);
    expect(err.problem?.title).toBe("Bad Request");
  });

  test("network failures become ApiError status 0", async () => {
    const { impl } = fakeFetch(() => {
      throw new TypeError("Failed to fetch");
    });
    const err = await failure(apiPost("/api/sync/push", {}, { userId: USER, fetchImpl: impl }));
    expect(err.isNetwork).toBe(true);
  });
});

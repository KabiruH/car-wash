// lib/api.ts

/**
 * Thin fetch wrapper. Every API route in this app returns either a
 * JSON body or { error: string }, so error handling belongs in one
 * place rather than repeated in every component.
 */

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

async function request<T>(
  path: string,
  init?: RequestInit & { json?: unknown }
): Promise<T> {
  const { json, ...rest } = init ?? {};

  let response: Response;

  try {
    response = await fetch(path, {
      ...rest,
      headers: {
        ...(json ? { "Content-Type": "application/json" } : {}),
        ...rest.headers,
      },
      body: json ? JSON.stringify(json) : rest.body,
    });
  } catch {
    // Network-level failure: no signal at the wash bay is common
    throw new ApiError("No connection. Check your network and try again.", 0);
  }

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new ApiError(
      data?.error ?? "Something went wrong",
      response.status,
      data
    );
  }

  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, json?: unknown) =>
    request<T>(path, { method: "POST", json }),
  patch: <T>(path: string, json?: unknown) =>
    request<T>(path, { method: "PATCH", json }),
  put: <T>(path: string, json?: unknown) =>
    request<T>(path, { method: "PUT", json }),
  del: <T>(path: string, json?: unknown) =>
    request<T>(path, { method: "DELETE", json }),
};
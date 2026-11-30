import { getCustomApiKey } from "@/lib/storage";

export class ClientApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const customKey = getCustomApiKey();
  const headers = new Headers(init?.headers);
  if (customKey) {
    headers.set("x-yt-api-key", customKey);
  }
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, { ...init, headers });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = data as { error?: string; code?: string };
    throw new ClientApiError(
      err.error || `Request failed (${response.status})`,
      response.status,
      err.code || "API_ERROR"
    );
  }

  return data as T;
}

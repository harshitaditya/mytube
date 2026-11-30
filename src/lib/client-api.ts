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

export async function apiFetch<T>(url: string): Promise<T> {
  const customKey = getCustomApiKey();
  const headers: HeadersInit = {};
  if (customKey) {
    headers["x-yt-api-key"] = customKey;
  }

  const response = await fetch(url, { headers });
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

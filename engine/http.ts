// Small fetch wrapper: timeout + JSON. Errors are thrown, never swallowed into fake data.

export class ApiError extends Error {
  constructor(public service: string, public status: number, message: string) {
    super(`${service} ${status}: ${message}`);
  }
}

export async function fetchJson<T = any>(service: string, url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  if (!res.ok) throw new ApiError(service, res.status, text.slice(0, 200));
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(service, res.status, `invalid JSON: ${text.slice(0, 100)}`);
  }
}

/** Runs `fn` over `items` with at most `limit` in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

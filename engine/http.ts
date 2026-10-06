// Small fetch wrapper: timeout + JSON. Errors are thrown, never swallowed into fake data.

export class ApiError extends Error {
  constructor(public service: string, public status: number, message: string) {
    super(`${service} ${status}: ${message}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * How long to wait before trying again, in ms, or null to give up now.
 *
 * ReccoBeats answers a burst with 429 and says how long to wait ("retry after 4 seconds"), which is
 * worth honouring: growing one artist fans out into a dozen catalog lookups, and throwing the whole
 * grow away over a four-second pause lost 157 tracks' worth of work and spent the calls anyway.
 * Only 429 and the 5xx family are retried - any other 4xx means the request itself is wrong and
 * repeating it just burns quota. Deezer's own quota refusals arrive as HTTP 200 with an error body
 * and are handled by its 15-minute cooldown instead, so they never reach this.
 */
function retryDelayMs(status: number, body: string, attempt: number): number | null {
  if (attempt >= 3) return null;
  if (status === 429) {
    const says = body.match(/retry after (\d+)\s*second/i);
    // A second of headroom on top of what they ask for, capped so nothing hangs for a minute.
    const asked = says ? (Number(says[1]) + 1) * 1000 : 0;
    return Math.min(Math.max(asked, 2000 * 2 ** attempt), 15000);
  }
  if (status >= 500 && status < 600) return 1000 * 2 ** attempt;
  return null;
}

export async function fetchJson<T = any>(service: string, url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    if (!res.ok) {
      const wait = retryDelayMs(res.status, text, attempt);
      if (wait === null) throw new ApiError(service, res.status, text.slice(0, 200));
      await sleep(wait);
      continue;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError(service, res.status, `invalid JSON: ${text.slice(0, 100)}`);
    }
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

export interface SafeJsonResult<T = Record<string, any>> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

const DEFAULT_BUSY_ERROR = 'Service is temporarily busy. Please try again in a moment.';

function sanitizeUserError(msg: string | null | undefined, fallback = DEFAULT_BUSY_ERROR): string {
  if (!msg || typeof msg !== 'string') return fallback;
  const trimmed = msg.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('unexpected token') ||
    lower.includes('is not valid json') ||
    lower.includes('the page could not be found') ||
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    lower.includes('api_key') ||
    lower.includes('quota') ||
    lower.includes('econnrefused') ||
    lower.includes('fetch failed')
  ) {
    return fallback;
  }
  return trimmed;
}

export function tryParseJson<T = unknown>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return null;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export async function safeReadJson<T = Record<string, any>>(res: Response): Promise<T | null> {
  try {
    const raw = await res.text();
    return tryParseJson<T>(raw);
  } catch {
    return null;
  }
}

function isLocalApiRequest(input: RequestInfo | URL): boolean {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
  return url.startsWith('/api/') || url.includes('/api/');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function safeFetchJson<T = Record<string, any>>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeJsonResult<T>> {
  const canRetry = isLocalApiRequest(input);
  const maxAttempts = canRetry ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(input, init);
      const raw = await res.text();
      const parsed = tryParseJson<T>(raw);

      if (res.status === 429 && attempt < maxAttempts) {
        await delay(700);
        continue;
      }

      if (parsed !== null) {
        const rawErr =
          parsed && typeof parsed === 'object' && 'error' in (parsed as Record<string, unknown>)
            ? String((parsed as Record<string, unknown>).error ?? '')
            : null;
        return {
          ok: res.ok,
          status: res.status,
          data: parsed,
          error: res.ok ? null : sanitizeUserError(rawErr, 'Unable to complete request right now.'),
        };
      }

      const isTransientGatewayStatus =
        res.status === 404 ||
        res.status === 429 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504 ||
        res.status === 0;

      if (attempt < maxAttempts && isTransientGatewayStatus) {
        await delay(450);
        continue;
      }

      return {
        ok: false,
        status: res.status || 503,
        data: null,
        error: DEFAULT_BUSY_ERROR,
      };
    } catch {
      if (attempt < maxAttempts) {
        await delay(450);
        continue;
      }
      return {
        ok: false,
        status: 0,
        data: null,
        error: 'Unable to connect right now. Please try again in a moment.',
      };
    }
  }

  return {
    ok: false,
    status: 503,
    data: null,
    error: DEFAULT_BUSY_ERROR,
  };
}

import type { AppState } from '../shared/types.ts';

export class ApiError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export async function api<T = AppState>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new ApiError('No connection, so that was not saved. Check your network and try again.', 0); }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ApiError(data?.error ?? 'The server did not respond properly. Try again.', res.status);
  return data as T;
}

import type {
  ApiError,
  AppInfo,
  EndResponse,
  RetryResponse,
  StartResponse,
  StepOut,
  TurnRequest,
  TurnResponse,
} from '../shared/api.ts';

import type { ScenarioId } from '../shared/scenarios.ts';

export class RequestError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function send<T>(method: string, path: string, sessionId?: string, body?: unknown) {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(sessionId && { Authorization: `Bearer ${sessionId}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(130_000),
    });
  } catch {
    throw new RequestError('offline', "Can't reach the simulator. Check your connection.");
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (data as ApiError | null)?.error;
    throw new RequestError(
      error?.code ?? 'unknown',
      error?.message ?? 'Something went wrong. Please try again.',
    );
  }
  return data as T;
}

export const api = {
  info: () => send<AppInfo>('GET', '/api/info'),
  start: (accessCode?: string, scenario?: ScenarioId) =>
    send<StartResponse>('POST', '/api/session', undefined, {
      ...(accessCode && { accessCode }),
      ...(scenario && { scenario }),
    }),
  turn: (id: string, turn: TurnRequest) =>
    send<TurnResponse>('POST', '/api/session/turn', id, turn),
  pause: (id: string) => send<StepOut>('POST', '/api/session/pause', id),
  resume: (id: string) => send<{ ok: true }>('POST', '/api/session/resume', id),
  retry: (id: string, turn: number) =>
    send<RetryResponse>('POST', '/api/session/retry', id, { turn }),
  end: (id: string) => send<EndResponse>('POST', '/api/session/end', id),
};

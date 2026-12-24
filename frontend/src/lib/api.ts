import type { Localized, Score } from './score';

/** Talks to the program on this computer. Every failure is an ApiError with a code the page can translate. */
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export interface Draft {
  id: string;
  title: Localized;
  length: number;
  notes: number;
  sample: boolean;
}

export type Step = 'queued' | 'install' | 'download' | 'audio' | 'stems' | 'notes' | 'fingering' | 'export' | 'done' | 'error';

export interface Job {
  id: string;
  state: 'queued' | 'running' | 'done' | 'error';
  step: Step;
  progress: number | null;
  score: string | null;
  error: string | null;
  detail: string | null;
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError('offline');
  }
  if (r.ok) return r;
  const body = (await r.json().catch(() => null)) as { detail?: unknown } | null;
  throw new ApiError(typeof body?.detail === 'string' ? body.detail : r.status >= 500 ? 'offline' : String(r.status));
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const api = {
  status: () => call('/status').then((r) => r.json() as Promise<{ transcriber: { installed: boolean; stems: boolean } }>),
  drafts: () => call('/scores').then((r) => r.json() as Promise<Draft[]>),
  open: (id: string) => call(`/scores/${encodeURIComponent(id)}`).then((r) => r.json() as Promise<{ score: Score; audio: boolean }>),
  save: (score: Score) => call(`/scores/${encodeURIComponent(score.id)}`, json('PUT', score)),
  remove: (id: string) => call(`/scores/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  audioUrl: (id: string) => `/api/scores/${encodeURIComponent(id)}/audio`,
  export: (kind: 'midi' | 'ascii', score: Score) => call(`/export/${kind}`, json('POST', score)).then((r) => r.blob()),
  refinger: (score: Score, near: number | null) => call(`/refinger${near === null ? '' : `?near=${near}`}`, json('POST', score)).then((r) => r.json() as Promise<Score>),
  fromYouTube: (clip: { url: string; from: number; to: number; stems: boolean }) => call('/jobs', json('POST', clip)).then((r) => r.json() as Promise<Job>),
  fromFile: (file: File, clip: { from: number; to: number; stems: boolean }) =>
    call(`/jobs/file?${new URLSearchParams({ name: file.name, start: String(clip.from), end: String(clip.to), stems: String(clip.stems) })}`, { method: 'POST', body: file }).then((r) => r.json() as Promise<Job>),
  job: (id: string) => call(`/jobs/${id}`).then((r) => r.json() as Promise<Job>),
};

/** Follows a job until it ends. If the socket breaks it asks again every second. Returns a function that stops. */
export function watchJob(id: string, onChange: (job: Job) => void, onLost: () => void): () => void {
  let over = false;
  let timer = 0;
  const heard = (job: Job) => {
    if (over) return;
    if (job.state === 'done' || job.state === 'error') over = true;
    onChange(job);
  };
  const ask = () => {
    if (over) return;
    api.job(id).then(heard, () => {
      if (!over) onLost();
      over = true;
    });
    timer = window.setTimeout(ask, 1000);
  };
  const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/jobs/${id}/events`);
  socket.onmessage = (e: MessageEvent<string>) => heard(JSON.parse(e.data) as Job);
  socket.onclose = ask;
  return () => {
    over = true;
    clearTimeout(timer);
    socket.close();
  };
}

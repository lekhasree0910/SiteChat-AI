import type {
  ConversationDetail,
  ConversationSummary,
  CrawlProgressSnapshot,
  HealthStatus,
  Site,
  SiteCreateRequest,
  SiteListResponse,
  SiteReindexRequest,
  SourceCitation,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(
      'Unable to reach the SiteChat AI backend. Ensure the FastAPI server is running.',
      0,
      'NETWORK_ERROR'
    );
  }

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    let code: string | undefined;
    try {
      const data = await response.json();
      if (data && typeof data.detail === 'string') {
        detail = data.detail;
      } else if (data && Array.isArray(data.detail) && data.detail[0]?.msg) {
        detail = data.detail[0].msg;
      }
      if (data && typeof data.code === 'string') {
        code = data.code;
      }
    } catch {
      // Keep default error message
    }
    throw new ApiError(detail, response.status, code);
  }

  return (await response.json()) as T;
}

export async function getHealth(): Promise<HealthStatus> {
  return request<HealthStatus>('/api/health');
}

export async function listSites(): Promise<SiteListResponse> {
  return request<SiteListResponse>('/api/sites');
}

export async function getSite(siteId: string): Promise<Site> {
  return request<Site>(`/api/sites/${encodeURIComponent(siteId)}`);
}

export async function createSite(payload: SiteCreateRequest): Promise<Site> {
  return request<Site>('/api/sites', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function reindexSite(
  siteId: string,
  payload?: SiteReindexRequest
): Promise<Site> {
  return request<Site>(`/api/sites/${encodeURIComponent(siteId)}/reindex`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });
}

export async function deleteSite(siteId: string): Promise<{
  deleted: boolean;
  deleted_chunks: number;
  deleted_conversations: number;
}> {
  return request(`/api/sites/${encodeURIComponent(siteId)}`, {
    method: 'DELETE',
  });
}

export async function listConversations(
  siteId: string
): Promise<ConversationSummary[]> {
  return request<ConversationSummary[]>(
    `/api/sites/${encodeURIComponent(siteId)}/conversations`
  );
}

export async function getConversation(
  sessionId: string
): Promise<ConversationDetail> {
  return request<ConversationDetail>(
    `/api/conversations/${encodeURIComponent(sessionId)}`
  );
}

export async function deleteConversation(sessionId: string): Promise<void> {
  await request(`/api/conversations/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export function getExportConversationUrl(sessionId: string): string {
  return `${API_BASE}/api/conversations/${encodeURIComponent(sessionId)}/export`;
}

export function subscribeSiteProgress(
  siteId: string,
  onProgress: (snapshot: CrawlProgressSnapshot) => void,
  onError?: () => void
): () => void {
  const url = `${API_BASE}/api/sites/${encodeURIComponent(siteId)}/progress`;
  const source = new EventSource(url);

  source.addEventListener('progress', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as CrawlProgressSnapshot;
      onProgress(data);
      if (data.phase === 'ready' || data.phase === 'failed') {
        source.close();
      }
    } catch {
      // Ignore malformed SSE payload
    }
  });

  source.onerror = () => {
    source.close();
    if (onError) onError();
  };

  return () => source.close();
}

export interface ChatStreamCallbacks {
  onStatus?: (label: string) => void;
  onMeta?: (meta: { session_id: string; rewritten_query: string }) => void;
  onSources?: (sources: SourceCitation[]) => void;
  onToken?: (token: string) => void;
  onDone?: (payload: {
    session_id: string;
    sources: SourceCitation[];
    content: string;
  }) => void;
  onError?: (error: { detail: string; code?: string }) => void;
}

export async function streamChat(
  params: { site_id: string; session_id: string | null; message: string },
  callbacks: ChatStreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(params),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
    callbacks.onError?.({
      detail: 'Could not connect to the chat server. Verify the backend is running.',
      code: 'NETWORK_ERROR',
    });
    return;
  }

  if (!response.ok || !response.body) {
    let detail = `Chat request failed (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data.detail === 'string') detail = data.detail;
    } catch {
      // ignore
    }
    callbacks.onError?.({ detail });
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const dispatchEvent = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let eventType = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }

    switch (eventType) {
      case 'status':
        callbacks.onStatus?.(String(parsed.label ?? ''));
        break;
      case 'meta':
        callbacks.onMeta?.({
          session_id: String(parsed.session_id ?? ''),
          rewritten_query: String(parsed.rewritten_query ?? ''),
        });
        break;
      case 'sources':
        callbacks.onSources?.((parsed.sources as SourceCitation[]) ?? []);
        break;
      case 'token':
        callbacks.onToken?.(String(parsed.content ?? ''));
        break;
      case 'done':
        callbacks.onDone?.({
          session_id: String(parsed.session_id ?? ''),
          sources: (parsed.sources as SourceCitation[]) ?? [],
          content: String(parsed.content ?? ''),
        });
        break;
      case 'error':
        callbacks.onError?.({
          detail: String(parsed.detail ?? 'An error occurred.'),
          code: typeof parsed.code === 'string' ? parsed.code : undefined,
        });
        break;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n');

      let boundaryIndex = buffer.indexOf('\n\n');
      while (boundaryIndex !== -1) {
        const block = buffer.slice(0, boundaryIndex).trim();
        buffer = buffer.slice(boundaryIndex + 2);
        if (block) dispatchEvent(block);
        boundaryIndex = buffer.indexOf('\n\n');
      }
    }

    const trailing = buffer.trim();
    if (trailing) dispatchEvent(trailing);
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      callbacks.onError?.({
        detail: 'Streaming connection was interrupted.',
        code: 'STREAM_INTERRUPTED',
      });
    }
  } finally {
    reader.releaseLock();
  }
}

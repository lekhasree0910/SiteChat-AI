export type SiteStatus =
  | 'pending'
  | 'crawling'
  | 'chunking'
  | 'embedding'
  | 'ready'
  | 'failed';

export type CrawlMode = 'single' | 'crawl';

export interface SiteCreateRequest {
  url: string;
  mode: CrawlMode;
  max_pages: number;
  max_depth: number;
}

export interface SiteReindexRequest {
  mode?: CrawlMode;
  max_pages?: number;
  max_depth?: number;
}

export interface CrawlProgressSnapshot {
  phase: SiteStatus;
  progress_message: string;
  current_url: string | null;
  pages_discovered: number;
  pages_scraped: number;
  chunks_created: number;
  chunks_embedded: number;
  error_message: string | null;
  percent: number;
}

export interface Site {
  id: string;
  url: string;
  domain: string;
  title: string;
  description: string;
  status: SiteStatus;
  mode: CrawlMode;
  max_pages: number;
  max_depth: number;
  page_count: number;
  total_chunks: number;
  pages_discovered: number;
  pages_scraped: number;
  chunks_created: number;
  chunks_embedded: number;
  progress_message: string;
  current_url: string | null;
  error_message: string | null;
  starter_questions: string[];
  created_at: string;
  updated_at: string;
  last_indexed_at: string | null;
}

export interface SiteListResponse {
  sites: Site[];
  total: number;
}

export interface SourceCitation {
  index: number;
  source_url: string;
  page_title: string;
  chunk_index: number;
  score: number;
  snippet: string;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  sources: SourceCitation[];
  timestamp: string;
}

export interface ConversationSummary {
  session_id: string;
  site_id: string;
  title: string;
  message_count: number;
  last_message_preview: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationDetail {
  session_id: string;
  site_id: string;
  title: string;
  messages: ChatMessage[];
  created_at: string;
  updated_at: string;
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  mongodb_connected: boolean;
  vector_index_ready: boolean;
  vector_index_status: string;
  llm_provider: string;
  llm_model: string;
  embedding_provider: string;
  embedding_model: string;
  embedding_dimensions: number;
  api_key_configured: boolean;
}

export const ACTIVE_STATUSES: SiteStatus[] = [
  'pending',
  'crawling',
  'chunking',
  'embedding',
];

import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Database,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  MessageSquare,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { Site } from '../types';
import { ACTIVE_STATUSES } from '../types';
import { IndexingProgressBar } from './IndexingProgressBar';

interface SiteCardProps {
  site: Site;
  onOpenChat: (site: Site) => void;
  onReindex: (site: Site) => Promise<void>;
  onDelete: (site: Site) => Promise<void>;
}

function formatRelativeDate(iso: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

export function SiteCard({
  site,
  onOpenChat,
  onReindex,
  onDelete,
}: SiteCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState<'reindex' | 'delete' | null>(null);

  const isIndexing = ACTIVE_STATUSES.includes(site.status);
  const isReady = site.status === 'ready';
  const isFailed = site.status === 'failed';

  const handleReindex = async () => {
    setBusyAction('reindex');
    try {
      await onReindex(site);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    setBusyAction('delete');
    try {
      await onDelete(site);
    } finally {
      setBusyAction(null);
      setConfirmDelete(false);
    }
  };

  return (
    <div
      className={`group flex flex-col justify-between p-5 hover:-translate-y-0.5 ${
        isReady
          ? 'glass-panel-featured hover:border-brand-500/60'
          : 'glass-panel hover:border-brand-500/40'
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isReady
                  ? 'border-brand-500/35 bg-brand-500/15 text-brand-500 shadow-neon-red-sm'
                  : 'border-slate-900/10 bg-slate-900/5 text-slate-600 dark:border-white/10 dark:bg-white/10 dark:text-slate-200'
              }`}
            >
              <Globe className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3
                className="truncate text-sm font-semibold text-slate-900 dark:text-white"
                title={site.title}
              >
                {site.title}
              </h3>
              <a
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-1 truncate text-xs text-slate-500 transition hover:text-brand-500 dark:text-slate-400 dark:hover:text-brand-400"
              >
                <span className="truncate">{site.domain}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>
          </div>

          {/* Status badge */}
          {isReady && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              Ready
            </span>
          )}
          {isIndexing && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand-500/35 bg-brand-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-brand-600 dark:text-brand-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              Indexing
            </span>
          )}
          {isFailed && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand-500/35 bg-brand-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-brand-600 dark:text-brand-300">
              <AlertCircle className="h-3 w-3" />
              Failed
            </span>
          )}
        </div>

        {site.description && !isIndexing && (
          <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {site.description}
          </p>
        )}

        {isIndexing && <IndexingProgressBar site={site} />}

        {isFailed && site.error_message && (
          <div className="mt-3 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3 py-2.5 text-xs text-brand-700 dark:text-brand-300">
            <p className="line-clamp-3">{site.error_message}</p>
          </div>
        )}

        {/* Metrics */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-900/10 pt-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3.5 w-3.5" />
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {site.page_count}
            </strong>{' '}
            {site.page_count === 1 ? 'page' : 'pages'}
          </span>
          <span className="inline-flex items-center gap-1">
            <Database className="h-3.5 w-3.5" />
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {site.total_chunks}
            </strong>{' '}
            chunks
          </span>
          <span className="ml-auto text-[11px]">
            {formatRelativeDate(site.last_indexed_at || site.updated_at)}
          </span>
        </div>
      </div>

      {/* Actions */}
      <div className="mt-4 flex items-center gap-2">
        <button
          onClick={() => onOpenChat(site)}
          disabled={!isReady}
          className="btn-neon flex-1 px-3 py-2 text-xs disabled:border disabled:border-slate-900/10 disabled:bg-slate-200/70 disabled:bg-none disabled:text-slate-400 dark:disabled:border-white/10 dark:disabled:bg-white/5 dark:disabled:text-slate-500"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Open Chat</span>
          {isReady && <ArrowRight className="h-3 w-3" />}
        </button>

        <button
          onClick={handleReindex}
          disabled={isIndexing || busyAction !== null}
          title="Re-index website"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/10 bg-white/60 text-slate-600 backdrop-blur-md transition hover:border-brand-500/45 hover:text-brand-500 disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:border-brand-500/45 dark:hover:text-brand-400"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${busyAction === 'reindex' ? 'animate-spin' : ''}`}
          />
        </button>

        {confirmDelete ? (
          <div className="flex items-center gap-1">
            <button
              onClick={handleDelete}
              disabled={busyAction !== null}
              className="rounded-full bg-brand-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-neon-red-sm transition hover:bg-brand-500"
            >
              {busyAction === 'delete' ? '...' : 'Confirm'}
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="rounded-full px-2 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:bg-white/10"
            >
              No
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            disabled={busyAction !== null}
            title="Delete website and all indexed data"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/10 bg-white/60 text-slate-500 backdrop-blur-md transition hover:border-brand-500/45 hover:bg-brand-500/10 hover:text-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400 dark:hover:text-brand-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

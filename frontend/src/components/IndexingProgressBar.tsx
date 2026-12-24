import { Loader2 } from 'lucide-react';
import type { Site, SiteStatus } from '../types';

const PHASE_LABELS: Record<SiteStatus, string> = {
  pending: 'Queued',
  crawling: 'Crawling Pages',
  chunking: 'Chunking Text',
  embedding: 'Embedding Vectors',
  ready: 'Ready',
  failed: 'Failed',
};

function computePercent(site: Site): number {
  if (site.status === 'ready') return 100;
  if (site.status === 'failed') return 0;
  if (site.status === 'pending') return 8;
  if (site.status === 'crawling') {
    const denom = Math.max(1, Math.min(site.pages_discovered || 1, site.max_pages || 15));
    return Math.round(10 + Math.min(site.pages_scraped / denom, 1) * 40);
  }
  if (site.status === 'chunking') return 56;
  if (site.status === 'embedding') {
    const denom = Math.max(1, site.chunks_created || 1);
    return Math.round(62 + Math.min(site.chunks_embedded / denom, 1) * 34);
  }
  return 10;
}

export function IndexingProgressBar({ site }: { site: Site }) {
  const percent = computePercent(site);

  return (
    <div className="mt-3 rounded-xl border border-brand-500/30 bg-brand-500/10 p-3 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-brand-600 dark:text-brand-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-500" />
          {PHASE_LABELS[site.status]}
        </span>
        <span className="font-mono text-[11px] font-semibold text-brand-500">
          {percent}%
        </span>
      </div>

      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-brand-600 to-brand-400 shadow-neon-red-sm transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
        <span>
          Discovered: <strong className="font-mono">{site.pages_discovered}</strong>
        </span>
        <span>
          Scraped: <strong className="font-mono">{site.pages_scraped}</strong>
        </span>
        <span>
          Embedded:{' '}
          <strong className="font-mono">
            {site.chunks_embedded}/{site.chunks_created}
          </strong>
        </span>
      </div>

      {site.progress_message && (
        <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">
          {site.progress_message}
        </p>
      )}

      {site.current_url && (
        <p className="mt-1 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
          {site.current_url}
        </p>
      )}
    </div>
  );
}

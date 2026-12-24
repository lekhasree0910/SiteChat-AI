import { useState, type FormEvent } from 'react';
import { ArrowRight, Globe, Layers, Loader2, ShieldCheck, X } from 'lucide-react';
import type { CrawlMode, SiteCreateRequest } from '../types';

interface AddSiteModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: SiteCreateRequest) => Promise<void>;
}

export function AddSiteModal({ open, onClose, onSubmit }: AddSiteModalProps) {
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<CrawlMode>('crawl');
  const [maxPages, setMaxPages] = useState(15);
  const [maxDepth, setMaxDepth] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = url.trim();
    if (!trimmed) {
      setError('Please enter a website URL.');
      return;
    }

    const normalized = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(normalized);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        setError('Only http:// and https:// URLs are supported.');
        return;
      }
    } catch {
      setError('Please enter a valid URL (e.g., https://docs.python.org/3/).');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        url: normalized,
        mode,
        max_pages: mode === 'single' ? 1 : maxPages,
        max_depth: mode === 'single' ? 0 : maxDepth,
      });
      setUrl('');
      setMode('crawl');
      setMaxPages(15);
      setMaxDepth(2);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start indexing.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="glass-panel-featured w-full max-w-lg p-6 shadow-2xl">
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Index a <span className="text-brand-500">Website</span>
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Scrape, chunk, and embed pages into MongoDB Atlas Vector Search.
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="site-url"
              className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Website URL
            </label>
            <div className="relative">
              <Globe className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="site-url"
                type="text"
                autoFocus
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/docs"
                className="w-full rounded-xl border border-slate-900/15 bg-white/80 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-md focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25 dark:border-white/15 dark:bg-black/40 dark:text-white"
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">
              Scraping Mode
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition backdrop-blur-md ${
                  mode === 'single'
                    ? 'border-brand-500/70 bg-brand-500/15 shadow-neon-red-sm'
                    : 'border-slate-900/10 bg-white/40 hover:border-brand-500/35 dark:border-white/10 dark:bg-white/5'
                }`}
              >
                <Globe
                  className={`mb-1.5 h-4 w-4 ${
                    mode === 'single' ? 'text-brand-500' : 'text-slate-400'
                  }`}
                />
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Single Page
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Index only this exact URL
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMode('crawl')}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition backdrop-blur-md ${
                  mode === 'crawl'
                    ? 'border-brand-500/70 bg-brand-500/15 shadow-neon-red-sm'
                    : 'border-slate-900/10 bg-white/40 hover:border-brand-500/35 dark:border-white/10 dark:bg-white/5'
                }`}
              >
                <Layers
                  className={`mb-1.5 h-4 w-4 ${
                    mode === 'crawl' ? 'text-brand-500' : 'text-slate-400'
                  }`}
                />
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Full Site Crawl
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Same-domain BFS crawler
                </span>
              </button>
            </div>
          </div>

          {mode === 'crawl' && (
            <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-900/10 bg-white/50 p-4 backdrop-blur-md dark:border-white/10 dark:bg-black/30">
              <div>
                <div className="mb-1 flex items-center justify-between text-xs font-medium">
                  <label htmlFor="max-pages" className="text-slate-700 dark:text-slate-300">
                    Max Pages
                  </label>
                  <span className="font-mono font-semibold text-brand-500">
                    {maxPages}
                  </span>
                </div>
                <input
                  id="max-pages"
                  type="range"
                  min={2}
                  max={60}
                  step={1}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Number(e.target.value))}
                  className="w-full accent-brand-500"
                />
                <div className="mt-0.5 flex justify-between text-[10px] text-slate-400">
                  <span>2</span>
                  <span>60</span>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs font-medium">
                  <label htmlFor="max-depth" className="text-slate-700 dark:text-slate-300">
                    Max Depth
                  </label>
                  <span className="font-mono font-semibold text-brand-500">
                    {maxDepth}
                  </span>
                </div>
                <input
                  id="max-depth"
                  type="range"
                  min={1}
                  max={4}
                  step={1}
                  value={maxDepth}
                  onChange={(e) => setMaxDepth(Number(e.target.value))}
                  className="w-full accent-brand-500"
                />
                <div className="mt-0.5 flex justify-between text-[10px] text-slate-400">
                  <span>1</span>
                  <span>4</span>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 rounded-xl border border-slate-900/10 bg-white/50 px-3 py-2 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
            <span>
              Respects <code className="font-mono">robots.txt</code>, blocks private/local IPs (SSRF protection), and deduplicates identical content.
            </span>
          </div>

          {error && (
            <div className="rounded-xl border border-brand-500/35 bg-brand-500/10 px-3.5 py-2.5 text-sm text-brand-700 dark:text-brand-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="btn-glass px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-neon px-5 py-2 text-sm">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Starting...
                </>
              ) : (
                <>
                  Start Indexing
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

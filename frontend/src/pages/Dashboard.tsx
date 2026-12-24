import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Database,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { HeroSection } from '../components/HeroSection';
import { SiteCard } from '../components/SiteCard';
import type { HealthStatus, Site, SiteStatus } from '../types';
import { ACTIVE_STATUSES } from '../types';

interface DashboardProps {
  sites: Site[];
  loading: boolean;
  error: string | null;
  health: HealthStatus | null;
  onRefresh: () => void;
  onAddSite: () => void;
  onOpenChat: (site: Site) => void;
  onReindex: (site: Site) => Promise<void>;
  onDelete: (site: Site) => Promise<void>;
}

type StatusFilter = 'all' | 'ready' | 'indexing' | 'failed';

export function Dashboard({
  sites,
  loading,
  error,
  health,
  onRefresh,
  onAddSite,
  onOpenChat,
  onReindex,
  onDelete,
}: DashboardProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');

  const stats = useMemo(() => {
    const ready = sites.filter((s) => s.status === 'ready').length;
    const indexing = sites.filter((s) => ACTIVE_STATUSES.includes(s.status)).length;
    const totalChunks = sites.reduce((sum, s) => sum + (s.total_chunks || 0), 0);
    return { total: sites.length, ready, indexing, totalChunks };
  }, [sites]);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((site) => {
      const statusMatch =
        filter === 'all' ||
        (filter === 'ready' && site.status === 'ready') ||
        (filter === 'indexing' && ACTIVE_STATUSES.includes(site.status as SiteStatus)) ||
        (filter === 'failed' && site.status === 'failed');

      if (!statusMatch) return false;
      if (!q) return true;
      return (
        site.title.toLowerCase().includes(q) ||
        site.domain.toLowerCase().includes(q) ||
        site.url.toLowerCase().includes(q)
      );
    });
  }, [sites, search, filter]);

  const scrollToLibrary = () => {
    document
      .getElementById('website-library')
      ?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <main className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
      {/* Setup warning banner if backend reports degraded dependencies */}
      {health && health.status === 'degraded' && (
        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm text-amber-800 backdrop-blur-xl dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1">
            <p className="font-semibold">Configuration Required</p>
            <ul className="list-disc space-y-0.5 pl-4 text-xs opacity-90">
              {!health.mongodb_connected && (
                <li>
                  Cannot connect to MongoDB. Check <code className="font-mono">MONGODB_URI</code> in your <code className="font-mono">.env</code> file.
                </li>
              )}
              {!health.api_key_configured && (
                <li>
                  Missing API key for <code className="font-mono">{health.embedding_provider}</code>. Add it to <code className="font-mono">.env</code> and restart the backend.
                </li>
              )}
              {health.mongodb_connected && !health.vector_index_ready && (
                <li>
                  Atlas Vector Search index is not ready ({health.vector_index_status}). Run <code className="font-mono">python backend/setup_mongo_index.py</code>.
                </li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* AIVANCE-inspired Hero with Floating Bot & Glass HUD */}
      <HeroSection
        totalSites={stats.total}
        readySites={stats.ready}
        totalChunks={stats.totalChunks}
        onAddSite={onAddSite}
        onExploreLibrary={scrollToLibrary}
      />

      {/* 4 Glassmorphic Feature / Live Metric Cards (matching bottom row of reference) */}
      <section
        id="stats-row"
        className="mb-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <button
          onClick={() => {
            setFilter('all');
            scrollToLibrary();
          }}
          className="glass-panel-featured group flex flex-col justify-between p-5 text-left hover:-translate-y-0.5"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-brand-500/35 bg-brand-500/15 text-brand-500 shadow-neon-red-sm">
            <Globe className="h-5 w-5" />
          </div>
          <div className="mt-5 flex items-end justify-between gap-2">
            <div>
              <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                {stats.total}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                Indexed Sites
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Websites crawled &amp; tracked.
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brand-500/35 bg-brand-500/10 text-brand-500 transition group-hover:bg-brand-500 group-hover:text-white">
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </button>

        <button
          onClick={() => {
            setFilter('ready');
            scrollToLibrary();
          }}
          className="glass-panel group flex flex-col justify-between p-5 text-left hover:-translate-y-0.5 hover:border-brand-500/40"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-900/5 text-slate-700 dark:border-white/10 dark:bg-white/10 dark:text-white">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="mt-5 flex items-end justify-between gap-2">
            <div>
              <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                {stats.ready}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                Ready to Chat
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Grounded RAG active now.
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/10 bg-slate-900/5 text-slate-600 transition group-hover:border-brand-500/40 group-hover:bg-brand-500 group-hover:text-white dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </button>

        <button
          onClick={() => {
            setFilter('indexing');
            scrollToLibrary();
          }}
          className="glass-panel group flex flex-col justify-between p-5 text-left hover:-translate-y-0.5 hover:border-brand-500/40"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-900/5 text-slate-700 dark:border-white/10 dark:bg-white/10 dark:text-white">
            <Loader2
              className={`h-5 w-5 ${stats.indexing > 0 ? 'animate-spin text-brand-500' : ''}`}
            />
          </div>
          <div className="mt-5 flex items-end justify-between gap-2">
            <div>
              <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                {stats.indexing}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                Indexing Now
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Live crawl &amp; embedding jobs.
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/10 bg-slate-900/5 text-slate-600 transition group-hover:border-brand-500/40 group-hover:bg-brand-500 group-hover:text-white dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </button>

        <button
          onClick={scrollToLibrary}
          className="glass-panel group flex flex-col justify-between p-5 text-left hover:-translate-y-0.5 hover:border-brand-500/40"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-900/5 text-slate-700 dark:border-white/10 dark:bg-white/10 dark:text-white">
            <Database className="h-5 w-5" />
          </div>
          <div className="mt-5 flex items-end justify-between gap-2">
            <div>
              <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                {stats.totalChunks.toLocaleString()}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                Vector Chunks
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Stored in Atlas Vector Search.
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/10 bg-slate-900/5 text-slate-600 transition group-hover:border-brand-500/40 group-hover:bg-brand-500 group-hover:text-white dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </button>
      </section>

      {/* Hairline Neon Divider */}
      <div className="mb-10 h-px w-full bg-gradient-to-r from-transparent via-brand-500/40 to-transparent" />

      {/* Website Library Section */}
      <section id="website-library">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Website <span className="text-brand-500">Library</span>
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Manage your indexed websites, monitor live pipelines, or jump straight into chat.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button onClick={onRefresh} className="btn-glass px-4 py-2 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button onClick={onAddSite} className="btn-neon px-4 py-2 text-xs">
              <Plus className="h-3.5 w-3.5" />
              Add Website
            </button>
          </div>
        </div>

        {/* Search & Status Filter */}
        {sites.length > 0 && (
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search websites by title or URL..."
                className="w-full rounded-full border border-slate-900/10 bg-white/75 py-2 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-xl focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-white/10 dark:bg-white/5 dark:text-white"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-full border border-slate-900/10 bg-white/70 p-1 backdrop-blur-xl dark:border-white/10 dark:bg-white/5">
              {(['all', 'ready', 'indexing', 'failed'] as StatusFilter[]).map(
                (key) => (
                  <button
                    key={key}
                    onClick={() => setFilter(key)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition ${
                      filter === key
                        ? 'bg-gradient-to-r from-brand-500 to-brand-600 text-white shadow-neon-red-sm'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {key}
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* Error State */}
        {error && (
          <div className="mb-6 rounded-2xl border border-brand-500/35 bg-brand-500/10 p-4 text-sm text-brand-700 backdrop-blur-md dark:text-brand-300">
            {error}
          </div>
        )}

        {/* Site Grid or Empty State */}
        {loading && sites.length === 0 ? (
          <div className="glass-panel flex items-center justify-center py-20 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-brand-500" />
            Loading your website library...
          </div>
        ) : sites.length === 0 ? (
          <div className="glass-panel flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-500/30 bg-brand-500/10 text-brand-500 shadow-neon-red-sm">
              <Globe className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              No websites indexed yet
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
              Add your first documentation site, college portal, or blog. SiteChat AI
              will scrape, chunk, and embed it so you can ask cited questions instantly.
            </p>
            <button onClick={onAddSite} className="btn-neon mt-6 px-6 py-2.5">
              <Plus className="h-4 w-4" />
              Index Your First Website
            </button>
          </div>
        ) : filteredSites.length === 0 ? (
          <div className="glass-panel py-14 text-center text-sm text-slate-500 dark:text-slate-400">
            No websites match your current search or filter.
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSites.map((site) => (
              <SiteCard
                key={site.id}
                site={site}
                onOpenChat={onOpenChat}
                onReindex={onReindex}
                onDelete={onDelete}
              />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

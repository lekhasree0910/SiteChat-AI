import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Moon,
  Sun,
  WifiOff,
} from 'lucide-react';
import type { HealthStatus } from '../types';
import { BrandLogo } from './BrandLogo';

interface NavbarProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  health: HealthStatus | null;
  healthError: boolean;
  onAddSite: () => void;
  onGoHome: () => void;
  showAddButton?: boolean;
}

export function Navbar({
  theme,
  onToggleTheme,
  health,
  healthError,
  onAddSite,
  onGoHome,
  showAddButton = true,
}: NavbarProps) {
  let dotColor = 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.75)]';
  let badgeText = 'Connected';
  let badgeClass =
    'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  let BadgeIcon = CheckCircle2;
  let badgeTitle = health
    ? `${health.llm_provider} (${health.llm_model}) • MongoDB Atlas Ready`
    : 'Checking backend status...';

  if (healthError) {
    dotColor = 'bg-brand-500 shadow-neon-red-sm';
    badgeText = 'Offline';
    badgeClass =
      'border-brand-500/35 bg-brand-500/10 text-brand-700 dark:text-brand-300';
    BadgeIcon = WifiOff;
    badgeTitle = 'Unable to reach FastAPI server on VITE_API_BASE_URL';
  } else if (health && health.status === 'degraded') {
    dotColor = 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.75)]';
    badgeClass =
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
    BadgeIcon = AlertTriangle;
    if (!health.mongodb_connected) {
      badgeText = 'DB Offline';
      badgeTitle = 'Check MONGODB_URI in your .env file';
    } else if (!health.api_key_configured) {
      badgeText = 'Key Missing';
      badgeTitle = `Configure API key for ${health.embedding_provider} in .env`;
    } else if (!health.vector_index_ready) {
      badgeText = 'Index Needed';
      badgeTitle = health.vector_index_status;
    } else {
      badgeText = 'Degraded';
    }
  } else if (!health) {
    dotColor = 'bg-slate-400 animate-pulse';
    badgeClass =
      'border-slate-300/60 bg-slate-100/80 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300';
    badgeText = 'Syncing...';
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-900/10 bg-white/65 backdrop-blur-xl dark:border-white/10 dark:bg-[#070709]/65">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: Custom Neon-Red Monogram Logo + Wordmark */}
        <button
          onClick={onGoHome}
          className="group flex items-center gap-2.5 text-left transition-transform duration-200 hover:scale-[1.02]"
        >
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-brand-500/35 bg-brand-500/10 backdrop-blur-md transition group-hover:border-brand-500/65 group-hover:shadow-neon-red-sm">
            <BrandLogo className="h-6 w-6 transition-transform duration-300 group-hover:scale-110" />
          </div>
          <span className="text-base font-bold tracking-[0.14em] text-slate-900 dark:text-white">
            SITECHAT{' '}
            <span className="text-brand-500 neon-text-glow">AI</span>
          </span>
        </button>

        {/* Right Controls: Health Pill, Circular Theme Toggle, Neon CTA */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div
            title={badgeTitle}
            className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium backdrop-blur-md sm:flex ${badgeClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
            <BadgeIcon className="h-3.5 w-3.5" />
            <span>{badgeText}</span>
          </div>

          <button
            onClick={onToggleTheme}
            aria-label="Toggle dark/light theme"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/15 bg-white/70 text-slate-700 backdrop-blur-md transition hover:border-brand-500/50 hover:text-brand-500 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:border-brand-500/50 dark:hover:text-brand-400"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>

          {showAddButton && (
            <button onClick={onAddSite} className="btn-neon px-4 py-2 text-xs sm:text-sm">
              <span>Get Started</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

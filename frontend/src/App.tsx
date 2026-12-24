import { useCallback, useEffect, useState } from 'react';
import {
  createSite,
  deleteSite,
  getHealth,
  listSites,
  reindexSite,
} from './api/client';
import { AddSiteModal } from './components/AddSiteModal';
import { ChatView } from './components/ChatView';
import { MolecularCanvas } from './components/MolecularCanvas';
import { Navbar } from './components/Navbar';
import { useSitesProgress } from './hooks/useSiteProgress';
import { useTheme } from './hooks/useTheme';
import { Dashboard } from './pages/Dashboard';
import type {
  CrawlProgressSnapshot,
  HealthStatus,
  Site,
  SiteCreateRequest,
} from './types';

function readSiteIdFromHash(): string | null {
  const match = window.location.hash.match(/^#\/chat\/([a-f0-9]+)$/i);
  return match ? match[1] : null;
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [sites, setSites] = useState<Site[]>([]);
  const [loadingSites, setLoadingSites] = useState(true);
  const [sitesError, setSitesError] = useState<string | null>(null);

  const [activeSiteId, setActiveSiteId] = useState<string | null>(
    () => readSiteIdFromHash()
  );
  const [addModalOpen, setAddModalOpen] = useState(false);

  const fetchHealth = useCallback(async () => {
    try {
      const h = await getHealth();
      setHealth(h);
      setHealthError(false);
    } catch {
      setHealth(null);
      setHealthError(true);
    }
  }, []);

  const fetchSites = useCallback(async () => {
    setLoadingSites(true);
    setSitesError(null);
    try {
      const res = await listSites();
      setSites(res.sites);
    } catch (err) {
      setSitesError(
        err instanceof Error ? err.message : 'Failed to load indexed websites.'
      );
    } finally {
      setLoadingSites(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
    fetchSites();
    const interval = setInterval(fetchHealth, 30000);
    return () => clearInterval(interval);
  }, [fetchHealth, fetchSites]);

  useEffect(() => {
    const onHashChange = () => setActiveSiteId(readSiteIdFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleProgressUpdate = useCallback(
    (siteId: string, snapshot: CrawlProgressSnapshot) => {
      setSites((prev) =>
        prev.map((s) =>
          s.id === siteId
            ? {
                ...s,
                status: snapshot.phase,
                progress_message: snapshot.progress_message,
                current_url: snapshot.current_url,
                pages_discovered: snapshot.pages_discovered,
                pages_scraped: snapshot.pages_scraped,
                chunks_created: snapshot.chunks_created,
                chunks_embedded: snapshot.chunks_embedded,
                error_message: snapshot.error_message,
              }
            : s
        )
      );
    },
    []
  );

  const handleSiteFinished = useCallback((freshSite: Site) => {
    setSites((prev) => prev.map((s) => (s.id === freshSite.id ? freshSite : s)));
  }, []);

  useSitesProgress(sites, handleProgressUpdate, handleSiteFinished);

  const handleAddSite = async (payload: SiteCreateRequest) => {
    const created = await createSite(payload);
    setSites((prev) => [created, ...prev]);
  };

  const handleReindex = async (site: Site) => {
    try {
      const updated = await reindexSite(site.id);
      setSites((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      if (activeSiteId === updated.id) {
        setActiveSiteId(null);
        window.location.hash = '';
      }
    } catch (err) {
      setSitesError(
        err instanceof Error ? err.message : 'Failed to start re-indexing.'
      );
    }
  };

  const handleDelete = async (site: Site) => {
    try {
      await deleteSite(site.id);
      setSites((prev) => prev.filter((s) => s.id !== site.id));
      if (activeSiteId === site.id) {
        setActiveSiteId(null);
        window.location.hash = '';
      }
    } catch (err) {
      setSitesError(
        err instanceof Error ? err.message : 'Failed to delete website.'
      );
    }
  };

  const handleOpenChat = (site: Site) => {
    setActiveSiteId(site.id);
    window.location.hash = `#/chat/${site.id}`;
  };

  const handleGoHome = () => {
    setActiveSiteId(null);
    window.location.hash = '';
  };

  const activeSite = activeSiteId
    ? sites.find((s) => s.id === activeSiteId) ?? null
    : null;

  return (
    <div className="relative min-h-screen bg-[#f7f7f9] text-slate-900 transition-colors duration-300 dark:bg-[#070709] dark:text-slate-100">
      {/* Ambient neon-red glassmorphic background, subtle grid & interactive molecular network */}
      <div className="pointer-events-none fixed inset-0 ambient-bg" />
      <div className="pointer-events-none fixed inset-0 subtle-grid opacity-45" />
      <MolecularCanvas theme={theme} />

      <div className="relative z-10">
        <Navbar
          theme={theme}
          onToggleTheme={toggleTheme}
          health={health}
          healthError={healthError}
          onAddSite={() => setAddModalOpen(true)}
          onGoHome={handleGoHome}
          showAddButton={!activeSite}
        />

        {activeSite ? (
          <ChatView
            site={activeSite}
            onBack={handleGoHome}
            onReindex={handleReindex}
          />
        ) : (
          <Dashboard
            sites={sites}
            loading={loadingSites}
            error={sitesError}
            health={health}
            onRefresh={() => {
              fetchHealth();
              fetchSites();
            }}
            onAddSite={() => setAddModalOpen(true)}
            onOpenChat={handleOpenChat}
            onReindex={handleReindex}
            onDelete={handleDelete}
          />
        )}
      </div>

      <AddSiteModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onSubmit={handleAddSite}
      />
    </div>
  );
}

import { useEffect, useRef } from 'react';
import { getSite, subscribeSiteProgress } from '../api/client';
import type { CrawlProgressSnapshot, Site } from '../types';
import { ACTIVE_STATUSES } from '../types';

/**
 * Subscribes to real-time SSE indexing progress for every site currently in an active state.
 */
export function useSitesProgress(
  sites: Site[],
  onProgressUpdate: (siteId: string, snapshot: CrawlProgressSnapshot) => void,
  onSiteFinished: (site: Site) => void
) {
  const activeSubscriptions = useRef<Map<string, () => void>>(new Map());
  const progressCbRef = useRef(onProgressUpdate);
  const finishedCbRef = useRef(onSiteFinished);

  progressCbRef.current = onProgressUpdate;
  finishedCbRef.current = onSiteFinished;

  useEffect(() => {
    const activeIds = new Set(
      sites.filter((s) => ACTIVE_STATUSES.includes(s.status)).map((s) => s.id)
    );

    // Close subscriptions for sites that are no longer active
    for (const [id, cleanup] of activeSubscriptions.current.entries()) {
      if (!activeIds.has(id)) {
        cleanup();
        activeSubscriptions.current.delete(id);
      }
    }

    // Open SSE subscriptions for newly active sites
    for (const id of activeIds) {
      if (activeSubscriptions.current.has(id)) continue;

      const unsubscribe = subscribeSiteProgress(
        id,
        async (snapshot) => {
          progressCbRef.current(id, snapshot);
          if (snapshot.phase === 'ready' || snapshot.phase === 'failed') {
            activeSubscriptions.current.delete(id);
            try {
              const fresh = await getSite(id);
              finishedCbRef.current(fresh);
            } catch {
              // ignore fetch failure on finish
            }
          }
        },
        async () => {
          activeSubscriptions.current.delete(id);
          try {
            const fresh = await getSite(id);
            finishedCbRef.current(fresh);
          } catch {
            // ignore
          }
        }
      );

      activeSubscriptions.current.set(id, unsubscribe);
    }
  }, [sites]);

  useEffect(() => {
    const subs = activeSubscriptions.current;
    return () => {
      for (const cleanup of subs.values()) {
        cleanup();
      }
      subs.clear();
    };
  }, []);
}

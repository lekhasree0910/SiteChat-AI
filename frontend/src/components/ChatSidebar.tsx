import {
  ArrowLeft,
  Database,
  ExternalLink,
  FileText,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { ConversationSummary, Site } from '../types';
import { ACTIVE_STATUSES } from '../types';

interface ChatSidebarProps {
  site: Site;
  conversations: ConversationSummary[];
  activeSessionId: string | null;
  onBack: () => void;
  onNewChat: () => void;
  onSelectConversation: (sessionId: string) => void;
  onDeleteConversation: (sessionId: string) => void;
  onReindex: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function ChatSidebar({
  site,
  conversations,
  activeSessionId,
  onBack,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onReindex,
  mobileOpen,
  onCloseMobile,
}: ChatSidebarProps) {
  const isIndexing = ACTIVE_STATUSES.includes(site.status);

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-slate-900/10 bg-white/75 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0b0f]/75">
      {/* Top nav + site card */}
      <div className="border-b border-slate-900/10 p-4 dark:border-white/10">
        <div className="mb-3 flex items-center justify-between">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Websites
          </button>

          <button
            onClick={onCloseMobile}
            className="rounded-full p-1 text-slate-400 hover:bg-slate-900/5 dark:hover:bg-white/10 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="glass-panel-featured p-3">
          <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {site.title}
          </h2>
          <a
            href={site.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-[11px] font-medium text-brand-500 hover:underline"
          >
            <span className="truncate">{site.domain}</span>
            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
          </a>

          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <FileText className="h-3 w-3" />
              {site.page_count}p
            </span>
            <span className="inline-flex items-center gap-1">
              <Database className="h-3 w-3" />
              {site.total_chunks} chunks
            </span>
            <button
              onClick={onReindex}
              disabled={isIndexing}
              className="inline-flex items-center gap-1 font-medium text-slate-700 transition hover:text-brand-500 disabled:opacity-50 dark:text-slate-300 dark:hover:text-brand-400"
            >
              <RefreshCw className={`h-3 w-3 ${isIndexing ? 'animate-spin text-brand-500' : ''}`} />
              Re-index
            </button>
          </div>
        </div>

        <button
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="btn-neon mt-3 w-full py-2 text-sm"
        >
          <Plus className="h-4 w-4" />
          New Chat Thread
        </button>
      </div>

      {/* Thread history */}
      <div className="flex-1 overflow-y-auto p-3">
        <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Conversations ({conversations.length})
        </p>

        {conversations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-900/15 p-4 text-center text-xs text-slate-500 dark:border-white/15 dark:text-slate-400">
            No saved threads yet. Ask a question to start a conversation!
          </div>
        ) : (
          <div className="space-y-1">
            {conversations.map((convo) => {
              const isActive = convo.session_id === activeSessionId;
              return (
                <div
                  key={convo.session_id}
                  onClick={() => {
                    onSelectConversation(convo.session_id);
                    onCloseMobile();
                  }}
                  className={`group flex cursor-pointer items-start justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                    isActive
                      ? 'border-brand-500/35 bg-brand-500/15 text-brand-700 shadow-neon-red-sm dark:text-brand-200'
                      : 'border-transparent text-slate-700 hover:border-slate-900/10 hover:bg-slate-900/5 dark:text-slate-300 dark:hover:border-white/10 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <MessageSquare
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        isActive ? 'text-brand-500' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{convo.title}</p>
                      <p className="mt-0.5 truncate text-[10px] text-slate-400">
                        {convo.message_count} messages
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteConversation(convo.session_id);
                    }}
                    title="Delete thread"
                    className="rounded-md p-1 text-slate-400 opacity-0 transition hover:bg-brand-500/15 hover:text-brand-500 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-72 shrink-0 lg:block">{sidebarContent}</aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-black/65 backdrop-blur-sm lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <aside className="h-full w-72 max-w-[85vw]">{sidebarContent}</aside>
        </div>
      )}
    </>
  );
}

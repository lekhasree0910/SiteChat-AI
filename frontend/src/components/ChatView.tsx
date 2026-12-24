import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  Download,
  Loader2,
  Menu,
  Send,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  deleteConversation,
  getConversation,
  getExportConversationUrl,
  listConversations,
  streamChat,
} from '../api/client';
import type { ChatMessage, ConversationSummary, Site, SourceCitation } from '../types';
import { ChatMessageItem } from './ChatMessageItem';
import { ChatSidebar } from './ChatSidebar';

interface ChatViewProps {
  site: Site;
  onBack: () => void;
  onReindex: (site: Site) => Promise<void>;
}

export function ChatView({ site, onBack, onReindex }: ChatViewProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loadingThread, setLoadingThread] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string | null>(null);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingSources, setStreamingSources] = useState<SourceCitation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const refreshConversations = useCallback(async () => {
    try {
      const list = await listConversations(site.id);
      setConversations(list);
    } catch {
      // ignore transient error
    }
  }, [site.id]);

  useEffect(() => {
    refreshConversations();
  }, [refreshConversations]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent, streamStatus]);

  const handleSelectConversation = async (sessionId: string) => {
    if (isStreaming) {
      abortRef.current?.abort();
      setIsStreaming(false);
    }
    setError(null);
    setLoadingThread(true);
    try {
      const detail = await getConversation(sessionId);
      setActiveSessionId(detail.session_id);
      setMessages(detail.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversation.');
    } finally {
      setLoadingThread(false);
    }
  };

  const handleNewChat = () => {
    if (isStreaming) {
      abortRef.current?.abort();
      setIsStreaming(false);
    }
    setActiveSessionId(null);
    setMessages([]);
    setStreamingContent('');
    setStreamingSources([]);
    setStreamStatus(null);
    setError(null);
    textareaRef.current?.focus();
  };

  const handleDeleteConversation = async (sessionId: string) => {
    try {
      await deleteConversation(sessionId);
      setConversations((prev) => prev.filter((c) => c.session_id !== sessionId));
      if (activeSessionId === sessionId) {
        handleNewChat();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete thread.');
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    if (streamingContent.trim()) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: streamingContent,
          sources: streamingSources,
          timestamp: new Date().toISOString(),
        },
      ]);
    }
    setIsStreaming(false);
    setStreamStatus(null);
    setStreamingContent('');
    setStreamingSources([]);
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;

    setError(null);
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    const userMsg: ChatMessage = {
      role: 'user',
      content: trimmed,
      sources: [],
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsStreaming(true);
    setStreamStatus('Thinking...');
    setStreamingContent('');
    setStreamingSources([]);

    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    let latestSources: SourceCitation[] = [];

    await streamChat(
      {
        site_id: site.id,
        session_id: activeSessionId,
        message: trimmed,
      },
      {
        onStatus: (label) => setStreamStatus(label),
        onMeta: (meta) => {
          if (meta.session_id) setActiveSessionId(meta.session_id);
        },
        onSources: (sources) => {
          latestSources = sources;
          setStreamingSources(sources);
        },
        onToken: (token) => {
          setStreamStatus(null);
          accumulated += token;
          setStreamingContent(accumulated);
        },
        onDone: (done) => {
          const finalContent = done.content || accumulated;
          const finalSources = done.sources ?? latestSources;
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              content: finalContent,
              sources: finalSources,
              timestamp: new Date().toISOString(),
            },
          ]);
          if (done.session_id) setActiveSessionId(done.session_id);
          setStreamingContent('');
          setStreamingSources([]);
          setStreamStatus(null);
          setIsStreaming(false);
          refreshConversations();
        },
        onError: (err) => {
          setError(err.detail);
          setStreamingContent('');
          setStreamingSources([]);
          setStreamStatus(null);
          setIsStreaming(false);
        },
      },
      controller.signal
    );
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const starterQuestions =
    site.starter_questions.length > 0
      ? site.starter_questions
      : [
          `What is ${site.title} about?`,
          'Summarize the key features or sections.',
          'How do I get started?',
        ];

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden">
      <ChatSidebar
        site={site}
        conversations={conversations}
        activeSessionId={activeSessionId}
        onBack={onBack}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        onReindex={() => onReindex(site)}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {/* Chat top bar */}
        <div className="flex items-center justify-between border-b border-slate-900/10 bg-white/60 px-4 py-2.5 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0b0f]/60 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-900/5 dark:hover:bg-white/10 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {activeSessionId
                  ? conversations.find((c) => c.session_id === activeSessionId)?.title ||
                    site.title
                  : `Chat with ${site.title}`}
              </h1>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Grounded RAG • Inline citations from {site.page_count} indexed{' '}
                {site.page_count === 1 ? 'page' : 'pages'}
              </p>
            </div>
          </div>

          {activeSessionId && messages.length > 0 && (
            <a
              href={getExportConversationUrl(activeSessionId)}
              download
              className="btn-glass px-3 py-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export MD</span>
            </a>
          )}
        </div>

        {/* Message stream area */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {loadingThread ? (
              <div className="flex items-center justify-center py-20 text-sm text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand-500" />
                Loading conversation...
              </div>
            ) : messages.length === 0 && !isStreaming ? (
              <div className="flex flex-col items-center py-10 text-center sm:py-14">
                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-500/40 bg-brand-500/15 text-brand-500 shadow-neon-red">
                  <Sparkles className="h-7 w-7" />
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Ask anything about{' '}
                  <span className="text-brand-500 neon-text-glow">
                    {site.title}
                  </span>
                </h2>
                <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
                  Every answer is retrieved from {site.total_chunks} vector-indexed
                  chunks in MongoDB Atlas with clickable source citations.
                </p>

                <div className="mt-8 grid w-full max-w-xl gap-3 sm:grid-cols-2">
                  {starterQuestions.map((q) => (
                    <button
                      key={q}
                      onClick={() => sendMessage(q)}
                      className="glass-panel p-3.5 text-left text-xs font-medium leading-relaxed text-slate-700 hover:-translate-y-0.5 hover:border-brand-500/50 hover:text-brand-600 dark:text-slate-200 dark:hover:text-white"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg, i) => (
                  <ChatMessageItem key={`${msg.timestamp}-${i}`} message={msg} />
                ))}

                {isStreaming && streamingContent && (
                  <ChatMessageItem
                    message={{
                      role: 'assistant',
                      content: streamingContent,
                      sources: streamingSources,
                      timestamp: new Date().toISOString(),
                    }}
                    isStreaming
                  />
                )}

                {isStreaming && streamStatus && !streamingContent && (
                  <div className="flex items-center gap-2.5 pl-11 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-500" />
                    <span>{streamStatus}</span>
                  </div>
                )}
              </>
            )}

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-brand-500/35 bg-brand-500/10 p-3.5 text-sm text-brand-700 backdrop-blur-md dark:text-brand-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Unable to generate answer</p>
                  <p className="mt-0.5 text-xs opacity-90">{error}</p>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-slate-900/10 bg-white/65 px-4 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0b0f]/70 sm:px-6">
          <div className="mx-auto max-w-3xl">
            <div className="flex items-end gap-2 rounded-2xl border border-slate-900/15 bg-white/80 p-2 shadow-sm backdrop-blur-xl transition focus-within:border-brand-500 focus-within:shadow-neon-red-sm focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-white/15 dark:bg-black/45">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                }}
                onKeyDown={handleKeyDown}
                placeholder={`Ask a question about ${site.domain}...`}
                className="max-h-40 min-h-[38px] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
              />

              {isStreaming ? (
                <button
                  onClick={handleStop}
                  title="Stop generating"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow-neon-red-sm transition hover:bg-brand-500"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  onClick={() => sendMessage(input)}
                  disabled={!input.trim()}
                  title="Send message"
                  className="btn-neon h-9 w-9 shrink-0 p-0"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
              Press <kbd className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px] dark:border-white/15">Enter</kbd> to send, <kbd className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px] dark:border-white/15">Shift+Enter</kbd> for newline.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

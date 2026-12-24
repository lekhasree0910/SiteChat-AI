import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Link2,
  User,
} from 'lucide-react';
import type { ChatMessage } from '../types';

interface ChatMessageItemProps {
  message: ChatMessage;
  isStreaming?: boolean;
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const codeText = String(children ?? '').replace(/\n$/, '');
  const langMatch = /language-(\w+)/.exec(className || '');

  const isInline = !langMatch && !codeText.includes('\n');
  if (isInline) {
    return (
      <code className="rounded bg-brand-500/10 px-1.5 py-0.5 font-mono text-[0.82em] text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
        {children}
      </code>
    );
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(codeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/10 bg-[#09090d]">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/5 px-3 py-1.5 text-[11px] text-slate-300">
        <span className="font-mono uppercase">{langMatch?.[1] || 'code'}</span>
        <button
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition hover:bg-white/10 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed text-slate-100">
        <code className="font-mono">{codeText}</code>
      </pre>
    </div>
  );
}

export function ChatMessageItem({
  message,
  isStreaming = false,
}: ChatMessageItemProps) {
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const [sourcesExpanded, setSourcesExpanded] = useState(false);

  const isUser = message.role === 'user';

  const handleCopyAnswer = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopiedAnswer(true);
    setTimeout(() => setCopiedAnswer(false), 1800);
  };

  if (isUser) {
    return (
      <div className="flex justify-end gap-3 animate-fade-in">
        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-gradient-to-r from-brand-500 to-brand-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-neon-red-sm sm:max-w-[75%]">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/10 bg-white/75 text-slate-600 backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
          <User className="h-4 w-4" />
        </div>
      </div>
    );
  }

  return (
    <div className="group flex gap-3 animate-fade-in">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brand-500/40 bg-brand-500/15 text-brand-500 shadow-neon-red-sm">
        <Bot className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="glass-panel rounded-tl-sm px-4 py-3 text-slate-800 dark:text-slate-100">
          <div className={`markdown-body ${isStreaming ? 'streaming-cursor' : ''}`}>
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children }) => {
                  const text = String(children ?? '');
                  const isCitationPill = /^\[\d+\]$/.test(text.trim());
                  return (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={
                        isCitationPill
                          ? 'mx-0.5 inline-flex items-center rounded-md border border-brand-500/30 bg-brand-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-brand-600 no-underline transition hover:bg-brand-500 hover:text-white dark:text-brand-300'
                          : 'font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 transition hover:text-brand-600 dark:hover:text-brand-300'
                      }
                    >
                      {children}
                    </a>
                  );
                },
                code: ({ className, children }) => (
                  <CodeBlock className={className}>{children}</CodeBlock>
                ),
                pre: ({ children }) => <>{children}</>,
              }}
            >
              {message.content}
            </ReactMarkdown>
          </div>

          {!isStreaming && message.content && (
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-900/10 pt-2 dark:border-white/10">
              <button
                onClick={handleCopyAnswer}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                {copiedAnswer ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-500" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy answer
                  </>
                )}
              </button>

              {message.sources.length > 0 && (
                <button
                  onClick={() => setSourcesExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-brand-500 transition hover:bg-brand-500/10"
                >
                  <Link2 className="h-3 w-3" />
                  {message.sources.length}{' '}
                  {message.sources.length === 1 ? 'source' : 'sources'}
                  {sourcesExpanded ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Source Citation Cards */}
        {!isStreaming && message.sources.length > 0 && (
          <div className="space-y-2">
            {!sourcesExpanded ? (
              <div className="flex flex-wrap gap-1.5">
                {message.sources.map((src) => (
                  <a
                    key={`${src.source_url}-${src.chunk_index}`}
                    href={src.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-[260px] items-center gap-1.5 rounded-full border border-slate-900/10 bg-white/75 px-3 py-1 text-[11px] text-slate-700 backdrop-blur-md transition hover:border-brand-500/45 hover:text-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:border-brand-500/45 dark:hover:text-brand-300"
                  >
                    <span className="font-mono font-semibold text-brand-500">
                      [{src.index}]
                    </span>
                    <span className="truncate">{src.page_title}</span>
                    <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-60" />
                  </a>
                ))}
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {message.sources.map((src) => (
                  <a
                    key={`${src.source_url}-${src.chunk_index}`}
                    href={src.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="glass-panel block p-3 hover:-translate-y-0.5 hover:border-brand-500/45"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                        <span className="mr-1.5 font-mono text-brand-500">
                          [{src.index}]
                        </span>
                        {src.page_title}
                      </span>
                      <span className="shrink-0 rounded-full bg-brand-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-brand-600 dark:text-brand-300">
                        {Math.round(src.score * 100)}%
                      </span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      {src.snippet}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1 truncate font-mono text-[10px] text-brand-500">
                      <span className="truncate">{src.source_url}</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

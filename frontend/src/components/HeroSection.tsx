import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Database,
  Globe,
  Layers,
  Sparkles,
} from 'lucide-react';

interface HeroSectionProps {
  totalSites: number;
  readySites: number;
  totalChunks: number;
  onAddSite: () => void;
  onExploreLibrary: () => void;
}

interface Vec2 {
  x: number;
  y: number;
}

export function HeroSection({
  totalSites,
  readySites,
  totalChunks,
  onAddSite,
  onExploreLibrary,
}: HeroSectionProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const targetRef = useRef<Vec2>({ x: 0, y: 0 });
  const currentRef = useRef<Vec2>({ x: 0, y: 0 });

  // Smoothed normalized pointer coordinates in [-1, 1] relative to the robot stage
  const [look, setLook] = useState<Vec2>({ x: 0, y: 0 });
  const [isHovered, setIsHovered] = useState(false);
  const [isWinking, setIsWinking] = useState(false);
  const [pulseCount, setPulseCount] = useState(0);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) / Math.max(window.innerWidth * 0.45, 280);
      const dy = (e.clientY - cy) / Math.max(window.innerHeight * 0.45, 260);
      targetRef.current = {
        x: Math.max(-1, Math.min(1, dx)),
        y: Math.max(-1, Math.min(1, dy)),
      };
    };

    const handleMouseLeave = () => {
      targetRef.current = { x: 0, y: 0 };
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);

    let rafId = 0;
    const animate = () => {
      const cur = currentRef.current;
      const tgt = targetRef.current;
      cur.x += (tgt.x - cur.x) * 0.085;
      cur.y += (tgt.y - cur.y) * 0.085;
      setLook({ x: cur.x, y: cur.y });
      rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, []);

  const handleBotClick = () => {
    setIsWinking(true);
    setPulseCount((c) => c + 1);
    setTimeout(() => setIsWinking(false), 650);
  };

  const readyPct =
    totalSites > 0 ? Math.round((readySites / totalSites) * 100) : 98;
  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - readyPct / 100);

  // Derived smooth parallax values
  const botTranslateX = look.x * 16;
  const botTranslateY = look.y * 12;
  const botRotateY = look.x * 16;
  const botRotateX = -look.y * 12;
  const eyeShiftX = look.x * 9;
  const eyeShiftY = look.y * 6;
  const antennaTilt = look.x * 7;
  const headShiftX = look.x * 4;
  const headShiftY = look.y * 3;
  const leftArmRot = 24 + look.y * 14 - look.x * 8 - (isHovered ? 14 : 0);
  const rightArmRot = -24 - look.y * 14 - look.x * 8 + (isHovered ? 14 : 0);

  return (
    <section className="relative overflow-hidden pb-12 pt-8 sm:pb-16 sm:pt-12">
      <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-8">
        {/* Left Copy & CTAs */}
        <div className="relative z-10 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-500/30 bg-white/75 px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm backdrop-blur-md dark:border-brand-500/25 dark:bg-white/5 dark:text-slate-200">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-500 shadow-neon-red-sm" />
            </span>
            <span>Next-Gen Website RAG Platform</span>
          </div>

          <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-tight text-slate-900 dark:text-white sm:text-5xl xl:text-6xl">
            Scrape Smarter.
            <span className="mt-1 block">
              Chat{' '}
              <span className="text-brand-500 neon-text-glow">Instantly.</span>
            </span>
          </h1>

          <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-600 dark:text-slate-400">
            SiteChat AI crawls any website, indexes semantic chunks in MongoDB
            Atlas Vector Search, and streams grounded answers with clickable
            source citations.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            <button onClick={onAddSite} className="btn-neon px-6 py-3">
              <span>Index Website</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <button onClick={onExploreLibrary} className="btn-glass px-6 py-3">
              <span>Explore Library</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Right Interactive 3D Robot + Orbiting Parallax HUD Panels */}
        <div
          ref={stageRef}
          className="relative mx-auto flex h-[370px] w-full max-w-[540px] items-center justify-center sm:h-[430px] lg:col-span-6"
          style={{ perspective: '1000px' }}
        >
          {/* Mouse-following ambient neon crimson halo */}
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center transition-transform duration-150"
            style={{
              transform: `translate3d(${look.x * 24}px, ${look.y * 18}px, 0)`,
            }}
          >
            <div
              className={`h-64 w-64 rounded-full blur-[88px] transition-all duration-300 ${
                isHovered
                  ? 'scale-110 bg-brand-500/35'
                  : 'bg-brand-500/20 animate-glow-pulse dark:bg-brand-500/28'
              }`}
            />
          </div>

          {/* Rotating molecular orbital rings behind the bot */}
          <svg
            viewBox="0 0 400 400"
            className="pointer-events-none absolute h-[340px] w-[340px] opacity-55 sm:h-[395px] sm:w-[395px]"
            fill="none"
            style={{
              transform: `translate3d(${look.x * -10}px, ${look.y * -8}px, 0) rotate(${look.x * 12}deg)`,
            }}
          >
            <circle
              cx="200"
              cy="200"
              r="164"
              stroke="rgba(255,46,59,0.28)"
              strokeDasharray="4 8"
              strokeWidth="1.2"
            />
            <circle
              cx="200"
              cy="200"
              r="122"
              stroke="rgba(255,46,59,0.22)"
              strokeDasharray="2 6"
              strokeWidth="1"
            />
            {/* Orbital molecular atoms */}
            <circle cx="364" cy="200" r="4" fill="#ff2e3b" opacity="0.85" />
            <circle cx="36" cy="200" r="3" fill="#ff2e3b" opacity="0.65" />
            <circle cx="200" cy="78" r="3.5" fill="#ff2e3b" opacity="0.8" />
            <circle cx="286" cy="286" r="2.8" fill="#ff2e3b" opacity="0.6" />
          </svg>

          {/* Top-Left HUD Card: Vector Analytics Sparkline (parallax layer 2) */}
          <div
            className="glass-hud absolute left-0 top-6 z-20 hidden w-[160px] p-3 transition-shadow duration-300 hover:border-brand-500/55 hover:shadow-neon-red-sm sm:block"
            style={{
              transform: `translate3d(${look.x * -18}px, ${look.y * -14}px, 0) rotateY(${look.x * 6}deg) rotateX(${-look.y * 6}deg)`,
            }}
          >
            <div className="flex items-center justify-between text-[10px] font-medium text-slate-600 dark:text-slate-300">
              <span>Vector Chunks</span>
              <span className="font-mono text-brand-500">
                {totalChunks > 0 ? totalChunks.toLocaleString() : '768d'}
              </span>
            </div>
            <svg viewBox="0 0 140 52" className="mt-2 h-11 w-full" fill="none">
              <defs>
                <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(255,46,59,0.45)" />
                  <stop offset="100%" stopColor="rgba(255,46,59,0)" />
                </linearGradient>
              </defs>
              <path
                d="M0 40 L20 34 L38 38 L58 22 L76 28 L98 16 L118 24 L140 8 L140 52 L0 52 Z"
                fill="url(#sparkFill)"
              />
              <path
                d="M0 40 L20 34 L38 38 L58 22 L76 28 L98 16 L118 24 L140 8"
                stroke="#ff2e3b"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="98" cy="16" r="3" fill="#ff2e3b" />
              <circle cx="140" cy="8" r="3" fill="#ff2e3b" />
            </svg>
          </div>

          {/* Bottom-Left HUD Card: Grounding / Ready Ring (parallax layer 3) */}
          <div
            className="glass-hud absolute bottom-10 left-2 z-20 hidden w-[158px] p-3 transition-shadow duration-300 hover:border-brand-500/55 hover:shadow-neon-red-sm sm:block"
            style={{
              transform: `translate3d(${look.x * -14}px, ${look.y * 16}px, 0) rotateY(${look.x * 6}deg) rotateX(${-look.y * 6}deg)`,
            }}
          >
            <div className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
              RAG Readiness
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="relative h-14 w-14 shrink-0">
                <svg viewBox="0 0 60 60" className="h-full w-full -rotate-90">
                  <circle
                    cx="30"
                    cy="30"
                    r={ringRadius}
                    fill="none"
                    className="stroke-slate-300/60 dark:stroke-white/10"
                    strokeWidth="5"
                  />
                  <circle
                    cx="30"
                    cy="30"
                    r={ringRadius}
                    fill="none"
                    stroke="#ff2e3b"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    style={{
                      filter: 'drop-shadow(0 0 6px rgba(255,46,59,0.65))',
                    }}
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center font-mono text-[11px] font-bold text-slate-900 dark:text-white">
                  {readyPct}%
                </span>
              </div>
              <div className="flex-1 space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-brand-500/70" />
                <div className="h-1.5 w-4/5 rounded-full bg-slate-400/40 dark:bg-white/20" />
                <div className="h-1.5 w-3/5 rounded-full bg-slate-400/30 dark:bg-white/15" />
              </div>
            </div>
          </div>

          {/* Top-Right HUD Card: Crawl Pipeline Nodes (parallax layer 2) */}
          <div
            className="glass-hud absolute right-0 top-8 z-20 hidden w-[160px] p-3 transition-shadow duration-300 hover:border-brand-500/55 hover:shadow-neon-red-sm sm:block"
            style={{
              transform: `translate3d(${look.x * 20}px, ${look.y * -12}px, 0) rotateY(${look.x * 6}deg) rotateX(${-look.y * 6}deg)`,
            }}
          >
            <div className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
              Crawl Pipeline
            </div>
            <div className="relative mt-2.5 flex h-16 items-center justify-center">
              <div className="absolute h-px w-24 bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />
              <div className="absolute h-14 w-px bg-gradient-to-b from-transparent via-brand-500/60 to-transparent" />
              <div className="relative z-10 grid h-16 w-24 grid-cols-3 grid-rows-3 place-items-center gap-0.5">
                <div />
                <div className="flex h-6 w-6 items-center justify-center rounded-lg border border-brand-500/40 bg-brand-500/15 text-brand-500">
                  <Globe className="h-3 w-3" />
                </div>
                <div />
                <div className="flex h-6 w-6 items-center justify-center rounded-lg border border-brand-500/40 bg-brand-500/15 text-brand-500">
                  <Layers className="h-3 w-3" />
                </div>
                <div className="flex h-4 w-4 items-center justify-center rounded-full bg-brand-500 shadow-neon-red-sm animate-pulse" />
                <div className="flex h-6 w-6 items-center justify-center rounded-lg border border-brand-500/40 bg-brand-500/15 text-brand-500">
                  <Cpu className="h-3 w-3" />
                </div>
                <div />
                <div className="flex h-6 w-6 items-center justify-center rounded-lg border border-brand-500/40 bg-brand-500/15 text-brand-500">
                  <Database className="h-3 w-3" />
                </div>
                <div />
              </div>
            </div>
          </div>

          {/* Bottom-Right HUD Card: Search Latency Bars (parallax layer 3) */}
          <div
            className="glass-hud absolute bottom-8 right-2 z-20 hidden w-[158px] p-3 transition-shadow duration-300 hover:border-brand-500/55 hover:shadow-neon-red-sm sm:block"
            style={{
              transform: `translate3d(${look.x * 16}px, ${look.y * 14}px, 0) rotateY(${look.x * 6}deg) rotateX(${-look.y * 6}deg)`,
            }}
          >
            <div className="flex items-center justify-between text-[10px] font-medium text-slate-600 dark:text-slate-300">
              <span>Search Latency</span>
              <Sparkles className="h-3 w-3 text-brand-500" />
            </div>
            <div className="mt-3 flex h-12 items-end justify-between gap-1.5 px-1">
              {[38, 65, 48, 86, 62, 95, 74].map((h, i) => (
                <div
                  key={i}
                  className="w-2.5 rounded-t bg-gradient-to-t from-brand-700 to-brand-400 transition-all duration-300"
                  style={{
                    height: `${Math.min(100, Math.max(20, h + (i % 2 === 0 ? look.x : -look.y) * 14))}%`,
                    opacity: i % 2 === 0 ? 0.55 : 0.95,
                    boxShadow:
                      h > 80 ? '0 0 10px rgba(255,46,59,0.55)' : undefined,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Center Interactive Mouse-Tracking AI Mascot & Holographic Pedestal */}
          <div
            className="relative z-10 flex cursor-pointer flex-col items-center select-none"
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onClick={handleBotClick}
            title="Move your mouse or click me!"
          >
            <div
              className="animate-float-slow will-change-transform"
              style={{
                transform: `translate3d(${botTranslateX}px, ${botTranslateY}px, 0) rotateY(${botRotateY}deg) rotateX(${botRotateX}deg) scale(${isHovered ? 1.05 : 1})`,
                transformStyle: 'preserve-3d',
                transition: 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <svg
                key={pulseCount}
                viewBox="0 0 220 220"
                className="h-52 w-52 sm:h-60 sm:w-60"
                style={{
                  filter: isHovered
                    ? 'drop-shadow(0 22px 38px rgba(255,46,59,0.42))'
                    : 'drop-shadow(0 18px 32px rgba(255,46,59,0.24))',
                }}
                fill="none"
              >
                <defs>
                  <linearGradient id="botBody" x1="60" y1="30" x2="160" y2="190" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="55%" stopColor="#e5e7eb" />
                    <stop offset="100%" stopColor="#94a3b8" />
                  </linearGradient>
                  <linearGradient id="botVisor" x1="70" y1="60" x2="150" y2="120" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#141418" />
                    <stop offset="100%" stopColor="#050507" />
                  </linearGradient>
                  <filter id="neonGlow" x="-40%" y="-40%" width="180%" height="180%">
                    <feGaussianBlur stdDeviation="3.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* Interactive arms swaying smoothly with cursor & hover wave */}
                <g transform={`rotate(${leftArmRot} 47 144)`}>
                  <ellipse cx="47" cy="144" rx="14" ry="26" fill="url(#botBody)" />
                </g>
                <g transform={`rotate(${rightArmRot} 173 144)`}>
                  <ellipse cx="173" cy="144" rx="14" ry="26" fill="url(#botBody)" />
                </g>

                {/* Torso */}
                <path
                  d="M72 134 C72 128, 148 128, 148 134 L142 178 C140 198, 80 198, 78 178 Z"
                  fill="url(#botBody)"
                />
                {/* Chest core ring with our custom Neon-Red Monogram Logo! */}
                <circle
                  cx="110"
                  cy="162"
                  r="19"
                  fill="#0b0b0f"
                  stroke="#ff2e3b"
                  strokeOpacity={isHovered ? '0.95' : '0.5'}
                  strokeWidth={isHovered ? '2.2' : '1.5'}
                />
                <g
                  transform="translate(97 150) scale(0.21)"
                  filter="url(#neonGlow)"
                >
                  <path d="M12 100 L33 100 L33 77 Z" fill="#ff2e3b" />
                  <path
                    d="M32 61 L58 10 L62 10 L95 81 C99 91, 106 97, 113 100 L78 100 C83 96, 85 90, 82 82 L58 28 L37 60 Z"
                    fill="#ff2e3b"
                  />
                  <path
                    d="M78 10 L115 10 L115 13.5 C103 15.5, 97.5 23, 96.5 40 C95.5 23, 90 15.5, 78 13.5 Z"
                    fill="#ff2e3b"
                  />
                </g>

                {/* Head group tracking the mouse */}
                <g transform={`translate(${headShiftX} ${headShiftY})`}>
                  {/* Antennas tilting slightly with mouse movement */}
                  <g transform={`rotate(${antennaTilt} 84 44)`}>
                    <path d="M84 44 L76 26" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="76" cy="24" r={isHovered ? '5.5' : '4.5'} fill="#ff2e3b" filter="url(#neonGlow)" />
                  </g>
                  <g transform={`rotate(${antennaTilt} 136 44)`}>
                    <path d="M136 44 L144 26" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="144" cy="24" r={isHovered ? '5.5' : '4.5'} fill="#ff2e3b" filter="url(#neonGlow)" />
                  </g>

                  {/* Ears / side pods */}
                  <rect x="46" y="72" width="16" height="36" rx="8" fill="#1e2028" />
                  <rect x="48" y="82" width="4" height="16" rx="2" fill="#ff2e3b" opacity="0.9" />
                  <rect x="158" y="72" width="16" height="36" rx="8" fill="#1e2028" />
                  <rect x="168" y="82" width="4" height="16" rx="2" fill="#ff2e3b" opacity="0.9" />

                  {/* Head shell */}
                  <rect x="54" y="38" width="112" height="92" rx="44" fill="url(#botBody)" />
                  {/* Dark glass visor */}
                  <rect
                    x="66"
                    y="54"
                    width="88"
                    height="60"
                    rx="26"
                    fill="url(#botVisor)"
                    stroke="#ff2e3b"
                    strokeWidth={isHovered ? '1.6' : '1'}
                    strokeOpacity={isHovered ? '0.65' : '0.35'}
                  />
                  {/* Visor specular glint */}
                  <path d="M78 68 C90 58, 128 58, 140 66" stroke="rgba(255,255,255,0.22)" strokeWidth="2.5" strokeLinecap="round" />

                  {/* Glowing neon-red eyes actively tracking cursor (with playful wink on click!) */}
                  <g transform={`translate(${eyeShiftX} ${eyeShiftY})`}>
                    <path
                      d="M84 88 C88 76, 98 76, 102 88"
                      stroke="#ff2e3b"
                      strokeWidth="5"
                      strokeLinecap="round"
                      filter="url(#neonGlow)"
                    />
                    {isWinking ? (
                      <path
                        d="M119 86 L135 86"
                        stroke="#ff2e3b"
                        strokeWidth="5"
                        strokeLinecap="round"
                        filter="url(#neonGlow)"
                      />
                    ) : (
                      <path
                        d="M118 88 C122 76, 132 76, 136 88"
                        stroke="#ff2e3b"
                        strokeWidth="5"
                        strokeLinecap="round"
                        filter="url(#neonGlow)"
                      />
                    )}
                  </g>
                </g>
              </svg>
            </div>

            {/* Holographic Pedestal Rings + Upward Crimson Glow Beam */}
            <div className="relative -mt-4 flex flex-col items-center">
              <div
                className="pointer-events-none absolute -top-10 h-16 w-28 rounded-full blur-xl transition-all duration-300"
                style={{
                  transform: `translate3d(${look.x * 10}px, 0, 0) scale(${isHovered ? 1.3 : 1})`,
                  background: isHovered
                    ? 'radial-gradient(circle, rgba(255,46,59,0.9) 0%, rgba(255,46,59,0) 75%)'
                    : 'radial-gradient(circle, rgba(255,46,59,0.65) 0%, rgba(255,46,59,0) 75%)',
                }}
              />
              <div className="relative flex h-12 w-56 items-center justify-center sm:w-64">
                <div className="absolute inset-0 rounded-[100%] border border-brand-500/45 bg-slate-900/20 shadow-[0_0_32px_rgba(255,46,59,0.3)] backdrop-blur-sm dark:bg-black/60" />
                <div className="absolute inset-x-6 inset-y-2 rounded-[100%] border border-brand-500/60" />
                <div
                  className={`h-4 rounded-[100%] bg-brand-500/85 blur-[1px] transition-all duration-300 ${
                    isHovered
                      ? 'w-24 shadow-[0_0_34px_rgba(255,46,59,1)]'
                      : 'w-16 shadow-[0_0_24px_rgba(255,46,59,0.95)]'
                  }`}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

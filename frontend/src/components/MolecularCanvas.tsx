import { useEffect, useRef } from 'react';

interface MolecularCanvasProps {
  theme: 'light' | 'dark';
}

interface Atom {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  baseAlpha: number;
  isAccent: boolean;
  pulsePhase: number;
}

/**
 * Lightweight, interactive molecular particle network canvas.
 * Atoms drift softly, connect with glowing bonds, and form live bonds toward the mouse cursor.
 */
export function MolecularCanvas({ theme }: MolecularCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    // Scale atom count cleanly with viewport area
    const computeCount = () =>
      Math.max(30, Math.min(72, Math.floor((width * height) / 19500)));

    const createAtoms = (count: number): Atom[] =>
      Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.42,
        vy: (Math.random() - 0.5) * 0.42,
        r: Math.random() * 2.0 + 1.4,
        baseAlpha: Math.random() * 0.45 + 0.25,
        isAccent: i % 3 !== 0, // 2/3 neon red atoms, 1/3 neutral contrast atoms
        pulsePhase: Math.random() * Math.PI * 2,
      }));

    let atoms = createAtoms(computeCount());

    const mouse = {
      x: -9999,
      y: -9999,
      active: false,
    };

    const handleMouseMove = (e: MouseEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
    };

    const handleMouseLeave = () => {
      mouse.active = false;
    };

    const handleResize = () => {
      resize();
      const target = computeCount();
      if (Math.abs(target - atoms.length) > 10) {
        atoms = createAtoms(target);
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let time = 0;

    const LINK_DISTANCE = 148;
    const MOUSE_LINK_DISTANCE = 185;
    const MOUSE_FORCE_RADIUS = 175;

    const render = () => {
      time += 0.016;
      ctx.clearRect(0, 0, width, height);

      const isDark = themeRef.current === 'dark';

      // Update atom positions
      if (!prefersReducedMotion) {
        for (const a of atoms) {
          // Subtle interactive push/orbit feel near cursor
          if (mouse.active) {
            const dx = mouse.x - a.x;
            const dy = mouse.y - a.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 25 && distSq < MOUSE_FORCE_RADIUS * MOUSE_FORCE_RADIUS) {
              const dist = Math.sqrt(distSq);
              const pull = (1 - dist / MOUSE_FORCE_RADIUS) * 0.028;
              // Gentle tangential swirl + light attraction for molecular energy
              a.vx += (dx / dist) * pull * 0.6;
              a.vy += (dy / dist) * pull * 0.6;
            }
          }

          a.x += a.vx;
          a.y += a.vy;

          // Dampen velocity softly back to calm cruise speed
          const speed = Math.hypot(a.vx, a.vy);
          if (speed > 0.85) {
            a.vx *= 0.96;
            a.vy *= 0.96;
          }

          // Wrap smoothly around screen edges
          if (a.x < -20) a.x = width + 20;
          if (a.x > width + 20) a.x = -20;
          if (a.y < -20) a.y = height + 20;
          if (a.y > height + 20) a.y = -20;
        }
      }

      // Draw molecular bond lines between nearby atoms
      for (let i = 0; i < atoms.length; i++) {
        const a = atoms[i];
        for (let j = i + 1; j < atoms.length; j++) {
          const b = atoms[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < LINK_DISTANCE) {
            const strength = 1 - dist / LINK_DISTANCE;
            const isRedBond = a.isAccent || b.isAccent;
            if (isRedBond) {
              ctx.strokeStyle = isDark
                ? `rgba(255, 46, 59, ${strength * 0.28})`
                : `rgba(229, 29, 46, ${strength * 0.18})`;
            } else {
              ctx.strokeStyle = isDark
                ? `rgba(255, 255, 255, ${strength * 0.12})`
                : `rgba(15, 23, 42, ${strength * 0.09})`;
            }
            ctx.lineWidth = strength * 1.15;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Draw live glowing molecular bonds to the mouse cursor
      if (mouse.active) {
        for (const a of atoms) {
          const dx = a.x - mouse.x;
          const dy = a.y - mouse.y;
          const dist = Math.hypot(dx, dy);
          if (dist < MOUSE_LINK_DISTANCE) {
            const strength = 1 - dist / MOUSE_LINK_DISTANCE;
            ctx.strokeStyle = isDark
              ? `rgba(255, 46, 59, ${strength * 0.58})`
              : `rgba(229, 29, 46, ${strength * 0.42})`;
            ctx.lineWidth = strength * 1.5;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(mouse.x, mouse.y);
            ctx.stroke();
          }
        }

        // Subtle glowing cursor molecule core
        const grad = ctx.createRadialGradient(
          mouse.x,
          mouse.y,
          0,
          mouse.x,
          mouse.y,
          36
        );
        grad.addColorStop(
          0,
          isDark ? 'rgba(255, 46, 59, 0.26)' : 'rgba(229, 29, 46, 0.16)'
        );
        grad.addColorStop(1, 'rgba(255, 46, 59, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mouse.x, mouse.y, 36, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw atoms (with soft glow on neon-red accent atoms)
      for (const a of atoms) {
        const pulse = 0.8 + 0.2 * Math.sin(time * 2.2 + a.pulsePhase);
        const alpha = a.baseAlpha * pulse;
        const radius = a.r * (0.9 + 0.14 * pulse);

        if (a.isAccent) {
          if (isDark) {
            ctx.shadowColor = 'rgba(255, 46, 59, 0.75)';
            ctx.shadowBlur = 10;
          }
          ctx.fillStyle = isDark
            ? `rgba(255, 58, 72, ${Math.min(0.9, alpha + 0.15)})`
            : `rgba(229, 29, 46, ${alpha * 0.85})`;
        } else {
          ctx.shadowBlur = 0;
          ctx.fillStyle = isDark
            ? `rgba(226, 232, 240, ${alpha * 0.65})`
            : `rgba(30, 41, 59, ${alpha * 0.45})`;
        }

        ctx.beginPath();
        ctx.arc(a.x, a.y, radius, 0, Math.PI * 2);
        ctx.fill();

        // Draw subtle outer ring on larger accent atoms for true molecular feel
        if (a.isAccent && a.r > 2.5) {
          ctx.shadowBlur = 0;
          ctx.strokeStyle = isDark
            ? `rgba(255, 46, 59, ${alpha * 0.4})`
            : `rgba(229, 29, 46, ${alpha * 0.28})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(a.x, a.y, radius + 3.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.shadowBlur = 0;

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 opacity-90"
    />
  );
}

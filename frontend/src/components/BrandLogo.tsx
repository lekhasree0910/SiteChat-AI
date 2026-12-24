interface BrandLogoProps {
  className?: string;
  glow?: boolean;
}

/**
 * Razor-sharp vector recreation of the geometric A/T monogram logo in neon red.
 */
export function BrandLogo({ className = 'h-7 w-7', glow = true }: BrandLogoProps) {
  return (
    <svg
      viewBox="0 0 120 110"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={
        glow
          ? { filter: 'drop-shadow(0 0 8px rgba(255, 46, 59, 0.65))' }
          : undefined
      }
      aria-label="SiteChat AI Logo"
    >
      {/* Bottom-left detached triangle */}
      <path d="M12 100 L33 100 L33 77 Z" fill="#ff2e3b" />

      {/* Main A apex + thin left upper bar + thick flared right stem */}
      <path
        d="M32 61
           L58 10
           L62 10
           L95 81
           C99 91, 106 97, 113 100
           L78 100
           C83 96, 85 90, 82 82
           L58 28
           L37 60
           Z"
        fill="#ff2e3b"
      />

      {/* Top-right concave crest bar */}
      <path
        d="M78 10
           L115 10
           L115 13.5
           C103 15.5, 97.5 23, 96.5 40
           C95.5 23, 90 15.5, 78 13.5
           Z"
        fill="#ff2e3b"
      />
    </svg>
  );
}

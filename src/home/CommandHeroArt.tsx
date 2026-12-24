/**
 * Homepage hero illustration for the PRAXIS COMMAND identity. Original and
 * generated in code: one enterprise at the centre, the functions that the
 * capstone integrates around it, and decision signals travelling between
 * them. Labels are disciplines, not product names, so the art claims nothing
 * about which laboratories exist. Motion stops under prefers-reduced-motion.
 */
const NODES = [
  { label: 'STRATEGY', a: -90 },
  { label: 'FINANCE', a: -30 },
  { label: 'MARKETS', a: 30 },
  { label: 'OPERATIONS', a: 90 },
  { label: 'PEOPLE', a: 150 },
  { label: 'PROJECTS', a: 210 },
];

export function CommandHeroArt() {
  const cx = 300;
  const cy = 230;
  const r = 168;
  const pts = NODES.map((n) => ({ ...n, x: cx + r * Math.cos((n.a * Math.PI) / 180), y: cy + r * Math.sin((n.a * Math.PI) / 180) }));
  return (
    <svg className="cmd-hero-art" viewBox="0 0 600 460" role="img" aria-label="Illustration: one enterprise at the centre, connected to strategy, finance, markets, operations, people and projects.">
      <defs>
        <radialGradient id="hero-core" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="var(--lab)" stopOpacity="0.55" />
          <stop offset="0.6" stopColor="var(--lab)" stopOpacity="0.12" />
          <stop offset="1" stopColor="var(--lab)" stopOpacity="0" />
        </radialGradient>
      </defs>
      {[60, 110, 168, 214].map((rr, i) => (
        <circle key={rr} cx={cx} cy={cy} r={rr} fill="none" stroke="var(--rule-strong)" strokeOpacity={0.9 - i * 0.18} strokeDasharray={i % 2 ? '2 6' : undefined} />
      ))}
      <circle cx={cx} cy={cy} r="120" fill="url(#hero-core)" />
      {pts.map((p, i) =>
        pts.slice(i + 1).map((q, j) => (Math.abs(i - (i + 1 + j)) === 1 || i + 1 + j - i === 3 ? <line key={`${i}-${j}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--rule-strong)" strokeOpacity="0.6" /> : null)),
      )}
      {pts.map((p, i) => (
        <g key={p.label}>
          <line x1={cx} y1={cy} x2={p.x} y2={p.y} stroke="var(--lab)" strokeOpacity="0.45" strokeWidth="1.2" />
          <circle r="3.2" fill="var(--lab)" className="hero-signal" style={{ offsetPath: `path('M ${cx} ${cy} L ${p.x} ${p.y}')`, animationDelay: `${i * 0.55}s` }} />
          <circle cx={p.x} cy={p.y} r="22" fill="var(--paper-raised)" stroke="var(--lab)" strokeOpacity="0.8" />
          <circle cx={p.x} cy={p.y} r="5" fill="var(--lab)" />
          <text x={p.x} y={p.y + (p.y > cy ? 42 : -32)} textAnchor="middle" fontSize="12" letterSpacing="2.4" fill="var(--ink-2)" fontFamily="var(--font-mono)">
            {p.label}
          </text>
        </g>
      ))}
      <g>
        <rect x={cx - 62} y={cy - 30} width="124" height="60" rx="10" fill="var(--paper-raised)" stroke="var(--lab)" />
        <text x={cx} y={cy - 6} textAnchor="middle" fontSize="11" letterSpacing="2.4" fill="var(--ink-3)" fontFamily="var(--font-mono)">ONE</text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize="15" fontWeight="700" letterSpacing="1.2" fill="var(--ink)" fontFamily="var(--font-mono)">ENTERPRISE</text>
      </g>
    </svg>
  );
}

/** The grid and coloured threads of the project's banner. */
const threads = [
  { d: "M0 160H320", color: "#0070f3", x: [0, 320], y: [160, 160] },
  { d: "M1440 400H1120", color: "#f81ce5", x: [1440, 1120], y: [400, 400] },
  { d: "M240 560V320", color: "#7928ca", x: [240, 240], y: [560, 320] },
  { d: "M1200 0V240", color: "#ff4d4d", x: [1200, 1200], y: [0, 240] },
  { d: "M480 0V80", color: "#50e3c2", x: [480, 480], y: [0, 80] },
  { d: "M960 560V480", color: "#f5a623", x: [960, 960], y: [560, 480] },
];

export function HeroGrid() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1440 560"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 -z-10 size-full"
      fill="none"
    >
      <defs>
        <pattern id="grid" width="80" height="80" patternUnits="userSpaceOnUse">
          <path d="M80 0H0V80" className="stroke-foreground/10" />
        </pattern>
        <radialGradient id="fade" cx="50%" cy="50%" r="60%">
          <stop offset="0.35" stopColor="#000" />
          <stop offset="0.85" stopColor="#fff" />
        </radialGradient>
        <mask id="edges">
          <rect width="1440" height="560" fill="url(#fade)" />
        </mask>
        {threads.map(({ color, x, y }) => (
          <linearGradient
            key={color}
            id={`thread-${color.slice(1)}`}
            gradientUnits="userSpaceOnUse"
            x1={x[0]}
            x2={x[1]}
            y1={y[0]}
            y2={y[1]}
          >
            <stop stopColor={color} stopOpacity="0" />
            <stop offset="1" stopColor={color} />
          </linearGradient>
        ))}
      </defs>
      <g mask="url(#edges)">
        <rect width="1440" height="560" fill="url(#grid)" />
        {threads.map(({ d, color }) => (
          <path key={d} d={d} stroke={`url(#thread-${color.slice(1)})`} strokeWidth="2" />
        ))}
      </g>
    </svg>
  );
}

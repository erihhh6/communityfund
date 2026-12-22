// People of the neighbourhood: x, y (feet), scale, color.
const PEOPLE = [
  { x: 214, y: 404, s: 0.92, color: '#55c4dc' },
  { x: 268, y: 424, s: 1.08, color: '#ff7b5a' },
  { x: 424, y: 430, s: 1.12, color: '#8a6fe0' },
  { x: 480, y: 412, s: 0.95, color: '#ffffff' },
  { x: 532, y: 428, s: 1.05, color: '#f05f86' },
]

function Person({ x, y, s, color }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-22 0c-4-36 4-58 22-58s26 22 22 58c-1 8-43 8-44 0Z" fill={color} filter="url(#clay-small)" />
      <circle cy="-70" r="17" fill="#f7c9a4" filter="url(#clay-small)" />
    </g>
  )
}

function Tree({ x, y, s = 1, color = '#2f9a6b' }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-8" y="-78" width="16" height="82" rx="8" fill="#a8683f" filter="url(#clay-small)" />
      <path
        d="M-44-74c-6-26 14-42 30-40 8-22 42-20 46 4 20 2 26 26 12 40-14 18-74 20-88-4Z"
        fill={color}
        filter="url(#clay)"
      />
    </g>
  )
}

/** Soft inner light (top left), inner shade (bottom right) and a cast shadow: any flat shape looks molded. */
function ClayFilter({ id, size }) {
  return (
    <filter id={id} x="-30%" y="-30%" width="160%" height="170%" colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation={size} result="blur" />
      <feOffset in="blur" dx={-size} dy={-size * 1.3} result="up" />
      <feComposite in="SourceAlpha" in2="up" operator="out" result="shadeArea" />
      <feFlood floodColor="#3b1238" floodOpacity="0.34" />
      <feComposite in2="shadeArea" operator="in" result="shade" />
      <feOffset in="blur" dx={size * 0.8} dy={size} result="down" />
      <feComposite in="SourceAlpha" in2="down" operator="out" result="lightArea" />
      <feFlood floodColor="#ffffff" floodOpacity="0.62" />
      <feComposite in2="lightArea" operator="in" result="light" />
      <feOffset in="blur" dx={size * 0.4} dy={size * 1.2} result="cast" />
      <feFlood floodColor="#0d1638" floodOpacity="0.24" />
      <feComposite in2="cast" operator="in" result="shadow" />
      <feMerge>
        <feMergeNode in="shadow" />
        <feMergeNode in="SourceGraphic" />
        <feMergeNode in="shade" />
        <feMergeNode in="light" />
      </feMerge>
    </filter>
  )
}

/** Clay neighbourhood for the home page: a library, a festival tent, a garden and the people who fund them. */
export default function HeroScene() {
  return (
    <svg className="scene" viewBox="0 0 620 440" aria-hidden="true">
      <defs>
        <ClayFilter id="clay" size={7} />
        <ClayFilter id="clay-small" size={3.5} />
      </defs>

      <circle className="scene__sun" cx="500" cy="92" r="58" filter="url(#clay)" />
      <path className="scene__cloud" d="M92 118c-26 0-30-34-4-38 4-28 44-30 52-6 24-8 42 12 32 30-4 10-12 14-22 14Z" filter="url(#clay)" />

      {/* hills, drawn wider than the viewBox: the hero clips them */}
      <path d="M150 480c20-150 190-224 330-196 130 24 220 90 240 196Z" className="scene__hill-back" filter="url(#clay)" />

      {/* library */}
      <g>
        <rect x="236" y="196" width="190" height="146" rx="16" fill="#fff3e2" filter="url(#clay)" />
        <path d="M222 206c-10-2-12-14-3-20l98-66c9-6 19-6 28 0l98 66c9 6 7 18-3 20Z" fill="#f2603c" filter="url(#clay)" />
        <circle cx="331" cy="170" r="15" fill="#fff3e2" filter="url(#clay-small)" />
        {[254, 386].map((x) => (
          <rect key={x} x={x} y="226" width="24" height="100" rx="12" fill="#ffffff" filter="url(#clay-small)" />
        ))}
        <path d="M306 340v-66c0-34 50-34 50 0v66Z" className="scene__door" filter="url(#clay-small)" />
        <rect x="224" y="328" width="214" height="22" rx="11" fill="#ffd9b8" filter="url(#clay-small)" />
      </g>

      {/* festival tent */}
      <g>
        <path d="M462 338c4-48 22-84 62-116 40 32 58 68 62 116Z" fill="#ffcb45" filter="url(#clay)" />
        <path d="M502 338c2-48 8-84 22-116 14 32 20 68 22 116Z" fill="#ffffff" filter="url(#clay-small)" />
        <path d="M524 224v-34l28 11-28 12Z" fill="#f05f86" stroke="#f05f86" strokeWidth="6" strokeLinejoin="round" />
      </g>

      <Tree x={196} y={346} s={0.95} />
      <Tree x={606} y={356} s={0.8} color="#3fae7c" />

      <path d="M-60 500c60-100 190-150 330-130 150 20 260-30 420 10v120Z" className="scene__hill" filter="url(#clay)" />

      <Tree x={120} y={424} s={1.05} color="#25835a" />
      {PEOPLE.map((person) => (
        <Person key={person.x} {...person} />
      ))}

      {/* the shared coin */}
      <g transform="translate(346 372)">
        <circle r="52" fill="#ffc531" filter="url(#clay)" />
        <circle r="37" fill="none" stroke="#e09a0c" strokeWidth="4" opacity="0.55" />
        <path d="M0-29 17 1 0 11-17 1Z" fill="#ffffff" />
        <path d="M-17 7 0 17 17 7 0 30Z" fill="#fff4d2" />
      </g>
    </svg>
  )
}

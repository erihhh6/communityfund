import { Coin, Person, Tree } from './clay'

// People of the neighbourhood: x, y (feet), scale, color.
const PEOPLE = [
  { x: 214, y: 404, s: 0.92, color: '#55c4dc' },
  { x: 268, y: 424, s: 1.08, color: '#ff7b5a' },
  { x: 424, y: 430, s: 1.12, color: '#8a6fe0' },
  { x: 480, y: 412, s: 0.95, color: '#ffffff' },
  { x: 532, y: 428, s: 1.05, color: '#f05f86' },
]

// x, y, radius. Only seen at night; some twinkle.
const STARS = [
  [34, 34, 3],
  [118, -34, 4],
  [196, 66, 3],
  [262, -8, 5],
  [338, 40, 3],
  [398, -40, 4],
  [20, 176, 4],
  [150, 190, 3],
  [590, -30, 3],
  [600, 176, 4],
]

// Flags along the string from the library to the festival tent: x, y, tilt, color.
const FLAGS = [
  [430, 186, 14, '#ff7b5a'],
  [448, 193, 10, '#ffcb45'],
  [466, 197, 4, '#55c4dc'],
  [484, 197, -4, '#ffffff'],
  [502, 194, -12, '#f05f86'],
]

const FLOWERS = [
  [66, 432, '#ff8fab'],
  [90, 420, '#ffd257'],
  [168, 426, '#ffffff'],
  [586, 424, '#ff8fab'],
  [604, 432, '#ffd257'],
]

/** Clay neighbourhood for the home page: a library, a festival tent, a garden and the people who fund them. */
export default function HeroScene() {
  return (
    <svg className="scene" viewBox="0 -72 620 512" aria-hidden="true">
      <g className="scene__stars">
        {STARS.map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r} />
        ))}
      </g>

      <circle className="scene__sun" cx="508" cy="44" r="66" filter="url(#clay)" />
      <g className="scene__craters">
        <circle cx="488" cy="26" r="13" />
        <circle cx="530" cy="56" r="17" />
        <circle cx="494" cy="74" r="8" />
      </g>
      <path className="scene__cloud" d="M92 118c-26 0-30-34-4-38 4-28 44-30 52-6 24-8 42 12 32 30-4 10-12 14-22 14Z" filter="url(#clay)" />
      <path
        className="scene__cloud"
        transform="translate(336 -12) scale(.72)"
        d="M92 118c-26 0-30-34-4-38 4-28 44-30 52-6 24-8 42 12 32 30-4 10-12 14-22 14Z"
        filter="url(#clay)"
      />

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

      {/* flags between the library and the tent */}
      <path d="M420 178Q474 212 524 190" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="3" />
      {FLAGS.map(([x, y, tilt, color]) => (
        <path key={x} transform={`translate(${x} ${y}) rotate(${tilt})`} d="M-7 0H7L0 15Z" fill={color} stroke={color} strokeWidth="3" strokeLinejoin="round" />
      ))}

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
      {FLOWERS.map(([x, y, color]) => (
        <circle key={x} cx={x} cy={y} r="7" fill={color} filter="url(#clay-small)" />
      ))}
      {PEOPLE.map((person) => (
        <Person key={person.x} {...person} />
      ))}

      <Coin x={346} y={372} />
    </svg>
  )
}

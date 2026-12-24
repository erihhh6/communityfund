import { Coin, Person } from './clay'

/** The shared pool on the round page: a clay pot of coins, and the people around it. */
export default function PoolScene() {
  return (
    <svg className="pool-scene" viewBox="0 0 420 300" aria-hidden="true">
      <ellipse cx="214" cy="286" rx="196" ry="26" fill="#e5a41f" />

      <Person x={30} y={276} s={1.12} color="#ff7b5a" />
      <Person x={78} y={288} s={0.95} color="#ffffff" />

      {/* coins above and behind the rim */}
      <Coin x={214} y={34} s={0.5} tilt={-14} />
      <Coin x={172} y={106} s={0.7} tilt={-18} />
      <Coin x={258} y={104} s={0.72} tilt={16} />
      <Coin x={214} y={96} s={0.82} tilt={4} />

      <path
        d="M128 138c-34 34-44 82-20 118 14 22 34 32 60 32h92c26 0 46-10 60-32 24-36 14-84-20-118Z"
        fill="#3c5cc9"
        filter="url(#clay)"
      />
      <rect x="112" y="116" width="204" height="34" rx="17" fill="#5678e6" filter="url(#clay)" />
      <path d="M214 172 244 224 214 242 184 224Z" fill="#ffffff" filter="url(#clay-small)" />
      <path d="M184 234 214 252 244 234 214 274Z" fill="#dfe7ff" filter="url(#clay-small)" />

      <Person x={346} y={288} s={0.95} color="#55c4dc" />
      <Person x={394} y={278} s={1.1} color="#8a6fe0" />
    </svg>
  )
}

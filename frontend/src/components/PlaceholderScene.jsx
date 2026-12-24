import { Tree } from './clay'

const ROOFS = ['#f2603c', '#f05f86', '#8a6fe0', '#2fa877']

/** Shown instead of a campaign image that is missing or cannot be loaded; the roof color depends on the title. */
export default function PlaceholderScene({ title = '' }) {
  const roof = ROOFS[(title.codePointAt(0) ?? 0) % ROOFS.length]
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMax slice">
      <circle className="scene__sun" cx="250" cy="52" r="26" filter="url(#clay-small)" />
      <path
        className="scene__cloud"
        transform="translate(4 -6) scale(.55)"
        d="M92 118c-26 0-30-34-4-38 4-28 44-30 52-6 24-8 42 12 32 30-4 10-12 14-22 14Z"
        filter="url(#clay)"
      />
      <path className="scene__hill-back" d="M90 220c30-90 120-110 190-90 50 14 80 50 90 90Z" filter="url(#clay)" />
      <rect x="124" y="96" width="84" height="74" rx="10" fill="#fff3e2" filter="url(#clay-small)" />
      <path d="M114 104c-6-1-7-8-2-12l46-32c5-4 11-4 16 0l46 32c5 4 4 11-2 12Z" fill={roof} filter="url(#clay-small)" />
      <path className="scene__door" d="M154 170v-32c0-18 24-18 24 0v32Z" />
      <Tree x={96} y={172} s={0.62} />
      <Tree x={244} y={174} s={0.7} color="#3fae7c" />
      <path className="scene__hill" d="M-30 230c40-60 130-76 200-64 70 10 120-14 190 6v60Z" filter="url(#clay)" />
    </svg>
  )
}

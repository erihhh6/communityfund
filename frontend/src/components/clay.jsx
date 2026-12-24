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

/** The filters every clay drawing refers to. Rendered once, in App. */
export function ClayDefs() {
  return (
    <svg className="clay-defs" width="0" height="0" aria-hidden="true">
      <defs>
        <ClayFilter id="clay" size={7} />
        <ClayFilter id="clay-small" size={3.5} />
      </defs>
    </svg>
  )
}

export function Person({ x, y, s = 1, color }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-22 0c-4-36 4-58 22-58s26 22 22 58c-1 8-43 8-44 0Z" fill={color} filter="url(#clay-small)" />
      <circle cy="-70" r="17" fill="#f7c9a4" filter="url(#clay-small)" />
    </g>
  )
}

export function Tree({ x, y, s = 1, color = '#2f9a6b' }) {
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

/** A coin with the ETH mark, 104 units wide at scale 1. */
export function Coin({ x, y, s = 1, tilt = 0 }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt}) scale(${s})`}>
      <circle r="52" fill="#ffc531" filter="url(#clay)" />
      <circle r="37" fill="none" stroke="#e09a0c" strokeWidth="4" opacity="0.55" />
      <path d="M0-29 17 1 0 11-17 1Z" fill="#ffffff" />
      <path d="M-17 7 0 17 17 7 0 30Z" fill="#fff4d2" />
    </g>
  )
}

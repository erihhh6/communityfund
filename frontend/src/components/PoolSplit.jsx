import { poolSharePercent } from '../lib/contracts'
import { formatPercent } from '../lib/format'

/**
 * How the matching pool is split between the round's projects, as one bar. `projects` come sorted; the
 * color of each one (`tone-0`...`tone-4`) is the same as the dot next to it in the project list.
 */
export default function PoolSplit({ projects, totalScore }) {
  const shares = projects
    .map((project, i) => ({
      address: project.address,
      title: project.campaign.title,
      percent: poolSharePercent(project.score, totalScore),
      tone: i % 5,
    }))
    .filter((share) => share.percent > 0)
  if (shares.length === 0) return null

  return (
    <div className="split">
      <div className="split__bar" aria-hidden="true">
        {shares.map((share) => (
          <span key={share.address} className={`tone-${share.tone}`} style={{ flexGrow: share.percent }} />
        ))}
      </div>
      <ul className="split__legend">
        {shares.map((share) => (
          <li key={share.address}>
            <span className={`dot tone-${share.tone}`} aria-hidden="true" />
            {share.title} <strong>{formatPercent(share.percent)}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

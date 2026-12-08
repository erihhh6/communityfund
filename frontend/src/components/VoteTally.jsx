import { formatEth } from '../lib/format'

/** Weighted result of a milestone vote: "Da" and "Nu" in ETH, with a bar. */
export default function VoteTally({ milestone }) {
  const { yesWeight, noWeight } = milestone
  const total = yesWeight + noWeight
  const yesPercent = total > 0n ? Number((yesWeight * 10_000n) / total) / 100 : 0

  return (
    <div className="tally">
      <div
        className="tally__bar"
        role="img"
        aria-label={`Da: ${formatEth(yesWeight)} ETH, Nu: ${formatEth(noWeight)} ETH`}
      >
        {total > 0n && (
          <>
            <span className="tally__yes" style={{ width: `${yesPercent}%` }} />
            <span className="tally__no" style={{ width: `${100 - yesPercent}%` }} />
          </>
        )}
      </div>
      <div className="tally__legend">
        <span className="tally__label--yes">Da: {formatEth(yesWeight)} ETH</span>
        {total === 0n && <span className="muted">niciun vot încă</span>}
        <span className="tally__label--no">Nu: {formatEth(noWeight)} ETH</span>
      </div>
    </div>
  )
}

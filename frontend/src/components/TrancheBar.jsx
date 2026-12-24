/**
 * The campaign's money as one bar, cut into tranches as wide as their share. `tranches` are
 * { bps, status, text }: paid | voting | approved | pending | rejected | closed, or `missing` for the
 * part not assigned yet in the milestone editor. `thin` drops the texts, for the cards.
 */
export default function TrancheBar({ tranches, label, thin = false }) {
  return (
    <div className={`tranches${thin ? ' tranches--thin' : ''}`} role="img" aria-label={label}>
      {tranches.map((tranche, i) => (
        <span key={i} className={`tranches__part tranches__part--${tranche.status}`} style={{ flexGrow: tranche.bps }}>
          {!thin && tranche.text}
        </span>
      ))}
    </div>
  )
}

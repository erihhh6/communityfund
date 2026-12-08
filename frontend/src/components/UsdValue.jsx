import { formatUsd, weiToUsdCents } from '../lib/format'

/** "≈ 1.234 USD": the value of `wei` at the current oracle price. Nothing when there is no price. */
export default function UsdValue({ wei, price, prefix = '≈ ', suffix = '', className = 'usd' }) {
  const cents = weiToUsdCents(wei, price)
  if (cents == null) return null
  return (
    <span className={className} title="La prețul curent ETH/USD (Chainlink)">
      {prefix}
      {formatUsd(cents, { approx: true })}
      {suffix}
    </span>
  )
}

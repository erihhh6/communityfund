import { formatEth, formatGwei } from '../lib/format'

/** Gas analysis, shown before the user confirms the transaction. */
export default function GasEstimate({ tx }) {
  const { estimate, estimating, estimateError } = tx

  if (estimateError) return <p className="gas gas--error">⚠ {estimateError.message}</p>
  if (!estimate) return estimating ? <p className="gas muted">Se estimează gas-ul…</p> : null

  return (
    <dl className={`gas${estimating ? ' gas--stale' : ''}`}>
      <div>
        <dt>Gas estimat</dt>
        <dd title={`limită trimisă: ${estimate.gasLimit} (estimare × 1,2)`}>
          {estimate.gas.toLocaleString('ro-RO')} unități
        </dd>
      </div>
      <div>
        <dt>Preț gas</dt>
        <dd>{formatGwei(estimate.gasPrice)} gwei</dd>
      </div>
      <div>
        <dt>Cost estimat</dt>
        <dd title={`maxim: ${formatEth(estimate.maxCost, 8)} ETH (limită × maxFeePerGas)`}>
          ~{formatEth(estimate.cost, 6)} ETH
        </dd>
      </div>
    </dl>
  )
}
